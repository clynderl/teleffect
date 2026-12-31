import test from "node:test"
import assert from "node:assert/strict"
import { Schema } from "effect"
import { createRenderer, createSSRApp, defineComponent, effectScope, h, nextTick, ref } from "vue"
import { renderToString } from "vue/server-renderer"
import { contract } from "../packages/rpc/dist/index.js"
import {
  provideTelegramTransport,
  telegramTransportKey,
  useTelegramMutation,
  useTelegramQuery,
} from "../packages/vue/dist/index.js"

const Echo = contract("echo", Schema.Struct({ id: Schema.Int }), Schema.String)

// Records calls so each test decides when and how they settle.
function fake() {
  const calls = []
  const transport = {
    call(name, input, done) {
      assert.equal(this, transport)
      calls.push({ name, input, done })
    },
  }
  return { calls, source: () => transport }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

const { createApp } = createRenderer({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert() {},
  remove() {},
  patchProp() {},
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null,
})

function mount(setup, source) {
  let state
  const app = createApp(
    defineComponent({
      setup() {
        state = setup()
        return () => null
      },
    }),
  )
  if (source) app.provide(telegramTransportKey, source)
  app.mount({})
  return { state, unmount: () => app.unmount() }
}

test("query waits for mount and enabled, then ignores stale responses", async () => {
  const { calls, source } = fake()
  const id = ref(1)
  const enabled = ref(false)
  const { state, unmount } = mount(() => {
    const query = useTelegramQuery(Echo, () => ({ id: id.value }), { enabled })
    assert.equal(calls.length, 0)
    return query
  }, source)
  assert.equal(calls.length, 0)

  enabled.value = true
  await nextTick()
  id.value = 2
  await nextTick()
  assert.deepEqual(
    calls.map((call) => call.input),
    [{ id: 1 }, { id: 2 }],
  )
  calls[1].done(null, "new")
  calls[0].done(null, "old")
  await flush()
  assert.equal(state.data.value, "new")
  assert.equal(state.isPending.value, false)

  const refetched = state.refetch()
  assert.equal(state.data.value, "new")
  assert.equal(state.isPending.value, true)
  calls[2].done({ type: "ENDPOINT_ERROR", message: "denied", parameters: { code: "NO" } })
  const result = await refetched
  assert.equal(result.ok, false)
  assert.equal(state.error.value._tag, "EndpointError")
  assert.equal(state.error.value.code, "NO")
  assert.equal(state.data.value, "new")

  id.value = 3
  await nextTick()
  assert.equal(state.data.value, undefined)
  assert.equal(state.error.value, undefined)
  enabled.value = false
  await nextTick()
  calls[3].done(null, "disabled")
  await flush()
  assert.equal(state.data.value, undefined)
  assert.equal(state.isPending.value, false)
  unmount()
})

test("unmount stops watching and drops the pending response", async () => {
  const { calls, source } = fake()
  const id = ref(1)
  const { state, unmount } = mount(() => useTelegramQuery(Echo, () => ({ id: id.value })), source)
  assert.equal(calls.length, 1)
  unmount()
  assert.equal((await state.refetch()).ok, false)
  id.value = 2
  await nextTick()
  calls[0].done(null, "late")
  await flush()
  assert.equal(calls.length, 1)
  assert.equal(state.data.value, undefined)
  assert.equal(state.isPending.value, false)
})

test("mutation follows the latest call and reset drops it", async () => {
  const { calls, source } = fake()
  const scope = effectScope()
  const state = scope.run(() => useTelegramMutation(Echo, { transport: source }))
  const first = state.mutate({ id: 1 })
  const second = state.mutate({ id: 2 })
  calls[1].done(null, "second")
  calls[0].done(null, "first")
  assert.deepEqual(await first, { ok: true, data: "first" })
  assert.deepEqual(await second, { ok: true, data: "second" })
  assert.equal(state.data.value, "second")

  const third = state.mutate({ id: 3 })
  state.reset()
  calls[2].done(null, "third")
  await third
  assert.equal(state.data.value, undefined)
  assert.equal(state.isPending.value, false)
  scope.stop()
})

test("failures are returned as results", async () => {
  const { calls, source } = fake()
  const run = async (transport, input, respond) => {
    const state = useTelegramMutation(Echo, { transport })
    const pending = state.mutate(input)
    respond?.()
    const result = await pending
    assert.equal(result.ok, false)
    assert.equal(state.error.value, result.error)
    assert.equal(state.isPending.value, false)
    return result.error._tag
  }
  const boom = () => {
    throw new Error("boom")
  }
  assert.equal(await run(undefined, { id: 1 }), "TransportError")
  assert.equal(await run(() => undefined, { id: 1 }), "TransportError")
  assert.equal(await run(boom, { id: 1 }), "TransportError")
  assert.equal(await run(() => ({ call: boom }), { id: 1 }), "TransportError")
  assert.equal(await run(source, { id: "bad" }), "SchemaError")
  assert.equal(calls.length, 0)
  assert.equal(await run(source, { id: 1 }, () => calls[0].done(null, 5)), "SchemaError")
})

test("a throwing query input becomes an error result", async () => {
  const { calls, source } = fake()
  const { state, unmount } = mount(
    () =>
      useTelegramQuery(Echo, () => {
        throw new Error("not ready")
      }),
    source,
  )
  await flush()
  assert.equal(state.error.value._tag, "TransportError")
  assert.equal(calls.length, 0)
  unmount()
})

test("SSR neither reads the transport nor calls the server", async () => {
  let reads = 0
  const source = () => {
    reads++
    return undefined
  }
  const Child = defineComponent({
    setup() {
      const query = useTelegramQuery(Echo, { id: 1 })
      useTelegramMutation(Echo)
      return () => h("p", String(query.isPending.value))
    },
  })
  const app = createSSRApp({
    setup() {
      provideTelegramTransport(source)
      return () => h(Child)
    },
  })
  assert.equal(await renderToString(app), "<p>false</p>")
  assert.equal(reads, 0)
})
