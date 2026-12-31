import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile, mkdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Layer, Schema } from "effect"
import { sandbox } from "../packages/testing/dist/index.js"
import { compile, emit } from "../packages/compiler/dist/index.js"
import { BotApi, bot, Tasks, enqueue } from "../packages/runtime/dist/index.js"
import { client, contract } from "../packages/rpc/dist/index.js"

const root = "examples/playground"
const artifact = await compile(root)
class EndpointError extends Error {
  constructor(message, parameters) {
    super(message)
    this.parameters = parameters
  }
}
function mock() {
  const messages = [],
    jobs = []
  const sdk = {
    api: { sendMessage: async (args) => messages.push(structuredClone(args)) },
    tasks: { enqueue: async (...args) => jobs.push(structuredClone(args)) },
    EndpointError,
  }
  const column = {
    primaryKey() {
      return this
    },
    notNull() {
      return this
    },
    default() {
      return this
    },
  }
  return {
    ...sandbox(artifact.sources, {
      sdk,
      "sdk/db": { table: (name) => name, integer: () => column },
    }),
    messages,
    jobs,
  }
}

test("all modules link and evaluate in bare V8", async () => {
  const vm = mock()
  for (const name of Object.keys(artifact.sources)) await vm.load(name)
  assert.equal((await vm.load("schema.js")).counters, "counters")
  assert.deepEqual(structuredClone(await vm.invoke("tasks/health", { version: 1 })), {
    ok: true,
    answer: 42,
  })
})

test("handler, native enqueue and fresh task invocation", async () => {
  const { invoke, messages, jobs } = mock()
  const chat = { id: 123 }
  for (const text of ["/start", "hi", "/remind"])
    await invoke("handlers/message", { chat, text }, { update: { message: { chat, text } } })
  assert.deepEqual(messages, [
    { chat_id: 123, text: "Hello from Teleffect!" },
    { chat_id: 123, text: "hi" },
  ])
  assert.deepEqual(jobs, [
    ["sendReminder", { version: 1, chatId: 123, text: "Time to stretch!" }, { delay: 60 }],
  ])
  const fresh = mock()
  await fresh.invoke("tasks/sendReminder", jobs[0][1], { task: { name: "sendReminder" } })
  assert.deepEqual(fresh.messages, [{ chat_id: 123, text: "Time to stretch!" }])
  await assert.rejects(invoke("handlers/message", { chat: { id: "123" } }))
  await assert.rejects(invoke("tasks/sendReminder", { ...jobs[0][1], version: 2 }))
})

test("profile trusts ctx alone, rejects missing identity and malformed input", async () => {
  const { invoke } = mock()
  const call = (data, ctx) => invoke("endpoints/getProfile", data, ctx)
  const ctx = { initData: { user: { id: 9, first_name: "Ada" } } }
  assert.deepEqual(structuredClone(await call({ id: 100 }, ctx)), { id: 9, firstName: "Ada" })
  await assert.rejects(
    call({}, {}),
    (e) => e instanceof EndpointError && e.parameters.code === "UNAUTHORIZED",
  )
  await assert.rejects(
    call([], ctx),
    (e) => e instanceof EndpointError && e.parameters.code === "BAD_INPUT",
  )
  await assert.rejects(
    call({}, { initData: { user: { id: 1 } } }),
    (e) => !(e instanceof EndpointError),
  )
})

test("mock Layer preserves retry_after, unknown defects and releases resources", async () => {
  const program = bot("sendMessage", { chat_id: 1, text: "ok" })
  let closed = 0
  const failWith = (cause) =>
    program.pipe(
      Effect.provide(
        Layer.succeed(BotApi, {
          sendMessage: async () => {
            throw cause
          },
        }),
      ),
      Effect.ensuring(Effect.sync(() => closed++)),
    )
  const failure = await Effect.runPromise(
    Effect.flip(failWith({ code: 429, parameters: { retry_after: 3 }, description: "wait" })),
  )
  assert.equal(failure.retryAfter, 3)
  assert.equal(failure.code, 429)
  await assert.rejects(Effect.runPromise(Effect.flip(failWith(new Error("defect")))), /defect/)
  assert.equal(closed, 2)
})

test("RPC roundtrip, malformed response, expected and unexpected failures", async () => {
  const c = contract("query", Schema.Struct({ when: Schema.DateFromString }), Schema.Int)
  const fn = (cb) =>
    client({
      call: (name, data, done) => {
        assert.equal(name, "query")
        assert.equal(typeof data.when, "string")
        cb(done)
      },
    })(c, { when: new Date(0) })
  assert.equal(await Effect.runPromise(fn((done) => done(null, 5))), 5)
  await assert.rejects(Effect.runPromise(fn((done) => done(null, "5"))))
  const err = await Effect.runPromise(
    Effect.flip(
      fn((done) =>
        done({ type: "ENDPOINT_ERROR", message: "denied", parameters: { code: "FORBIDDEN" } }),
      ),
    ),
  )
  assert.equal(err.code, "FORBIDDEN")
  assert.equal(
    (await Effect.runPromise(Effect.flip(fn((done) => done({ type: "UNAUTHORIZED" })))))._tag,
    "TransportError",
  )
})

test("invalid delays or task input never reach SDK", async () => {
  const spec = contract("x", Schema.Struct({ n: Schema.Int }), Schema.Null)
  for (const [n, opts] of [
    [1, { at: Date.now() }],
    [1, { delay: -1 }],
    [1, { delay: 86401 }],
    [1, { delay: 0, at: 0 }],
    ["a", {}],
  ]) {
    const result = await Effect.runPromise(
      Effect.flip(
        enqueue(spec, { n }, opts).pipe(
          Effect.provideService(Tasks, { enqueue: () => assert.fail() }),
        ),
      ),
    )
    assert.notEqual(result._tag, "TaskError")
  }
})

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "teleffect-test-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, "src/tasks"), { recursive: true })
  await writeFile(join(dir, "src/schema.ts"), "export const descriptor={}")
  return dir
}
test("deterministic canonical schema, no overwrite of added files", async (t) => {
  const dir = await fixture(t)
  for (const id of ["a", "b"])
    await writeFile(
      join(dir, "src/tasks/" + id + ".ts"),
      'import {descriptor} from "../schema.js"; export default ()=>descriptor',
    )
  const a = await compile(dir),
    b = await compile(dir)
  assert.equal(a.hash, b.hash)
  const vm = sandbox(a.sources)
  assert.equal(await vm.invoke("tasks/a", {}), (await vm.load("schema.js")).descriptor)
  const out = await emit(dir, a)
  assert.equal(await emit(dir, b), out)
  await writeFile(join(out, "tgcloud/manual.js"), "")
  await assert.rejects(emit(dir, b), /Modified artifact/)
})

test("incompatible code, invalid names and schedules fail before emission", async (t) => {
  const dir = await fixture(t)
  const file = join(dir, "src/tasks/bad.ts")
  for (const body of [
    "setTimeout(()=>{},0)",
    "globalThis.fetch('x')",
    "import('./'+name)",
    "import('node:fs')",
    "process.env.TOKEN",
    "require('node:fs')",
  ]) {
    await writeFile(file, "export default ()=>" + body)
    await assert.rejects(compile(dir), undefined, body)
  }
  await writeFile(file, "export default ()=>1")
  await writeFile(
    join(dir, "teleffect.json"),
    JSON.stringify({ schedules: { x: { task: "bad", cron: "* * * * * *" } } }),
  )
  await assert.rejects(compile(dir), /schedule/)
  await writeFile(join(dir, "src/tasks/no-name.ts"), "")
  await assert.rejects(compile(dir), /Invalid tasks/)
})
