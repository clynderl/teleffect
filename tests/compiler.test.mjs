import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import test from "node:test"
import { compile, emit } from "../packages/compiler/dist/index.js"
import { sandbox } from "../packages/testing/dist/index.js"

async function project(t, subpath = "app") {
  const tmp = await mkdtemp(join(tmpdir(), "teleffect-compiler-"))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const root = join(tmp, subpath)
  const put = async (file, content) => {
    const path = join(root, file)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
  }
  await put("src/schema.ts", "export const descriptor={}")
  await put("src/tasks/job.ts", "export default ()=>42")
  return { root, put }
}

test("aliased schema imports in shared chunks resolve to one named descriptor and preserve data", async (t) => {
  const { root, put } = await project(t)
  await put(
    "tsconfig.json",
    JSON.stringify({ compilerOptions: { paths: { "@tables": ["./src/schema.ts"] } } }),
  )
  await put(
    "src/shared.ts",
    'import {descriptor} from "@tables"; export const read=()=>[descriptor,"teleffect:schema","../src/schema.ts"]',
  )
  for (const name of ["first", "second"])
    await put(
      "src/tasks/" + name + ".ts",
      'import {read} from "../shared.js"; export default ()=>read()',
    )
  const artifact = await compile(root)
  const vm = sandbox(artifact.sources)
  const schema = await vm.load("schema.js")
  for (const task of ["first", "second"]) {
    const [descriptor, a, b] = await vm.invoke("tasks/" + task, {})
    assert.equal(descriptor, schema.descriptor)
    assert.equal(a, "teleffect:schema")
    assert.equal(b, "../src/schema.ts")
  }
  assert.ok(Object.keys(artifact.sources).some((f) => f.startsWith("lib/chunks/")))
  await put(
    "src/tasks/job.ts",
    'import { missing } from "../schema.js"; export default ()=>missing',
  )
  await assert.rejects(compile(root), /schema.js does not export missing/)
  await put("src/schema.js", "export const missing=1")
  await assert.rejects(compile(root), /canonical schema.ts/)
})

test("static checks distinguish local bindings, Effect aliases and duplicate package roots", async (t) => {
  const { root, put } = await project(t, "node_modules/example")
  const file = "src/tasks/job.ts"
  await put(file, "export default (globalThis,Effect)=>globalThis.fetch(Effect.sleep())")
  await compile(root)
  await put(file, "export default ()=>globalThis['fetch']()")
  await assert.rejects(compile(root), /unsupported global fetch/)
  await put("node_modules/effect/dist/Effect.js", "export const sleep=()=>1, succeed=()=>2")
  await put(
    "node_modules/effect/package.json",
    JSON.stringify({ name: "effect", exports: { "./Effect": "./dist/Effect.js" } }),
  )
  for (const source of [
    'import * as Fx from "effect/Effect"; export default ()=>Fx.sleep()',
    'import {sleep as wait} from "effect/Effect"; export default ()=>wait()',
  ]) {
    await put(file, source)
    await assert.rejects(compile(root), /unsupported Effect.sleep/)
  }
  await put(
    "node_modules/extra/index.js",
    'export { schema } from "./node_modules/effect/dist/Schema.js"',
  )
  await put("node_modules/extra/node_modules/effect/dist/Schema.js", "export const schema={}")
  await put(
    file,
    'import {succeed} from "effect/Effect"; import {schema} from "extra/index.js"; export default ()=>succeed(schema)',
  )
  await assert.rejects(compile(root), /Duplicate Effect runtimes/)
})

test("schedule key order is stable, unsupported cron extensions and invalid data are rejected", async (t) => {
  const { root, put } = await project(t)
  const schedule = (data) => put("teleffect.json", JSON.stringify({ schedules: { daily: data } }))
  await schedule({ task: "job", cron: "0 1 * * MON-FRI", input: { b: true, a: 1 } })
  const a = await compile(root)
  await schedule({ input: { a: 1, b: true }, cron: "0 1 * * MON-FRI", task: "job" })
  const b = await compile(root)
  assert.equal(a.hash, b.hash)
  assert.equal(await emit(root, a), await emit(root, b))
  for (const cron of ["0 1 L * *", "H 1 * * *", "0 1 * * MON#2", "0 1 ? * *"]) {
    await schedule({ task: "job", cron })
    await assert.rejects(compile(root), /Invalid schedule/)
  }
  await schedule({ task: "job", cron: "0 1 * * *", enable: false })
  await assert.rejects(compile(root), /Invalid schedule/)
  await put(
    "teleffect.json",
    '{"schedules":{"daily":{"task":"job","cron":"0 1 * * *","input":{"amount":1e999}}}}',
  )
  await assert.rejects(compile(root), /Non-finite/)
})

test("emit verifies checksums and refuses preexisting empty directories and symlinks", async (t) => {
  const { root } = await project(t)
  const a = await compile(root)
  const base = join(root, ".teleffect")
  const out = join(base, a.hash)
  await assert.rejects(emit(root, { ...a, hash: "../other" }), /Invalid artifact hash/)
  await assert.rejects(
    emit(root, { ...a, sources: { ...a.sources, "schema.js": "edited" } }),
    /Invalid artifact module/,
  )
  await mkdir(out, { recursive: true })
  await assert.rejects(emit(root, a), /Incomplete artifact/)
  assert.deepEqual(await readdir(out), [])
  await rm(out, { recursive: true })
  const outputs = await Promise.all(Array.from({ length: 4 }, () => emit(root, a)))
  assert.deepEqual([...new Set(outputs)], [out])
  assert.deepEqual(await readdir(base), [a.hash])
  await symlink(join(root, "src"), join(out, "manual"))
  await assert.rejects(emit(root, a), /Modified artifact/)
  await rm(base, { recursive: true })
  await symlink(join(root, "src"), base)
  await assert.rejects(emit(root, a), /without symlinks/)
})

test("static snapshots guard against mutation during emit and reject reserved files", async (t) => {
  const { root, put } = await project(t)
  await put("teleffect.json", JSON.stringify({ static: { source: "./dist" } }))
  await put("dist/index.html", "hello")
  const artifact = await compile(root)
  const pending = emit(root, artifact)
  artifact.site.files.get("index.html").fill(0)
  const out = await pending
  assert.equal(await readFile(join(out, "web/index.html"), "utf8"), "hello")
  await assert.rejects(emit(root, artifact), /Invalid static file/)
  await put("dist/api/private", "x")
  await assert.rejects(compile(root), /Unsafe static file/)
})

test("a schema without tables still emits a deployable nonempty ES module", async (t) => {
  const { root, put } = await project(t)
  await put("src/schema.ts", "export {}")
  const artifact = await compile(root)
  assert.ok(artifact.sources["schema.js"].trim())
  const vm = sandbox(artifact.sources)
  assert.deepEqual(Object.keys(await vm.load("schema.js")), [])
  await emit(root, artifact)
})

test("Rolldown emits portable named chunks without rewriting schema-like string data", async (t) => {
  const build = async (subpath) => {
    const { root, put } = await project(t, subpath)
    await put(
      "src/shared.ts",
      'import { descriptor } from "./schema.js"; export const read = () => [descriptor, "teleffect:canonical-schema"]',
    )
    for (const name of ["first", "second"])
      await put(
        "src/tasks/" + name + ".ts",
        'import { read } from "../shared.js"; export default read',
      )
    const a = await compile(root)
    assert.ok(
      Object.keys(a.sources).some((name) => /^lib\/chunks\/shared-[a-f0-9]+\.js$/.test(name)),
    )
    const vm = sandbox(a.sources)
    const [value, literal] = await vm.invoke("tasks/first", {})
    assert.equal(value, (await vm.load("schema.js")).descriptor)
    assert.equal(literal, "teleffect:canonical-schema")
    return a
  }
  const a = await build("a")
  const b = await build("another/path")
  assert.deepEqual(a.hashes, b.hashes)
  assert.equal(a.hash, b.hash)
})

test("Rolldown rejects missing packages, invalid SDK imports and ambiguous schemas", async (t) => {
  const { root, put } = await project(t)
  for (const dep of ["some-unknown-package-teleffect", "sdk/unsupported", "node:fs"]) {
    await put("src/tasks/job.ts", 'import * as mod from "' + dep + '"; export default ()=>mod')
    await assert.rejects(compile(root))
  }
  await put("src/tasks/job.ts", "export default ()=>42")
  await put("src/schema.ts", "export default {}")
  await assert.rejects(compile(root), /named exports/)
})

test("entry directories and the canonical schema cannot be redirected through symlinks", async (t) => {
  const { root, put } = await project(t)
  await put("outside/job.ts", "export default ()=>1")
  await symlink(join(root, "outside"), join(root, "src/handlers"))
  await assert.rejects(compile(root), /handlers directory without symlinks/)
  await rm(join(root, "src/handlers"))
  await rm(join(root, "src/schema.ts"))
  await symlink(join(root, "outside/job.ts"), join(root, "src/schema.ts"))
  await assert.rejects(compile(root), /canonical schema.ts/)
})
