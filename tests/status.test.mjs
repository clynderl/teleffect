import assert from "node:assert/strict"
import test from "node:test"
import { telegram } from "../packages/deploy/dist/index.js"
import { parse, target } from "../packages/cli/dist/args.js"

test("status is read-only, works without a project and protects diagnostic details", async (t) => {
  const webhook = {
    in_sync: false,
    url: "private",
    pending_update_count: 3,
    allowed_updates: ["message"],
    expected: { url: "private", allowed_updates: ["message", "callback_query"] },
    last_error_date: 42,
    last_error_message: "private",
  }
  const tasks = {
    in_sync: true,
    queue: { pending: 1, running: 2 },
    schedules: {
      daily: { task: "check", cron: "0 6 * * *", next_run: 123, input: { sensitive: "private" } },
    },
  }
  const fetch = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.method, "GET")
    assert.equal(init.redirect, "error")
    assert.equal(init.body, undefined)
    const op = new URL(url).pathname.split("/").pop()
    assert.ok(["webhook", "tasks"].includes(op))
    return Response.json({ ok: true, result: op === "webhook" ? webhook : tasks })
  })
  const manager = telegram("app123:example")
  const status = await manager.status()
  assert.equal(fetch.mock.callCount(), 2)
  assert.equal(status.webhook.inSync, false)
  assert.deepEqual(status.webhook.expected, ["callback_query", "message"])
  assert.deepEqual(status.queue, { inSync: true, pending: 1, running: 2 })
  assert.equal(status.schedules[0].nextRun, 123)
  assert.doesNotMatch(JSON.stringify(status), /private/)
  tasks.queue.running = -1
  await assert.rejects(manager.status(), /counter/)
  tasks.queue.running = 0
  delete tasks.schedules
  await assert.rejects(manager.status(), /schedules/)
})
test("status requires the appropriate environment opt-in", () => {
  assert.deepEqual(parse(["status", "--production"]), { command: "status", production: true })
  assert.throws(() => parse(["status", "dev"]))
  assert.throws(() => parse(["status", "--allow-removals"]))
  const env = { TGCLOUD_TOKEN: "app123:example", TELEFFECT_PRODUCTION_APP: "app123" }
  assert.throws(() => target("status", false, env))
  assert.doesNotThrow(() => target("status", true, env))
})
