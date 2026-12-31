import test from "node:test"
import assert from "node:assert/strict"
import { Clock, Duration, Effect, Schema } from "effect"
import { createSSRApp } from "vue"
import { client, contract } from "../packages/rpc/dist/index.js"
import {
  telegramTimeoutKey,
  telegramTransportKey,
  useTelegramQuery,
  useTelegramMutation,
} from "../packages/vue/dist/index.js"

const Echo = contract("echo", Schema.Struct({ id: Schema.Int }), Schema.String)
const flush = () => new Promise((resolve) => setImmediate(resolve))

function bridge() {
  const calls = []
  const transport = {
    call(_name, _input, done) {
      calls.push(done)
    },
  }
  return { transport, calls }
}

test("RPC only arms the Effect clock for opt-in deadlines and cleans up on completion", async () => {
  const { transport, calls } = bridge()
  const timers = []
  const clock = {
    sleep: (duration) =>
      Effect.callback((resume) => {
        const timer = { ms: Duration.toMillis(duration), resume, cleared: false }
        timers.push(timer)
        return Effect.sync(() => {
          timer.cleared = true
        })
      }),
  }
  const run = (options) =>
    Effect.runPromise(
      Effect.provideService(client(transport, options)(Echo, { id: 1 }), Clock.Clock, clock),
    )
  const unlimited = run()
  await flush()
  assert.equal(timers.length, 0)
  calls[0](null, "original")
  assert.equal(await unlimited, "original")

  const timed = run({ timeoutMs: 18_000 })
  await flush()
  assert.equal(timers[0].ms, 18_000)
  timers[0].resume(Effect.void)
  await assert.rejects(timed, { _tag: "RpcTimeout", name: "echo", timeoutMs: 18_000 })
  assert.equal(calls.length, 2)
  calls[1]({ type: "ENDPOINT_ERROR", message: "late" })

  const success = run({ timeoutMs: 18_000 })
  await flush()
  calls[2](null, "ok")
  assert.equal(await success, "ok")
  assert.equal(timers[1].cleared, true)

  const refused = run({ timeoutMs: 18_000 })
  await flush()
  calls[3]({ type: "ENDPOINT_ERROR", message: "denied", parameters: { code: "NO" } })
  await assert.rejects(refused, { _tag: "EndpointError", code: "NO" })
  assert.equal(timers[2].cleared, true)
})

test("invalid timeout values fail before dispatch", async () => {
  const { transport, calls } = bridge()
  for (const timeoutMs of [0, -1, 1.1, Infinity, NaN, null, "1", 2_147_483_648]) {
    const call = client(transport, { timeoutMs })
    await assert.rejects(
      Effect.runPromise(call(Echo, { id: 1 })),
      (e) => e._tag === "TransportError" && e.cause instanceof RangeError,
    )
  }
  assert.equal(calls.length, 0)
})

test("Vue accepts a default and local timeout, without retries or late state changes", async () => {
  const { transport, calls } = bridge()
  const app = createSSRApp({})
  app.provide(telegramTransportKey, () => transport)
  app.provide(telegramTimeoutKey, 10)
  const query = app.runWithContext(() => useTelegramQuery(Echo, { id: 1 }))
  const mutation = app.runWithContext(() => useTelegramMutation(Echo, { timeoutMs: 20 }))
  assert.equal(calls.length, 0)
  const result = await query.refetch()
  assert.deepEqual(result, {
    ok: false,
    error: { _tag: "RpcTimeout", name: "echo", timeoutMs: 10 },
  })
  assert.equal(query.isPending.value, false)
  assert.equal(query.error.value, result.error)
  const late = await mutation.mutate({ id: 2 })
  assert.deepEqual(late, { ok: false, error: { _tag: "RpcTimeout", name: "echo", timeoutMs: 20 } })
  assert.equal(mutation.isPending.value, false)
  assert.equal(calls.length, 2)
  transport.call = (_name, _input, done) => {
    calls.push(done)
    done(null, "fresh")
  }
  assert.deepEqual(await mutation.mutate({ id: 3 }), { ok: true, data: "fresh" })
  calls[0](null, "stale")
  calls[1](null, "stale")
  await flush()
  assert.equal(query.data.value, undefined)
  assert.equal(query.error.value, result.error)
  assert.equal(mutation.data.value, "fresh")
  assert.equal(mutation.error.value, undefined)
  assert.equal(calls.length, 3)
})
