import test from "node:test"
import assert from "node:assert/strict"
import { Clock, Effect, Logger, Schema } from "effect"
import { memoryStore } from "../packages/testing/dist/storage.js"
import { Tasks } from "../packages/runtime/dist/index.js"
import { Sdk } from "../packages/runtime/dist/sdk.js"
import { complete, continueAfter, workflow } from "../packages/runtime/dist/workflow.js"

function host() {
  const env = { time: 1000, queue: [], lose: false }
  env.sdk = { kv: memoryStore(() => env.time) }
  const tasks = {
    enqueue: async (name, input, timing) => {
      if (env.lose) throw Error("queue unavailable")
      env.queue.push({ name, input, timing })
    },
  }
  const clock = {
    currentTimeMillisUnsafe: () => env.time * 1000,
    currentTimeMillis: Effect.sync(() => env.time * 1000),
    currentTimeNanosUnsafe: () => BigInt(env.time) * 1_000_000_000n,
    currentTimeNanos: Effect.sync(() => BigInt(env.time) * 1_000_000_000n),
    sleep: () => Effect.die(Error("No timers")),
  }
  env.run = (program) =>
    Effect.runPromise(
      program.pipe(
        Effect.provideService(Sdk, env.sdk),
        Effect.provideService(Tasks, tasks),
        Effect.provideService(Clock.Clock, clock),
        // Expected handler failures are logged by the workflow; keep output quiet.
        Effect.provide(Logger.layer([])),
      ),
    )
  return env
}

const define = (run, options = {}) =>
  workflow({
    name: "report",
    task: "reportWorker",
    version: 1,
    input: Schema.Struct({ n: Schema.Int }),
    leaseSeconds: 10,
    retryDelay: 5,
    run,
    ...options,
  })
const done = () => Effect.succeed(complete("ok"))
const wake = { version: 1, id: "a" }

// Holds a handler open until the test releases it.
function gate() {
  let enter, release
  const entered = new Promise((r) => (enter = r))
  const released = new Promise((r) => (release = r))
  return {
    entered,
    release,
    wait: Effect.promise(() => {
      enter()
      return released
    }),
  }
}

test("start is idempotent under races and rejects different input", async () => {
  const env = host()
  const flow = define(done)
  const results = await env.run(
    Effect.all([flow.start("a", { n: 1 }), flow.start("a", { n: 1 })], { concurrency: 2 }),
  )
  assert.equal(results.filter((r) => r.created).length, 1)
  await assert.rejects(env.run(flow.start("a", { n: 2 })), { _tag: "WorkflowConflict" })
  await assert.rejects(env.run(flow.start("bad:id", { n: 1 })), { _tag: "InvalidWorkflowId" })
  assert.deepEqual(env.queue[0], { name: "reportWorker", input: wake, timing: undefined })
  await assert.rejects(env.run(flow.execute({ version: 2, id: "a" })))
  assert.deepEqual(await env.run(flow.execute({ version: 1, id: "none" })), { status: "missing" })
})

test("one claim wins; duplicates after completion do nothing", async () => {
  const env = host()
  const held = gate()
  let runs = 0
  const flow = define(() =>
    Effect.gen(function* () {
      runs++
      yield* held.wait
      return complete(runs)
    }),
  )
  await env.run(flow.start("a", { n: 1 }))
  const both = Promise.all([env.run(flow.execute(wake)), env.run(flow.execute(wake))])
  await held.entered
  held.release()
  assert.deepEqual((await both).map((r) => r.status).sort(), ["busy", "completed"])
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "finished" })
  assert.equal(runs, 1)
  assert.equal((await env.run(flow.get("a"))).output, 1)
})

test("expired lease is recovered and the stale owner is fenced", async () => {
  const env = host()
  const held = gate()
  let calls = 0
  const flow = define(() =>
    Effect.gen(function* () {
      const call = ++calls
      if (call === 1) yield* held.wait
      return complete(call)
    }),
  )
  await env.run(flow.start("a", { n: 1 }))
  const stale = env.run(flow.execute(wake))
  await held.entered
  assert.equal((await env.run(flow.recover())).enqueued, 0)
  env.time += 10
  env.queue.length = 0
  assert.equal((await env.run(flow.recover())).enqueued, 1)
  assert.deepEqual(await env.run(flow.execute(env.queue[0].input)), { status: "completed" })
  held.release()
  assert.deepEqual(await stale, { status: "stale" })
  assert.equal((await env.run(flow.get("a"))).output, 2)
})

test("a completion after lease expiry is rejected even without a new claimant", async () => {
  const env = host()
  const flow = define(() =>
    Effect.sync(() => {
      env.time += 10
      return complete()
    }),
  )
  await env.run(flow.start("a", { n: 1 }))
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "stale" })
  assert.equal((await env.run(flow.get("a"))).status, "running")
})

test("checkpoints survive failure and continuation", async () => {
  const env = host()
  let effects = 0
  let runs = 0
  const flow = define((input, ctx) =>
    Effect.gen(function* () {
      runs++
      const values = yield* Effect.all(
        ["first", "second"].map((key) =>
          ctx.step(
            key,
            Schema.NumberFromString,
            Effect.sync(() => (++effects, input.n)),
          ),
        ),
        { concurrency: 2 },
      )
      if (runs === 1) return yield* Effect.fail("boom")
      if (runs === 2) return continueAfter(20)
      return complete(values[0] + values[1])
    }),
  )
  await env.run(flow.start("a", { n: 4 }))
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "retry" })
  assert.deepEqual(env.queue.at(-1).timing, { delay: 5 })
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "not-due" })
  env.time += 5
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "continued" })
  assert.deepEqual((await env.run(flow.get("a"))).checkpoints, { first: "4", second: "4" })
  env.time += 20
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "completed" })
  assert.equal(effects, 2)
  const row = await env.run(flow.get("a"))
  assert.equal(row.output, 8)
  assert.deepEqual(row.checkpoints, {})
})

test("lost enqueues are repaired by recovery", async () => {
  const env = host()
  let runs = 0
  const flow = define(() => Effect.sync(() => (++runs === 1 ? continueAfter(100000) : complete())))
  env.lose = true
  assert.deepEqual(await env.run(flow.start("a", { n: 1 })), { created: true, enqueued: false })
  assert.equal((await env.run(flow.recover())).failed, 1)
  env.lose = false
  assert.equal((await env.run(flow.recover())).enqueued, 1)
  env.queue.length = 0
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "continued" })
  // Longer than the queue accepts, so only recovery can wake it.
  assert.equal(env.queue.length, 0)
  env.time += 99999
  assert.equal((await env.run(flow.recover())).enqueued, 0)
  env.time += 1
  assert.equal((await env.run(flow.recover())).enqueued, 1)
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "completed" })
})

test("repeated failures and abandoned leases end as failed", async () => {
  const env = host()
  const flow = define(() => Effect.die(Error("broken")), { maxAttempts: 2, retainSeconds: 60 })
  await env.run(flow.start("a", { n: 1 }))
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "retry" })
  env.time += 5
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "failed" })
  env.time += 60
  assert.equal(await env.run(flow.get("a")), null)

  const held = gate()
  const stuck = define(() => Effect.as(held.wait, complete()), { maxAttempts: 1 })
  await env.run(stuck.start("b", { n: 1 }))
  const owner = env.run(stuck.execute({ version: 1, id: "b" }))
  await held.entered
  env.time += 10
  assert.deepEqual(await env.run(stuck.execute({ version: 1, id: "b" })), { status: "failed" })
  held.release()
  assert.deepEqual(await owner, { status: "stale" })
})

test("recovery pages persist their position and skip foreign rows", async () => {
  const env = host()
  const flow = define(done)
  for (const id of ["a", "b", "c", "d", "e"]) await env.run(flow.start(id, { n: 1 }))
  await env.sdk.kv.set("wf:report:0", { junk: true })
  await define(done, { version: 2 }).start("f", { n: 1 }).pipe(env.run)
  await define(done, { name: "report_other" }).start("z", { n: 1 }).pipe(env.run)
  env.queue.length = 0
  const sweeps = []
  do sweeps.push(await env.run(flow.recover({ limit: 2 })))
  while (sweeps.at(-1).more)
  assert.equal(sweeps.length, 4)
  assert.deepEqual(
    env.queue.map((q) => q.input.id),
    ["a", "b", "c", "d", "e"],
  )
  assert.equal(
    sweeps.reduce((sum, s) => sum + s.invalid, 0),
    2,
  )
  assert.equal((await env.run(flow.recover({ limit: 100 }))).scanned, 7)
  assert.deepEqual(await env.run(flow.execute({ version: 1, id: "f" })), {
    status: "incompatible",
  })
  await assert.rejects(env.run(flow.recover({ limit: 101 })), { _tag: "InvalidPage" })
})

test("compiled workflow resumes in a new V8 isolate after a lost wake-up", async (t) => {
  const { mkdtemp, writeFile, mkdir, rm } = await import("node:fs/promises")
  const { sandbox } = await import("../packages/testing/dist/index.js")
  const { compile } = await import("../packages/compiler/dist/index.js")
  const root = await mkdtemp("examples/playground/.teleffect-test-")
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(root + "/src/tasks", { recursive: true })
  await writeFile(root + "/src/schema.ts", "export {}")
  await writeFile(
    root + "/src/flow.ts",
    `
 import * as Effect from "effect/Effect"
 import * as Schema from "effect/Schema"
 import { workflow, complete } from "@teleffect/runtime/workflow"
 export const flow=workflow({name:"probe",task:"work",version:1,input:Schema.Int,run:(n,ctx)=>Effect.gen(function*(){
   const value=yield* ctx.step("sum",Schema.Int,Effect.succeed(n+1))
   return complete(value)
 })})
 `,
  )
  for (const [name, body] of Object.entries({
    start: 'task(contract("start",Schema.Struct({}), Schema.Unknown),()=>flow.start("test",41))',
    work: "task(flow.contract,flow.execute)",
    sweep: 'task(sweepContract("sweep"),()=>flow.recover())',
  })) {
    await writeFile(
      root + "/src/tasks/" + name + ".ts",
      `
 import * as Schema from "effect/Schema"
 import {contract} from "@teleffect/rpc"
 import {task} from "@teleffect/runtime/native"
 import {sweepContract} from "@teleffect/runtime/workflow"
 import {flow} from "../flow.js"
 export default ${body}
 `,
    )
  }
  const { sources } = await compile(root)
  const kv = memoryStore(),
    queue = []
  const sdk = { kv, tasks: { enqueue: async (name, input) => queue.push({ name, input }) } }
  const run = (name, input) =>
    sandbox(sources, { sdk }).invoke("tasks/" + name, input, { task: { name } })
  assert.equal((await run("start", {})).created, true)
  queue.length = 0
  assert.equal((await run("sweep", { version: 1 })).enqueued, 1)
  assert.equal((await run(queue[0].name, queue[0].input)).status, "completed")
  assert.equal((await kv.get("wf:probe:test")).output, 42)
})

test("parallel calls sharing one checkpoint run the effect once", { timeout: 2000 }, async () => {
  const env = host()
  let calls = 0
  const flow = define((_, ctx) =>
    Effect.gen(function* () {
      const run = () =>
        ctx.step(
          "charge",
          Schema.Int,
          Effect.gen(function* () {
            yield* Effect.yieldNow
            return ++calls
          }),
        )
      return complete(yield* Effect.all([run(), run(), run()], { concurrency: 3 }))
    }),
  )
  await env.run(flow.start("a", { n: 1 }))
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "completed" })
  assert.equal(calls, 1)
  assert.deepEqual((await env.run(flow.get("a"))).output, [1, 1, 1])
})

test("an expired worker refuses to begin another checkpoint", async () => {
  const env = host()
  let calls = 0
  const flow = define((_, ctx) =>
    Effect.gen(function* () {
      env.time += 11
      yield* ctx.step(
        "late",
        Schema.Int,
        Effect.sync(() => ++calls),
      )
      return complete()
    }),
  )
  await env.run(flow.start("a", { n: 1 }))
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "stale" })
  assert.equal(calls, 0)
})

test("recovery never dispatches malformed or misplaced rows", async () => {
  const env = host()
  const flow = define(done)
  await env.run(flow.start("a", { n: 1 }))
  env.queue.length = 0
  const row = await env.run(flow.get("a"))
  await env.sdk.kv.set("wf:report:a", { ...row, id: "b" })
  await env.sdk.kv.set("wf:report:c", { ...row, id: "c", status: "running", lease: null })
  await env.sdk.kv.set("wf:report:d", { ...row, id: "d", attempts: -1 })
  await assert.rejects(env.run(flow.execute(wake)), { _tag: "InvalidWorkflowRecord" })
  assert.deepEqual(await env.run(flow.recover()), {
    scanned: 3,
    enqueued: 0,
    failed: 0,
    invalid: 3,
    more: false,
  })
  assert.deepEqual(env.queue, [])
})

test("a nested checkpoint cannot wait on its own lock", { timeout: 2000 }, async () => {
  const env = host()
  const flow = define(
    (_, ctx) =>
      Effect.gen(function* () {
        yield* ctx.step("loop", Schema.Int, ctx.step("loop", Schema.Int, Effect.succeed(1)))
        return complete()
      }),
    { maxAttempts: 1 },
  )
  await env.run(flow.start("a", { n: 1 }))
  assert.deepEqual(await env.run(flow.execute(wake)), { status: "failed" })
})
