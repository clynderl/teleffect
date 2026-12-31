import test from "node:test"
import assert from "node:assert/strict"
import { Effect, Stream, Schema } from "effect"
import { memoryStore } from "../packages/testing/dist/storage.js"
import { Sdk, store, counter, query, http, bytes } from "../packages/runtime/dist/sdk.js"
import { command, callback, inline, router } from "../packages/runtime/dist/router.js"

const run = (sdk, program) => Effect.runPromise(program.pipe(Effect.provideService(Sdk, sdk)))
test("typed stores, TTL, conflict and atomic increment", async () => {
  let now = 0
  const sdk = { kv: memoryStore(() => now), cache: memoryStore(() => now) }
  const kv = store("kv", "state", Schema.Struct({ n: Schema.Int }))
  const hits = counter("cache", "hits")
  await run(
    sdk,
    Effect.gen(function* () {
      assert.equal(yield* kv.add("a", { n: 1 }), true)
      assert.equal(yield* kv.add("a", { n: 2 }), false)
      const attempts = yield* Effect.all(
        [kv.compareAndSwap("a", { n: 1 }, { n: 2 }), kv.compareAndSwap("a", { n: 1 }, { n: 3 })],
        { concurrency: 2 },
      )
      assert.equal(attempts.filter((r) => r.ok).length, 1)
      assert.deepEqual(yield* kv.getMany(["a", "b"]), [attempts[0].value, null])
      assert.equal(yield* kv.replace("a", { n: 4 }, 1), true)
      assert.equal(yield* hits.incr("a", 1, 2), 1)
      now++
      assert.equal(yield* kv.get("a", true), null)
      assert.equal(yield* hits.incr("a"), 2)
      now++
      assert.equal(yield* hits.decr("a"), null)
    }),
  )
  await sdk.kv.set("state:a", { n: "text" })
  for (const op of [
    kv.get("a"),
    kv.set("bad key", { n: 2 }),
    kv.set("a", { n: 3 }, 2592001),
    kv.set("a", { n: "text" }),
  ])
    await assert.rejects(run(sdk, op))
})
test("DB and SDK HTTP are lazy, body streamed as bytes", async () => {
  let read = 0
  const sdk = {
    db: { read: async () => ++read },
    fetch: async (url) => ({
      url,
      body: (async function* () {
        yield new Uint8Array([1, 2])
      })(),
    }),
  }
  const program = query((db) => db.read())
  assert.equal(read, 0)
  assert.equal(await run(sdk, program), 1)
  const res = await run(sdk, http("https://example.invalid"))
  assert.deepEqual(await Effect.runPromise(Stream.runCollect(bytes(res))), [new Uint8Array([1, 2])])
})
test("first route wins, middleware scopes execution and can short circuit", async () => {
  const log = []
  const match = router(
    [
      { when: command("start", "me"), run: () => Effect.sync(() => log.push("start")) },
      { when: () => true, run: () => Effect.sync(() => log.push("fallback")) },
    ],
    (msg, next) =>
      msg.allow
        ? Effect.gen(function* () {
            log.push("before")
            yield* next
            log.push("after")
          })
        : Effect.void,
  )
  await Effect.runPromise(match({ text: "/start@Me arg", allow: true }))
  await Effect.runPromise(match({ text: "/start" }))
  assert.deepEqual(log, ["before", "start", "after"])
  assert.equal(command("start", "me")({ text: "/start@other" }), false)
  assert.ok(callback("yes")({ data: "yes" }))
  assert.ok(inline("find")({ query: "find cat" }))
})

test("measurements preserve failures and contain no payload", async () => {
  const { measure } = await import("../packages/runtime/dist/telemetry.js")
  const events = []
  const timed = measure("query", (event) => events.push(event))
  assert.equal(await Effect.runPromise(timed(Effect.succeed("secret"))), "secret")
  assert.equal(await Effect.runPromise(Effect.flip(timed(Effect.fail("private")))), "private")
  assert.deepEqual(
    events.map((e) => e.outcome),
    ["success", "failure"],
  )
  assert.ok(events.every((e) => e.durationMs >= 0))
  assert.doesNotMatch(JSON.stringify(events), /secret|private/)
  assert.equal(
    await Effect.runPromise(
      Effect.succeed(1).pipe(
        measure("test", () => {
          throw Error("offline")
        }),
      ),
    ),
    1,
  )
})

test("KV listing keeps namespaces, opaque cursors, pages and schema decoding separate", async () => {
  const sdk = { kv: memoryStore() }
  const rows = store("kv", "bot", Schema.DateFromString)
  assert.equal(store("cache", "bot", Schema.String).list, undefined)
  const now = new Date("2026-12-31T01:00:00Z")
  for (const id of ["foo:2", "foo:1", "other"]) await run(sdk, rows.set(id, now))
  await sdk.kv.set("another:foo:1", "bad")
  const first = await run(sdk, rows.list({ prefix: "foo:", limit: 1 }))
  assert.deepEqual(first.keys, ["foo:1"])
  assert.ok(first.cursor)
  const next = await run(sdk, rows.entries({ prefix: "foo:", cursor: first.cursor }))
  assert.deepEqual(next, { entries: [["foo:2", now]], cursor: null })
  await sdk.kv.set("bot:bad", "not a date")
  await assert.rejects(run(sdk, rows.entries()))
  for (const op of [
    rows.list({ prefix: "?" }),
    rows.list({ limit: 0 }),
    rows.list({ limit: 1001 }),
    rows.entries({ limit: 101 }),
  ])
    await assert.rejects(run(sdk, op))
  sdk.kv.entries = async () => ({ entries: [], cursor: "opaque" })
  assert.deepEqual(await run(sdk, rows.entries()), { entries: [], cursor: "opaque" })
  sdk.kv.list = async () => ({ keys: ["other:key"], cursor: null })
  await assert.rejects(run(sdk, rows.list()), (e) => e._tag === "SdkError")
})

test("SDK errors expose rate-limit metadata without retrying the request", async () => {
  let calls = 0
  const cause = { type: "RATE_LIMITED", parameters: { retry_after: 4 } }
  const sdk = {
    kv: {
      list: async () => {
        calls++
        throw cause
      },
    },
  }
  const error = await run(sdk, Effect.flip(store("kv", "state", Schema.String).list()))
  assert.equal(error.operation, "kv.list")
  assert.equal(error.type, "RATE_LIMITED")
  assert.equal(error.retryAfter, 4)
  assert.equal(error.cause, cause)
  assert.equal(calls, 1)
})
