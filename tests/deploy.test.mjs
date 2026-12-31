import test from "node:test"
import assert from "node:assert/strict"
import { plan, apply, decodeSnapshot } from "../packages/deploy/dist/index.js"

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
