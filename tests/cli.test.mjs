import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parse, target } from "../packages/cli/dist/args.js"
import { deployment, recovery } from "../packages/cli/dist/deployment.js"
import { DeployRejected } from "../packages/deploy/dist/index.js"

const bin = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url))
const { version } = JSON.parse(
  await readFile(new URL("../packages/cli/package.json", import.meta.url), "utf8"),
)
const secret = "not-a-real-token"
const token = "app1:" + secret
const review = "a".repeat(64)

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), "teleffect-cli-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
async function project(t) {
  const root = join(await folder(t), "app")
  await mkdir(join(root, "src/tasks"), { recursive: true })
  await writeFile(join(root, "src/schema.ts"), "export {}")
  await writeFile(join(root, "src/tasks/start.ts"), "export default () => 1")
  return root
}
// A preload that keeps the bot in a file replaces fetch, so no command can reach the network.
async function cli(t) {
  const dir = await folder(t)
  const state = join(dir, "bot.json")
  await writeFile(state, JSON.stringify({ revision: 0, canonical_modules: [], schedules: [] }))
  const preload = join(dir, "preload.mjs")
  await writeFile(
    preload,
    `import { readFileSync, writeFileSync } from "node:fs"
const path = ${JSON.stringify(state)}
globalThis.fetch = async (url, init) => {
  const bot = JSON.parse(readFileSync(path, "utf8"))
  if (url.endsWith("/get")) return Response.json({ ok: true, result: bot })
  if (!url.endsWith("/deploy")) throw Error("Unexpected request")
  const batch = JSON.parse(init.body)
  bot.canonical_modules = batch.changed_sources
  bot.revision++
  writeFileSync(path, JSON.stringify(bot))
  return Response.json({ ok: true, result: { revision: bot.revision } })
}`,
  )
  return (args, { cwd = dir, env = {} } = {}) =>
    spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, bin, ...args], {
      cwd,
      encoding: "utf8",
      env: { PATH: process.env.PATH, ...env },
    })
}
function manager() {
  const remote = { revision: 0, canonical_modules: {}, schedules: {}, static: null }
  return {
    appId: "app1",
    remote,
    read: async () => structuredClone(remote),
    deploy: async (batch) => {
      remote.canonical_modules = { ...batch.changed_sources }
      return { revision: ++remote.revision }
    },
  }
}
const artifact = {
  hash: "example",
  config: {},
  entries: ["tasks/start"],
  sources: { "schema.js": "export {}", "tasks/start.js": "export default ()=>1" },
}
const state = (root) => join(root, ".teleffect/ownership")

test("arguments accept explicit roots and default to the current directory", () => {
  const base = { root: ".", production: false }
  assert.deepEqual(parse(["check"]), { command: "check", ...base })
  assert.deepEqual(parse(["build", "app"]), { command: "build", ...base, root: "app" })
  assert.deepEqual(parse(["plan", "dev"]), { command: "plan", ...base, stage: "dev" })
  assert.deepEqual(parse(["plan", "app", "dev", "--production"]), {
    command: "plan",
    root: "app",
    production: true,
    stage: "dev",
  })
  const deploy = { command: "deploy", ...base, stage: "dev", review, allowRemovals: false }
  assert.deepEqual(parse(["deploy", "dev", review]), deploy)
  assert.deepEqual(parse(["deploy", "app", "dev", review, "--allow-removals"]), {
    ...deploy,
    root: "app",
    allowRemovals: true,
  })
  const run = { command: "run", ...base, module: "tasks/start", input: "{}", context: "{}" }
  assert.deepEqual(parse(["run", "tasks/start"]), run)
  assert.deepEqual(parse(["run", "app", "tasks/start", '{"a":1}']), {
    ...run,
    root: "app",
    input: '{"a":1}',
  })
  assert.equal(parse(["run", "tasks/app", "tasks/start"]).root, "tasks/app")
})
test("invalid arguments are rejected", () => {
  for (const args of [
    [],
    ["publish"],
    ["toString"],
    ["check", "a", "b"],
    ["check", "--production"],
    ["check", "--force"],
    ["plan"],
    ["plan", "a/b"],
    ["plan", "app", "dev", "extra"],
    ["plan", "dev", "--allow-removals"],
    ["deploy", "app", "dev"],
    ["deploy", "app", "dev", "short"],
    ["run"],
    ["run", "app"],
    ["run", "app", "tasks/start", "{}", "{}", "extra"],
  ])
    assert.throws(() => parse(args), undefined, args.join(" "))
})
test("test and production apps each need a matching opt-in", () => {
  const check = (command, production, env) => () =>
    target(command, production, { TGCLOUD_TOKEN: token, ...env })
  const test = { TELEFFECT_TEST_APP: "app1" }
  const live = { TELEFFECT_PRODUCTION_APP: "app1" }
  assert.doesNotThrow(check("run", false, test))
  assert.doesNotThrow(check("deploy", true, live))
  assert.throws(check("plan", false, {}), /TELEFFECT_TEST_APP/)
  assert.throws(check("plan", false, live), /Use --production/)
  assert.throws(check("deploy", true, test), /TELEFFECT_PRODUCTION_APP/)
  assert.throws(check("deploy", true, { ...test, ...live }), /different apps/)
  assert.throws(check("run", true, live), /side effects/)
  assert.throws(check("plan", false, { ...test, TGCLOUD_TOKEN: "bad" }), /Set TGCLOUD_TOKEN/)
})
test("an interrupted deploy blocks further work until it is recovered", async (t) => {
  const root = await folder(t)
  const m = manager()
  const { review } = await deployment(root, artifact, m, "dev")
  assert.deepEqual(await recovery(root, m, "dev"), { status: "nothing-pending" })
  const { read, deploy } = m
  let offline = false
  m.deploy = async (batch) => {
    await deploy(batch)
    offline = true
    throw Error("socket closed")
  }
  m.read = () => (offline ? Promise.reject(Error("offline")) : read())
  await assert.rejects(deployment(root, artifact, m, "dev", review), /teleffect recover/)
  offline = false
  assert.deepEqual(await readdir(state(root)), ["app1.pending.json"])
  await assert.rejects(deployment(root, artifact, m, "dev"), /unfinished/)
  await assert.rejects(recovery(root, m, "prod"), /another stage/)
  const result = await recovery(root, m, "dev")
  assert.equal(result.status, "applied")
  assert.deepEqual(await readdir(state(root)), ["app1.json"])
  assert.equal((await stat(join(state(root), "app1.json"))).mode & 0o777, 0o600)
  assert.deepEqual((await deployment(root, artifact, m, "dev")).changed, [])
  await writeFile(join(state(root), "app1.json"), "null")
  await assert.rejects(deployment(root, artifact, m, "dev"), /Invalid ownership/)
})
test("rejected deploys leave no pending record and unapplied ones are cleared", async (t) => {
  const root = await folder(t)
  const m = manager()
  const { review } = await deployment(root, artifact, m, "dev")
  m.deploy = () => Promise.reject(new DeployRejected("conflict"))
  await assert.rejects(deployment(root, artifact, m, "dev", review), { message: "conflict" })
  assert.deepEqual(await readdir(state(root)), [])
  m.deploy = () => Promise.reject(Error("timeout"))
  await assert.rejects(deployment(root, artifact, m, "dev", review), /teleffect recover/)
  assert.deepEqual(await recovery(root, m, "dev"), { status: "not-applied", revision: 0 })
  assert.deepEqual(await readdir(state(root)), [])
})
test("the executable shows help and version and reports usable errors", async (t) => {
  const run = await cli(t)
  for (const args of [["--help"], ["help"], ["-h"]]) {
    const { status, stdout } = run(args)
    assert.equal(status, 0)
    assert.match(stdout, /migrate-preview[\s\S]*TELEFFECT_PRODUCTION_APP/)
  }
  assert.match(run(["deploy", "--help"]).stdout, /^Usage: teleffect deploy \[root\] <stage>/)
  assert.equal(run(["--version"]).stdout.trim(), version)
  const missing = run(["check"])
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /No Teleffect project/)
  assert.equal(run([]).status, 1)
})
test("the executable builds, plans and deploys from the project directory", async (t) => {
  const run = await cli(t)
  const cwd = await project(t)
  const env = { TGCLOUD_TOKEN: token, TELEFFECT_TEST_APP: "app1" }
  assert.equal(run(["check"], { cwd }).status, 0)
  assert.equal(run(["check", cwd]).status, 0)
  assert.match(run(["build"], { cwd }).stdout, /\.teleffect/)
  assert.match(run(["plan", "dev"], { cwd }).stderr, /TGCLOUD_TOKEN/)
  const planned = run(["plan", "dev"], { cwd, env })
  assert.equal(planned.status, 0, planned.stderr)
  const { review } = JSON.parse(planned.stdout)
  const deployed = run(["deploy", cwd, "dev", review], { env })
  assert.equal(deployed.status, 0, deployed.stderr)
  assert.equal(JSON.parse(deployed.stdout).revision, 1)
  assert.match(run(["run", "tasks/nope"], { cwd, env }).stderr, /Found tasks\/start/)
  assert.equal(JSON.parse(run(["recover", "dev"], { cwd, env }).stdout).status, "nothing-pending")
})
test("the CLI token never reaches artifacts or output", async (t) => {
  const run = await cli(t)
  const cwd = await project(t)
  const env = { TGCLOUD_TOKEN: token, TELEFFECT_TEST_APP: "app1" }
  await writeFile(join(cwd, "src/tasks/start.ts"), `export default () => "${secret}"`)
  const result = run(["plan", "dev"], { cwd, env })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /CLI token found in tasks\/start\.js/)
  await assert.rejects(stat(join(cwd, ".teleffect")), { code: "ENOENT" })
  const echoed = run([token], { env })
  assert.doesNotMatch(echoed.stderr + echoed.stdout, new RegExp(secret))
})
