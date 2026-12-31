import { checkReadme } from "./readme.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const { version } = JSON.parse(await readFile("package.json", "utf8"))
const dir = await mkdtemp(join(tmpdir(), "teleffect-consumer-"))
const put = (name, body) => writeFile(join(dir, name), body)
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: dir, stdio: "inherit" })
try {
  await put("package.json", JSON.stringify({ name: "consumer", private: true, type: "module" }))
  run(
    "npm",
    "install",
    "--no-fund",
    "--no-audit",
    "--ignore-scripts",
    "--prefer-online",
    resolve("dist/teleffect-" + version + ".tgz"),
    "effect@4.2.3",
    "typescript@7.1.2",
  )
  for (const kind of ["handlers", "endpoints", "tasks"]) {
    await mkdir(join(dir, "src", kind), { recursive: true })
  }
  for (const rel of [
    "contracts.ts",
    "handlers/message.ts",
    "endpoints/getProfile.ts",
    "tasks/sendReminder.ts",
    "tasks/health.ts",
    "schema.ts",
  ]) {
    const body = await readFile("examples/playground/src/" + rel, "utf8")
    await put(
      "src/" + rel,
      body
        .replaceAll("@teleffect/runtime", "teleffect")
        .replaceAll("@teleffect/rpc", "teleffect/rpc"),
    )
  }
  await put(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        target: "ES2025",
        lib: ["ES2025"],
        module: "NodeNext",
        types: ["teleffect/sdk-types"],
        strict: true,
        noEmit: true,
        skipLibCheck: true,
      },
      include: ["src"],
    }),
  )
  await put(
    "src/check.ts",
    `import {bot,enqueue} from "teleffect"
 import {Reminder} from "./contracts.js"
 // @ts-expect-error Malformed Bot API argument
 bot("sendMessage", {chat_id: 1, text: 2})
 // @ts-expect-error Reject incompatible task versions
 enqueue(Reminder, {version: 2, chatId: 1, text:"a"})`,
  )
  run(join(dir, "node_modules/.bin/tsc"), "-p", ".")
  const bin = join(dir, "node_modules/.bin/teleffect")
  run(bin, "--version")
  run(bin, "--help")
  run(bin, "check")
  run(bin, "build", ".")
  const [hash] = await readdir(join(dir, ".teleffect"))
  assert.match(hash, /^[0-9a-f]{64}$/)
  await put(
    "verify.mjs",
    `import {compile} from "teleffect/compiler"
 import {sandbox} from "teleffect/testing"
 import {client} from "teleffect/rpc"
 import {plan} from "teleffect/deploy"
 import assert from "node:assert/strict"
 const artifact=await compile(".")
 const vm=sandbox(artifact.sources,{sdk:{api:{},tasks:{},EndpointError:Error}})
 const res=await vm.invoke("tasks/health",{version:1})
 assert.equal(res.answer,42)
 assert.equal(typeof client,"function")
 assert.equal(typeof plan,"function")`,
  )
  run(process.execPath, "--experimental-vm-modules", join(dir, "verify.mjs"))
  const meta = JSON.parse(await readFile(join(dir, "node_modules/teleffect/package.json"), "utf8"))
  assert.equal(meta.dependencies.rolldown, "1.6.0")
  assert.equal(meta.dependencies.esbuild, undefined)
  assert.equal(meta.dependencies["@grammyjs/tgcloud"], undefined)
  assert.match(
    await readFile(join(dir, "node_modules/teleffect/THIRD-PARTY-NOTICES.txt"), "utf8"),
    /@grammyjs\/tgcloud@0.4.0.*MIT/,
  )
  const lock = JSON.parse(await readFile(join(dir, "package-lock.json"), "utf8"))
  assert.ok(!Object.keys(lock.packages).some((p) => p.endsWith("node_modules/esbuild")))
  assert.match(
    await readFile(join(dir, "node_modules/teleffect/react/index.js"), "utf8"),
    /^["']use client["']/,
  )
  assert.match(
    await readFile(join(dir, "node_modules/teleffect/vue/index.js"), "utf8"),
    /@teleffect\/vue\/transport/,
  )
  assert.equal(meta.license, "MIT")
  assert.equal(
    await readFile(join(dir, "node_modules/teleffect/LICENSE"), "utf8"),
    await readFile("LICENSE", "utf8"),
  )
  assert.equal(meta.version, version)
  assert.equal(meta.name, "teleffect")
  for (const [id, entry] of Object.entries(meta.exports)) {
    if (
      typeof entry !== "string" &&
      entry.import &&
      !["./native", "./alchemy", "./vue", "./react"].includes(id)
    )
      await import(pathToFileURL(join(dir, "node_modules/teleffect", entry.import)).href)
  }
  console.log("Packed consumer verified")
  await checkReadme(dir)
} finally {
  await rm(dir, { recursive: true, force: true })
}
