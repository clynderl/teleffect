import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Schema } from "effect"
import { store, Sdk } from "../packages/runtime/dist/sdk.js"
import { memoryStore } from "../packages/testing/dist/storage.js"

const Row = Schema.Struct({
  id: Schema.Int,
  items: Schema.Array(Schema.Struct({ name: Schema.String })),
})
const rows = store("kv", "rows", Row)
const run = (kv, program) => Effect.runPromise(Effect.provideService(program, Sdk, { kv }))
const mismatch = (error) => {
  assert.deepEqual(error, { _tag: "StorageSchemaMismatch" })
  return true
}

test("read for update rejects a lossy codec before CAS and checks a conflicting row", async () => {
  const kv = memoryStore()
  const current = { id: 1, items: [{ name: "desk", extra: "private" }] }
  await kv.set("rows:1", current)
  const old = await run(kv, rows.get("1"))
  assert.deepEqual(old, { id: 1, items: [{ name: "desk" }] })
  await assert.rejects(run(kv, rows.getForUpdate("1")), mismatch)
  await assert.rejects(run(kv, rows.compareAndSwap("1", old, { ...old, id: 2 })), mismatch)
  assert.deepEqual(await kv.get("rows:1"), current)
  const dates = store("kv", "dates", Schema.DateFromString)
  await kv.set("dates:1", "2026-12-31")
  await assert.rejects(run(kv, dates.getForUpdate("1")), mismatch)
  await kv.set("dates:1", "2026-12-31T00:00:00.000Z")
  assert.ok((await run(kv, dates.getForUpdate("1"))) instanceof Date)
})

test("strong reads distinguish creation, malformed data and genuine contention", async () => {
  const memory = memoryStore()
  const kv = {
    ...memory,
    get(key, opts) {
      assert.equal(opts.consistent, true)
      return memory.get(key)
    },
    getMany(keys, opts) {
      assert.equal(opts.consistent, true)
      return memory.getMany(keys)
    },
  }
  assert.equal(await run(kv, rows.getForUpdate("q")), null)
  const a = { items: [{ name: "desk" }], id: 1 }
  assert.equal((await run(kv, rows.compareAndSwap("q", null, a))).ok, true)
  await memory.set("rows:q", a)
  const original = await run(kv, rows.getForUpdate("q"))
  assert.deepEqual(original, a)
  const b = { ...a, id: 2 }
  await memory.set("rows:q", b)
  assert.deepEqual(await run(kv, rows.compareAndSwap("q", original, a)), { ok: false, value: b })
  assert.deepEqual(await run(kv, rows.getMany(["missing", "q"], true)), [null, b])
  await memory.set("rows:q", { id: "bad" })
  await assert.rejects(run(kv, rows.getForUpdate("q")), { _tag: "SchemaError" })
})
