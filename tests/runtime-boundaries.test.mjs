import test from "node:test"
import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { Clock, Effect, Schema } from "effect"
import { compile } from "../packages/compiler/dist/index.js"
import { contract, client, assertJson, payload } from "../packages/rpc/dist/index.js"
import { enqueue, Tasks } from "../packages/runtime/dist/index.js"
import { sandbox } from "../packages/testing/dist/index.js"

test("JSON wire rejects silent data loss and avoids evaluating getters", () => {
  const shared = { a: 1 }
  const cycle = {}
  cycle.self = cycle
  let getters = 0
  const dynamic = {
    get value() {
      getters++
      return 5
    },
  }
  const hidden = Object.defineProperty({}, "toJSON", { value: () => undefined })
  assert.doesNotThrow(() => assertJson({ a: shared, b: [shared, null, false, 0] }))
  for (const value of [
    NaN,
    Infinity,
    undefined,
    3n,
    new Map(),
    new Date(),
    cycle,
    hidden,
    dynamic,
    { [Symbol()]: true },
    Array(1),
    Object.assign([0], { extra: 1 }),
  ]) {
    assert.throws(() => assertJson(value), TypeError)
  }
  assert.equal(getters, 0)
  assert.throws(() => payload([]), TypeError)
  assert.throws(() => contract(undefined, Schema.Unknown, Schema.Unknown))
})

test("RPC validates responses before applying permissive output schemas", async () => {
  let requests = 0
  const call = client({
    call: (_, input, done) => {
      requests++
      done(null, { id: 1n })
    },
  })
  const spec = contract("read", Schema.Unknown, Schema.Unknown)
  await assert.rejects(Effect.runPromise(call(spec, { time: new Date() })), {
    _tag: "InvalidPayload",
  })
  assert.equal(requests, 0)
  await assert.rejects(Effect.runPromise(call(spec, {})), { _tag: "InvalidResponse" })
  assert.equal(requests, 1)
})

test("task validation uses the Effect clock and distinguishes SDK refusals", async () => {
  const sent = []
  const task = contract("work", Schema.Unknown, Schema.Null)
  const error = { type: "NO_TASK", description: "Missing task", parameters: { retry_after: 5 } }
  const run = (body, timing) =>
    Effect.runPromise(
      enqueue(task, body, timing).pipe(
        Effect.provideService(Clock.Clock, { currentTimeMillis: Effect.succeed(1000999) }),
        Effect.provideService(Tasks, {
          enqueue: async (name, input, time) => {
            sent.push(time)
            if (input.fail) throw error
          },
        }),
      ),
    )
  for (const timing of [
    null,
    { delay: 0, unexpected: 1 },
    { delay: 0.5 },
    { at: 999 },
    { at: "1001" },
    { at: 87401 },
    { delay: 0, at: 1000 },
    {},
  ]) {
    await assert.rejects(run({}, timing), { _tag: "InvalidTiming" })
  }
  await assert.rejects(run({ id: 1n }), { _tag: "InvalidPayload" })
  assert.deepEqual(sent, [])
  for (const timing of [undefined, { at: 1000 }, { at: 87400 }, { delay: 0 }, { delay: 86400 }])
    await run({}, timing)
  assert.equal(sent.length, 5)
  await assert.rejects(run({ fail: true }), { _tag: "TaskError", ...error })
})

test("only deliberate endpoint refusals are exposed and each invocation cleans up", async (t) => {
  const root = await mkdtemp("examples/playground/.teleffect-test-")
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(root + "/src/endpoints", { recursive: true })
  await writeFile(root + "/src/schema.ts", "export {}")
  await writeFile(
    root + "/src/endpoints/access.ts",
    `
  import * as Effect from "effect/Effect"
  import * as Schema from "effect/Schema"
  import { AuthUser, refuse } from "@teleffect/runtime"
  import { endpoint } from "@teleffect/runtime/native"
  import { contract } from "@teleffect/rpc"
  import { api } from "sdk"
  const spec=contract("access",Schema.Struct({action:Schema.String}),Schema.Int)
  export default endpoint(spec,input=>Effect.gen(function*(){
    const user=yield* AuthUser
    yield* Effect.addFinalizer(()=>Effect.sync(()=>api.closed(user.id)))
    if(input.action==="deny")return yield* refuse("DENIED","Access denied")
    if(input.action==="private")return yield* Effect.fail({_tag:"PublicError",description:"sensitive",code:"DENIED"})
    yield* Effect.yieldNow
    return user.id
  }))
  `,
  )
  const { sources } = await compile(root)
  const closed = []
  class EndpointError extends Error {
    constructor(message, parameters) {
      super(message)
      this.code = parameters.code
    }
  }
  const { invoke } = sandbox(sources, {
    sdk: { EndpointError, api: { closed: (id) => closed.push(id) } },
  })
  const call = (id, action) =>
    invoke("endpoints/access", { action }, { initData: { user: { id } } })
  assert.deepEqual(await Promise.all([call(1, "ok"), call(2, "ok")]), [1, 2])
  await assert.rejects(call(3, "deny"), (e) => e instanceof EndpointError && e.code === "DENIED")
  await assert.rejects(call(4, "private"), (e) => !(e instanceof EndpointError))
  for (const id of [-1, 0, null, 1.2, "5"])
    await assert.rejects(call(id, "ok"), { code: "UNAUTHORIZED" })
  await assert.rejects(call(5, 8), { code: "BAD_INPUT" })
  assert.deepEqual(closed.sort(), [1, 2, 3, 4])
})

test("opt-in input rejection uses the same finite message list locally and in a compiled endpoint", async (t) => {
  const root = await mkdtemp("examples/playground/.teleffect-test-")
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(root + "/src/endpoints", { recursive: true })
  await writeFile(root + "/src/schema.ts", "export {}")
  const messages = { LIMIT: "Too many entries" }
  function classify(value) {
    if (value.action === "throw") throw Error("private")
    return value.action
  }
  const spec = contract("save", Schema.Struct({ id: Schema.Int }), Schema.Int, {
    inputErrors: { messages, classify },
  })
  await writeFile(
    root + "/src/endpoints/save.ts",
    `
    import * as Effect from "effect/Effect"
    import * as Schema from "effect/Schema"
    import { endpoint } from "@teleffect/runtime/native"
    import { contract } from "@teleffect/rpc"
    const spec = contract("save", Schema.Struct({ id: Schema.Int }), Schema.Int, {
      inputErrors: { messages: ${JSON.stringify(messages)}, classify: ${classify.toString()} },
    })
    export default endpoint(spec, ({id}) => Effect.succeed(id))
  `,
  )
  messages.LIMIT = "private"
  const { sources } = await compile(root)
  class EndpointError extends Error {
    constructor(message, parameters) {
      super(message)
      this.code = parameters.code
    }
  }
  const { invoke } = sandbox(sources, { sdk: { EndpointError } })
  let requests = 0
  const call = client({ call: () => requests++ })
  const remote = (input) => invoke("endpoints/save", input, { initData: { user: { id: 1 } } })
  for (const action of ["LIMIT", "private", "toString", "throw"]) {
    const input = { action }
    const expected =
      action === "LIMIT"
        ? { code: action, message: "Too many entries" }
        : { code: "BAD_INPUT", message: "Invalid input" }
    await assert.rejects(Effect.runPromise(call(spec, input)), {
      ...expected,
      _tag: "EndpointError",
    })
    await assert.rejects(remote(input), expected)
  }
  assert.equal(requests, 0)
  assert.equal(await remote({ id: 7 }), 7)
  assert.throws(
    () =>
      contract("bad", Schema.Unknown, Schema.Int, {
        inputErrors: { messages: { "not a code": "oops" }, classify },
      }),
    /Invalid public/,
  )
})
