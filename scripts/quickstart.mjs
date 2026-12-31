// Run the public tutorial against an isolated pnpm install of the packed archive.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

async function article(name) {
  const md = await readFile("website/content/" + name + ".md", "utf8")
  return [...md.matchAll(/\x60{3}(\w+)\n([\s\S]*?)\x60{3}/g)].map(([, language, code]) => ({
    language,
    code,
  }))
}
const installation = await article("installation")
const first = await article("first-bot")
const testing = await article("testing")
const { version } = JSON.parse(await readFile("package.json", "utf8"))
const archive = "teleffect-" + version + ".tgz"
const dir = await mkdtemp(join(tmpdir(), "teleffect-tutorial-"))
const put = (name, body) => writeFile(join(dir, name), body)
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: dir, stdio: "inherit" })
try {
  await copyFile("dist/" + archive, join(dir, archive))
  await put("package.json", JSON.stringify({ name: "my-bot", private: true, type: "module" }))
  const commands = installation[0].code.split("\n").filter((line) => line.startsWith("pnpm "))
  assert.equal(commands.length, 3)
  const spec = commands[0].split(" ").find((part) => part.startsWith("teleffect@"))
  assert.ok(spec)
  if (!process.env.LIVE_NPM)
    commands[0] = commands[0].replace(spec, "./" + archive).replace(" --allow-build=esbuild", "")
  for (const line of commands) run("pnpm", ...line.split(" ").slice(1))
  await mkdir(join(dir, "src/handlers"), { recursive: true })
  await put("tsconfig.json", installation.find((block) => block.language === "json").code)
  await put("src/schema.ts", first[0].code)
  await put("src/handlers/message.ts", first[1].code)
  await put("check.mjs", testing[0].code)
  for (const line of first[2].code.trim().split("\n")) {
    assert.ok(line.startsWith("pnpm exec "))
    run("pnpm", ...line.split(" ").slice(1))
  }
  run(process.execPath, "--experimental-vm-modules", "check.mjs")
  console.log("Tutorial passed with the installed pnpm package")
} finally {
  await rm(dir, { recursive: true, force: true })
}
