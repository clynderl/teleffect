import test from "node:test"
import assert from "node:assert/strict"
import {
  plan,
  apply,
  recover,
  decodeSnapshot,
  decodeOwnership,
  telegram,
  DeployRejected,
} from "../packages/deploy/dist/index.js"

function manager() {
  const remote = { revision: 0, canonical_modules: {}, schedules: {}, static: null }
  const calls = []
  return {
    appId: "app1",
    remote,
    calls,
    read: async () => structuredClone(remote),
    deploy: async (batch) => {
      calls.push(batch)
      if (remote.revision !== batch.expected_revision) throw Error("conflict")
      if (batch.manifest)
        remote.canonical_modules = Object.fromEntries(
          batch.manifest.map((k) => [k, batch.changed_sources[k] ?? remote.canonical_modules[k]]),
        )
      if (batch.schedules) remote.schedules = batch.schedules
      return { revision: ++remote.revision }
    },
  }
}
const artifact = {
  hash: "example",
  sources: {
    "schema.js": "export {}",
    "tasks/start.js": "export default ()=>1",
    "handlers/message.js": "export default ()=>2",
  },
  entries: ["tasks/start", "handlers/message"],
  config: { schedules: { daily: { task: "start", cron: "0 0 * * *" } } },
}
async function initial(m) {
  const p = await plan(m, "dev", artifact)
  return apply(m, "dev", artifact, undefined, p.review)
}
test("empty wire array is recognized, missing revision and unresolved bodies fail closed", () => {
  assert.deepEqual(
    decodeSnapshot({ revision: 0, canonical_modules: [], schedules: {} }).canonical_modules,
    {},
  )
  for (const canonical_modules of [[1], null, undefined, { schema: null }])
    assert.throws(() => decodeSnapshot({ revision: 0, canonical_modules }))
  assert.throws(() => decodeSnapshot({ canonical_modules: {} }))
})
test("revision-guarded first deploy, no-op reconcile, omitted schedules retained", async () => {
  const m = manager()
  const owned = await initial(m)
  assert.equal(owned.revision, 1)
  assert.equal(m.calls[0].expected_revision, 0)
  assert.ok(!("static" in m.calls[0]))
  assert.ok(!JSON.stringify(owned).includes("export"))
  const p = await plan(m, "dev", artifact, owned)
  assert.deepEqual(p.changed, [])
  await apply(m, "dev", artifact, owned, p.review)
  assert.equal(m.calls.length, 1)
  const next = structuredClone(artifact)
  next.config = {}
  next.sources["handlers/message.js"] = "export default ()=>3"
  const review = await plan(m, "dev", next, owned)
  await apply(m, "dev", next, owned, review.review)
  assert.deepEqual(Object.keys(m.calls[1].changed_sources), ["handlers/message"])
  assert.ok(!("schedules" in m.calls[1]))
  assert.deepEqual(m.remote.schedules, artifact.config.schedules)
})
test("ownership, stage, drift and review guards", async () => {
  const m = manager()
  const owned = await initial(m)
  await assert.rejects(plan(m, "dev", artifact), /unmanaged/)
  await assert.rejects(plan(m, "prod", artifact, owned), /stage/)
  const p = await plan(m, "dev", artifact, owned)
  const modified = structuredClone(artifact)
  modified.sources["tasks/start.js"] += " "
  await assert.rejects(apply(m, "dev", modified, owned, p.review), /Plan changed/)
  m.remote.canonical_modules.schema = "unreviewed"
  await assert.rejects(apply(m, "dev", artifact, owned, p.review), /drift/)
  assert.equal(m.calls.length, 1)
})
test("removing a module and schedule requires a separate flag", async () => {
  const m = manager(),
    owned = await initial(m)
  const next = structuredClone(artifact)
  next.entries.shift()
  delete next.sources["tasks/start.js"]
  await assert.rejects(plan(m, "dev", { ...next, config: {} }, owned), /missing task/)
  next.config.schedules = {}
  const p = await plan(m, "dev", next, owned)
  assert.deepEqual(p.removed, ["tasks/start"])
  assert.deepEqual(p.scheduleRemovals, ["daily"])
  await assert.rejects(apply(m, "dev", next, owned, p.review), /allow-removals/)
  await apply(m, "dev", next, owned, p.review, true)
  assert.deepEqual(m.remote.schedules, {})
})
test("a concurrent edit after preflight is never retried or force pushed", async () => {
  const m = manager()
  const deploy = m.deploy
  m.deploy = async (batch) => {
    m.remote.revision++
    return deploy(batch)
  }
  await assert.rejects(initial(m), /conflict/)
  assert.equal(m.calls.length, 1)
  assert.equal(m.calls[0].expected_revision, 0)
})
test("post-deploy divergence never produces ownership state", async () => {
  const m = manager(),
    deploy = m.deploy
  m.deploy = async (batch) => {
    const result = await deploy(batch)
    m.remote.canonical_modules.schema = "changed"
    return result
  }
  await assert.rejects(initial(m), /verification/)
})

test("static bundles are reviewed, uploaded once per hash and removed only explicitly", async (t) => {
  const { mkdtemp, mkdir, writeFile, readFile, rm, symlink } = await import("node:fs/promises")
  const { join } = await import("node:path")
  const { tmpdir } = await import("node:os")
  const { compile, emit } = await import("../packages/compiler/dist/index.js")
  const root = await mkdtemp(join(tmpdir(), "teleffect-site-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, "src/tasks"), { recursive: true })
  await mkdir(join(root, "dist"))
  const put = (name, data) => writeFile(join(root, name), data)
  await put("src/schema.ts", "export {}")
  await put("src/tasks/start.ts", "export default ()=>1")
  await put("teleffect.json", JSON.stringify({ static: { source: "dist", spa: true } }))
  await put("dist/index.html", "hello")
  await put("dist/other.html", "hello")
  await put("dist/.env", "private")
  await put("dist/raw.bin", Buffer.from([0, 255]))
  const a = await compile(root)
  const out = await emit(root, a)
  await emit(root, a)
  assert.deepEqual(await readFile(join(out, "web/raw.bin")), Buffer.from([0, 255]))
  const m = manager()
  let staged
  const uploads = []
  m.prepare = async (manifest, config) => {
    staged = { hash: "test-bundle", manifest, config }
    return { hash: staged.hash, missing: Object.values(manifest).map((e) => e.hash) }
  }
  m.upload = async (id) => uploads.push(id)
  const deploy = m.deploy
  m.deploy = async (batch) => {
    const result = await deploy(batch)
    if (batch.static) m.remote.static = batch.static.hash ? staged : null
    return result
  }
  const p = await plan(m, "dev", a)
  assert.deepEqual(p.site.changes, ["index.html", "other.html", "raw.bin"])
  const owned = await apply(m, "dev", a, undefined, p.review)
  assert.equal(uploads.length, 2)
  assert.deepEqual(m.calls[0].static, { hash: "test-bundle" })
  const same = await plan(m, "dev", a, owned)
  await apply(m, "dev", a, owned, same.review)
  assert.equal(m.calls.length, 1)
  await put("dist/index.html", "updated")
  assert.notEqual((await compile(root)).hash, a.hash)
  await symlink(join(root, "src"), join(root, "dist/link"))
  await assert.rejects(compile(root), /Unsafe static/)
  await put("teleffect.json", JSON.stringify({ static: false }))
  const b = await compile(root)
  const remove = await plan(m, "dev", b, owned)
  await assert.rejects(apply(m, "dev", b, owned, remove.review), /allow-removals/)
  await apply(m, "dev", b, owned, remove.review, true)
  assert.equal(m.remote.static, null)
})

test("empty wire maps in schedules are normalized and malformed schedules fail closed", () => {
  const read = (schedules) => decodeSnapshot({ revision: 0, canonical_modules: {}, schedules })
  assert.deepEqual(read([]).schedules, {})
  assert.deepEqual(read({ a: { task: "x", cron: "* * * * *", input: [] } }).schedules.a.input, {})
  for (const bad of [[1], { a: null }, { a: { task: "x" } }])
    assert.throws(() => read(bad), /Incomplete remote snapshot/)
  assert.throws(() => decodeSnapshot(null), /Incomplete/)
})
test("malformed ownership is an error, never an unowned bot", async () => {
  const m = manager()
  const owned = await initial(m)
  assert.equal(decodeOwnership(owned), owned)
  for (const bad of [null, {}, [], { ...owned, revision: "1" }, { ...owned, remoteHash: "" }]) {
    assert.throws(() => decodeOwnership(bad), /Invalid ownership/)
    await assert.rejects(plan(m, "dev", artifact, bad), /Invalid ownership/)
  }
  await assert.rejects(plan(m, "dev", artifact, { ...owned, appId: "app2" }), /another app/)
})
test("a lost deploy response is accepted only when the reviewed result is live", async () => {
  const m = manager(),
    deploy = m.deploy
  m.deploy = async (batch) => {
    await deploy(batch)
    throw Error("socket closed")
  }
  assert.equal((await initial(m)).revision, 1)
  assert.equal(m.calls.length, 1)
  const other = manager()
  other.deploy = async () => {
    other.remote.revision++
    other.remote.canonical_modules = { schema: "foreign" }
    throw Error("socket closed")
  }
  await assert.rejects(initial(other), /socket closed/)
})
test("transient and stale reads after a deploy are retried without redeploying", async () => {
  const m = manager(),
    read = m.read,
    stale = await read()
  const queue = [read, () => Promise.reject(Error("offline")), async () => stale, read]
  m.read = () => queue.shift()()
  const p = await plan({ ...m, read }, "dev", artifact)
  assert.equal((await apply(m, "dev", artifact, undefined, p.review)).revision, 1)
  assert.equal(m.calls.length, 1)
  assert.equal(queue.length, 0)
})
test("pending records recover applied, untouched and diverged deployments", async () => {
  const m = manager()
  const p = await plan(m, "dev", artifact)
  let pending
  const live = await apply(m, "dev", artifact, undefined, p.review, false, async (x) => {
    assert.equal(m.calls.length, 0)
    pending = structuredClone(x)
  })
  assert.ok(!JSON.stringify(pending).includes("export"))
  assert.deepEqual(await recover(m, "dev", pending), live)
  assert.equal(await recover(manager(), "dev", pending), undefined)
  await assert.rejects(recover(m, "prod", pending), /another stage/)
  await assert.rejects(recover({ ...m, appId: "app2" }, "dev", pending), /another app/)
  await assert.rejects(recover(m, "dev", { ...pending, before: "x" }), /Invalid pending/)
  m.remote.canonical_modules.schema = "changed"
  await assert.rejects(recover(m, "dev", pending), /Inspect it manually/)
})
test("a failed pending write stops the deploy", async () => {
  const m = manager()
  const p = await plan(m, "dev", artifact)
  const fail = () => Promise.reject(Error("disk full"))
  await assert.rejects(apply(m, "dev", artifact, undefined, p.review, false, fail), /disk full/)
  assert.equal(m.calls.length, 0)
})
test("transport errors classify rejections and never reveal tokens or descriptions", async (t) => {
  for (const token of ["app1:secret\u2603", "app1:a b", "app1:a:b", "1:a"])
    assert.throws(() => telegram(token), { message: "Invalid CLI token format" })
  const m = telegram("app1:very-secret")
  let status = 409
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { ok: false, description: "source very-secret", error_type: "REVISION_MISMATCH" },
      { status },
    ),
  )
  const batch = { expected_revision: 0 }
  await assert.rejects(m.deploy(batch), (e) => {
    assert.ok(e instanceof DeployRejected)
    assert.match(e.message, /HTTP 409, REVISION_MISMATCH/)
    assert.doesNotMatch(e.message, /secret/)
    return true
  })
  // Only a refused deploy request proves that nothing was applied.
  await assert.rejects(m.read(), (e) => !(e instanceof DeployRejected))
  for (status of [408, 500, 200])
    await assert.rejects(m.deploy(batch), (e) => !(e instanceof DeployRejected))
})
