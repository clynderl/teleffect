import test from "node:test"
import assert from "node:assert/strict"
import { Effect, Schema } from "effect"
import { sandbox } from "../packages/testing/dist/index.js"
import { memoryStore } from "../packages/testing/dist/storage.js"
import { Sdk, counter, store } from "../packages/runtime/dist/sdk.js"

const run = (sdk, program) => Effect.runPromise(program.pipe(Effect.provideService(Sdk, sdk)))
const SAFE = Number.MAX_SAFE_INTEGER
const BIG = BigInt(SAFE)
const MAX = 2n ** 63n - 1n
const MIN = -(2n ** 63n)
const exact = { bigint: true }

test("counters stay exact across the safe integer boundary in both directions", async () => {
  const kv = memoryStore()
  const hits = counter("kv", "n")
  await kv.set("n:up", SAFE)
  await kv.set("n:down", -SAFE)
  assert.equal(await run({ kv }, hits.incr("up")), BIG + 1n)
  assert.equal(await run({ kv }, hits.incr("up")), BIG + 2n)
  assert.equal(await run({ kv }, hits.decr("up", 2)), SAFE)
  assert.equal(await run({ kv }, hits.decr("down", 2)), -BIG - 2n)
  assert.equal(await run({ kv }, hits.incr("down", 2)), -SAFE)
})

test("bigint reads are opt-in and default rounding never reaches storage", async () => {
  const kv = memoryStore()
  await kv.set("a", BIG + 2n)
  await kv.set("small", 5n)
  assert.equal(await kv.get("a"), Number(BIG + 2n))
  assert.equal(await kv.incr("a", 0), Number(BIG + 2n))
  assert.equal(await kv.get("a", exact), BIG + 2n)
  assert.deepEqual(await kv.getMany(["a", "small", "none"], exact), [BIG + 2n, 5, null])
  assert.deepEqual((await kv.entries({ limit: 1, ...exact })).entries, [["a", BIG + 2n]])
  assert.equal(typeof (await kv.entries()).entries[0][1], "number")

  await kv.set("a", BIG + 3n)
  await kv.incr("a", 1)
  const rounded = await kv.get("a")
  assert.notEqual(BigInt(rounded), BIG + 4n)
  assert.deepEqual(await kv.compareAndSwap("a", rounded, 0, exact), { ok: false, value: BIG + 4n })
  assert.deepEqual(await kv.compareAndSwap("a", BIG + 4n, BIG + 6n, exact), {
    ok: true,
    value: BIG + 6n,
  })
  assert.equal((await kv.compareAndSwap("small", 5n, 6)).ok, true)
  // A large integer written as a number keeps the exact value of that number.
  await kv.set("double", 2 ** 60)
  assert.equal(await kv.incr("double", 1, exact), 2n ** 60n + 1n)
})

test("signed 64-bit overflow and invalid input leave the row untouched", async () => {
  let time = 0
  const kv = memoryStore(() => time)
  await kv.set("max", MAX - 1n, { ttl: 5 })
  await kv.set("min", MIN + 1n)
  assert.equal(await kv.incr("max", 1, exact), MAX)
  assert.equal(await kv.decr("min", 1, exact), MIN)
  await assert.rejects(kv.incr("max"), RangeError)
  await assert.rejects(kv.decr("min"), RangeError)
  await assert.rejects(kv.set("max", MAX + 1n), RangeError)
  for (const delta of [0.5, NaN, 2 ** 53, 1n]) await assert.rejects(kv.incr("max", delta))
  assert.equal(await kv.get("max", exact), MAX)
  assert.equal(await kv.get("min", exact), MIN)
  for (const value of ["5", 1.5, { n: 1 }, 1e300]) {
    await kv.set("bad", value)
    await assert.rejects(kv.incr("bad"))
    assert.deepEqual(await kv.get("bad"), value)
  }
  await assert.rejects(kv.incr("missing", 0.5))
  assert.equal(await kv.get("missing"), null)
  time = 5
  assert.equal(await kv.get("max"), null)
})

test("increments keep the original TTL and create:false leaves missing keys absent", async () => {
  let time = 100
  const kv = memoryStore(() => time) // the original API, in seconds
  assert.equal(await kv.incr("a", 1, { create: false, ...exact }), null)
  assert.equal(await kv.decr("a", 1, exact), null)
  assert.deepEqual((await kv.list()).keys, [])
  assert.equal(await kv.incr("a", SAFE, { ttl: 10, ...exact }), SAFE)
  time = 109
  assert.equal(await kv.incr("a", 1, { ttl: 100, ...exact }), BIG + 1n)
  assert.equal(await kv.decr("a", 1, exact), SAFE)
  assert.equal(await kv.incr("a", -1, { create: false }), SAFE - 1)
  time = 110
  assert.equal(await kv.incr("a", 1, { create: false }), null)
  assert.equal(await kv.incr("a", -3), -3)
})

test("nowMs drives the VM Date and preserves the rest of its behavior", async () => {
  let ms = Date.parse("2027-01-10T08:00:00.123Z")
  const source = `
    const atLoad = Date.now()
    class Stamp extends Date { label() { return "stamp:" + this.getTime() } }
    export default () => {
      const date = new Date(), stamp = new Stamp()
      return {
        atLoad, now: Date.now(), date: date.getTime(), text: Date(), expected: date.toString(),
        fixed: [new Date(0).getTime(), new Date("2020-01-01").toISOString(),
          new Date(2020, 1, 3).getDate(), new Date(new Date(7)).getTime(), Date.UTC(1970, 0, 2)],
        invalid: Number.isNaN(new Date(undefined).getTime()),
        stamp: stamp.label(),
        checks: [date instanceof Date, stamp instanceof Stamp, stamp instanceof Date,
          date.constructor === Date, Object.getPrototypeOf(date) === Date.prototype,
          Date.name === "Date", Date.length === 7, Date.now.name === "now",
          !Object.keys(globalThis).includes("Date"), !Object.keys(Date).includes("now"),
          Object.prototype.toString.call(date) === "[object Date]"],
      }
    }`
  const app = sandbox({ "main.js": source }, {}, { nowMs: () => ms })
  const hostNow = Date.now
  const start = ms
  await app.load("main.js")
  ms += 1000
  const result = await app.invoke("main", null)
  assert.equal(result.atLoad, start)
  assert.equal(result.now, ms)
  assert.equal(result.date, ms)
  assert.equal(result.text, result.expected)
  assert.equal(result.stamp, "stamp:" + ms)
  assert.deepEqual([...result.fixed], [0, "2020-01-01T00:00:00.000Z", 3, 7, 86400000])
  assert.equal(result.invalid, true)
  assert.ok(result.checks.every(Boolean), result.checks.join())
  assert.equal(Date.now, hostNow)
})

test("without nowMs the sandbox follows the host clock", async () => {
  const app = sandbox({ "main.js": "export default () => [Date.now(), +new Date()]" })
  const before = Date.now()
  const times = await app.invoke("main", null)
  const after = Date.now()
  assert.ok([...times].every((t) => t >= before && t <= after))
})

test("two isolates and TTL advance together on one shared clock", async () => {
  let ms = 1_800_000_000_123
  const clock = { nowMs: () => ms }
  const kv = memoryStore(clock)
  const sources = {
    "main.js": `import { kv } from "sdk"
      export default async (write) => {
        if (write) await kv.set("a", Date.now(), { ttl: 2 })
        return [Date.now(), await kv.get("a")]
      }`,
  }
  const one = sandbox(sources, { sdk: { kv } }, clock)
  const two = sandbox(sources, { sdk: { kv } }, clock)
  const start = ms
  assert.deepEqual([...(await one.invoke("main", true))], [ms, start])
  ms += 1999
  assert.deepEqual([...(await two.invoke("main", false))], [ms, start])
  ms += 1
  for (const app of [one, two]) assert.deepEqual([...(await app.invoke("main", false))], [ms, null])
})

test("failure injection: a delayed 429 is timed from the refusal", async () => {
  let ms = Date.parse("2027-01-10T09:00:59Z")
  const api = {
    sendMessage: async () => {
      ms += 5000 // the response itself is slow
      throw Object.assign(Error("Too Many Requests"), {
        code: 429,
        parameters: { retry_after: 90 },
      })
    },
  }
  const source = `import { api } from "sdk"
    export default async () => {
      try { await api.sendMessage({}) }
      catch (e) { return Math.ceil((Date.now() + e.parameters.retry_after * 1000) / 60000) * 60000 }
    }`
  const app = sandbox({ "main.js": source }, { sdk: { api } }, { nowMs: () => ms })
  const due = await app.invoke("main", null)
  assert.equal(new Date(due).toISOString(), "2027-01-10T09:03:00.000Z")
})

test("failure injection: an empty page with an opaque cursor does not end a walk", async () => {
  const inner = memoryStore()
  await inner.set("n:a", 1)
  const cursors = []
  const kv = {
    ...inner,
    entries: async (page) => {
      cursors.push(page.cursor)
      if (page.cursor === undefined) return { entries: [], cursor: "opaque/1" }
      assert.equal(page.cursor, "opaque/1")
      return inner.entries({ ...page, cursor: null })
    },
  }
  const rows = store("kv", "n", Schema.Int)
  const found = []
  let cursor
  do {
    const page = await run({ kv }, rows.entries(cursor === undefined ? {} : { cursor }))
    found.push(...page.entries)
    cursor = page.cursor
  } while (cursor !== null)
  assert.deepEqual(found, [["a", 1]])
  assert.deepEqual(cursors, [undefined, "opaque/1"])
})

test("failure injection: a lost response can follow a committed write", async () => {
  const inner = memoryStore()
  await inner.set("n:a", 1)
  let lose = true
  const kv = {
    ...inner,
    compareAndSwap: async (...args) => {
      const result = await inner.compareAndSwap(...args)
      if (!lose) return result
      lose = false
      throw Error("response lost")
    },
  }
  const rows = store("kv", "n", Schema.Int)
  const error = await run({ kv }, Effect.flip(rows.compareAndSwap("a", 1, 2)))
  assert.equal(error.operation, "kv.compareAndSwap")
  // The retry reports a conflict whose current value is the one we wrote.
  assert.deepEqual(await run({ kv }, rows.compareAndSwap("a", 1, 2)), { ok: false, value: 2 })
})
