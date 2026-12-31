import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import * as Schema from "effect/Schema"
import { contract } from "../packages/rpc/dist/index.js"
import {
  TelegramProvider,
  useTelegramQuery,
  useTelegramMutation,
} from "../packages/react/dist/index.js"

const require = createRequire(new URL("../packages/react/package.json", import.meta.url))
const { createElement: h, StrictMode, act } = require("react")
const { renderToString } = require("react-dom/server")
const { JSDOM } = require("jsdom")

const Profile = contract("profile", Schema.Struct({ id: Schema.Int }), Schema.String)
function mock() {
  const calls = []
  const transport = {
    call(name, body, done) {
      assert.equal(this, transport)
      calls.push({ name, body, done })
    },
  }
  return { calls, transport }
}

async function mount(t, useHook, props, transport) {
  const dom = new JSDOM('<div id="root"></div>')
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = require("react-dom/client")
  const root = createRoot(document.querySelector("#root"))
  let current
  function Probe(props) {
    current = useHook(props)
    return h("span", null, current?.data ?? "empty")
  }
  const render = (next, bridge = transport) =>
    act(async () => {
      root.render(h(StrictMode, null, h(TelegramProvider, { transport: bridge }, h(Probe, next))))
    })
  let mounted = true
  const unmount = async () => {
    if (!mounted) return
    mounted = false
    await act(async () => root.unmount())
  }
  t.after(async () => {
    await unmount()
    dom.window.close()
    delete globalThis.document
    delete globalThis.window
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
  })
  await render(props)
  return {
    get state() {
      return current
    },
    render,
    unmount,
  }
}

test("React entry keeps the Next client boundary and SSR does not touch the bridge", async () => {
  const js = await readFile(new URL("../packages/react/dist/index.js", import.meta.url), "utf8")
  assert.match(js, /^["']use client["']/)
  let reads = 0,
    query,
    mutation
  function View() {
    query = useTelegramQuery(Profile, { id: 1 })
    mutation = useTelegramMutation(Profile)
    return h("span", null, query.isPending ? "busy" : "empty")
  }
  assert.equal(
    renderToString(
      h(
        TelegramProvider,
        {
          transport: () => {
            reads++
          },
        },
        h(View),
      ),
    ),
    "<span>empty</span>",
  )
  assert.equal((await query.refetch()).ok, false)
  assert.equal((await mutation.mutate({ id: 1 })).ok, false)
  assert.equal(reads, 0)
})

test("query under Strict Mode does not duplicate inline inputs and hides late results", async (t) => {
  const { calls, transport } = mock()
  const view = await mount(
    t,
    ({ id, enabled }) => useTelegramQuery(Profile, { id }, { enabled }),
    { id: 1 },
    () => transport,
  )
  assert.equal(calls.length, 1)
  assert.equal(view.state.isPending, true)
  const old = view.state.refetch
  await view.render({ id: 1 })
  assert.equal(calls.length, 1)
  await view.render({ id: 2 })
  assert.deepEqual(
    calls.map((c) => c.body),
    [{ id: 1 }, { id: 2 }],
  )
  assert.equal((await old()).ok, false)
  await act(async () => {
    calls[1].done(null, "Ada")
    calls[0].done(null, "old")
  })
  assert.equal(view.state.data, "Ada")
  assert.equal(view.state.isPending, false)
  await view.render({ id: 3 })
  assert.equal(view.state.data, undefined)
  await view.render({ id: 3, enabled: false })
  await act(async () => calls[2].done(null, "late"))
  assert.equal(view.state.data, undefined)
  assert.equal(view.state.isPending, false)
  let response
  await act(async () => {
    response = view.state.refetch()
  })
  assert.equal(calls.length, 4)
  await act(async () => calls[3].done(null, "manual"))
  assert.deepEqual(await response, { ok: true, data: "manual" })
  assert.equal(view.state.data, "manual")
})

test("changing provider and unmounting isolate responses and stale callbacks", async (t) => {
  const a = mock(),
    b = mock()
  const view = await mount(t, () => useTelegramQuery(Profile, { id: 4 }), {}, a.transport)
  await view.render({}, b.transport)
  assert.equal(b.calls.length, 1)
  await act(async () => a.calls[0].done(null, "first user"))
  assert.equal(view.state.data, undefined)
  const refetch = view.state.refetch
  await view.unmount()
  b.calls[0].done(null, "after unmount")
  assert.equal((await refetch()).error._tag, "TransportError")
  assert.equal(b.calls.length, 1)
})

test("mutation sends explicit calls, latest wins, reset ignores pending work", async (t) => {
  const { calls, transport } = mock()
  const view = await mount(
    t,
    () => useTelegramMutation(Profile, { transport: () => transport }),
    {},
    () => assert.fail(),
  )
  assert.equal(calls.length, 0)
  let first, second
  await act(async () => {
    first = view.state.mutate({ id: 1 })
    second = view.state.mutate({ id: 2 })
  })
  assert.equal(view.state.isPending, true)
  await act(async () => {
    calls[1].done(null, "latest")
    calls[0].done(null, "original")
  })
  assert.deepEqual(await first, { ok: true, data: "original" })
  assert.deepEqual(await second, { ok: true, data: "latest" })
  assert.equal(view.state.data, "latest")
  await act(async () => {
    void view.state.mutate({ id: 3 })
    view.state.reset()
  })
  assert.equal(view.state.isPending, false)
  await act(async () => calls[2].done(null, "ignored"))
  assert.equal(view.state.data, undefined)
})

test("refetch preserves data on public rejection and maps malformed responses", async (t) => {
  const { calls, transport } = mock()
  const view = await mount(
    t,
    () => useTelegramQuery(Profile, { id: 1 }, { transport: () => transport }),
    {},
    undefined,
  )
  await act(async () => calls[0].done(null, "saved"))
  let retry
  await act(async () => {
    retry = view.state.refetch()
  })
  assert.equal(view.state.data, "saved")
  await act(async () =>
    calls[1].done({
      type: "ENDPOINT_ERROR",
      message: "Not allowed",
      parameters: { code: "DENIED" },
    }),
  )
  const result = await retry
  assert.equal(result.ok, false)
  assert.equal(result.error._tag, "EndpointError")
  assert.equal(view.state.error.code, "DENIED")
  assert.equal(view.state.data, "saved")
  for (const [tag, err, value] of [
    ["TransportError", { type: "UNAUTHORIZED" }, undefined],
    ["SchemaError", null, 123],
    ["InvalidResponse", null, 2n],
  ]) {
    await act(async () => {
      retry = view.state.refetch()
    })
    await act(async () => calls.at(-1).done(err, value))
    assert.equal((await retry).error._tag, tag)
    assert.equal(view.state.error._tag, tag)
  }
})

test("missing or throwing transport and bad inputs are reported without dispatch", async (t) => {
  const { transport, calls } = mock()
  const view = await mount(t, ({ id }) => useTelegramQuery(Profile, { id }), { id: 1 }, undefined)
  assert.equal(view.state.error._tag, "TransportError")
  await view.render({ id: 2 }, () => {
    throw Error("SDK missing")
  })
  assert.equal(view.state.error._tag, "TransportError")
  await view.render({ id: "invalid" }, transport)
  assert.equal(view.state.error._tag, "SchemaError")
  assert.equal(calls.length, 0)
})

test("React mutations stop waiting on timeout and ignore late responses", async (t) => {
  const { calls, transport } = mock()
  const view = await mount(t, () => useTelegramMutation(Profile, { timeoutMs: 10 }), {}, transport)
  await act(async () => {
    const result = await view.state.mutate({ id: 1 })
    assert.deepEqual(result, {
      ok: false,
      error: { _tag: "RpcTimeout", name: "profile", timeoutMs: 10 },
    })
  })
  assert.equal(view.state.error._tag, "RpcTimeout")
  assert.equal(view.state.isPending, false)
  await act(async () => calls[0].done(null, "late"))
  assert.equal(view.state.data, undefined)
  assert.equal(calls.length, 1)
})
