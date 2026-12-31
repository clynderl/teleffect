#!/usr/bin/env node
import { deployment } from "./deployment.js"
import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { mkdtemp, rm, cp } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { compile, emit } from "@teleffect/compiler"

async function main() {
  const [command, root = "examples/playground", name, input = "{}", context = "{}"] =
    process.argv.slice(2)
  if (!["check", "build", "run", "plan", "deploy", "migrate-preview"].includes(command ?? ""))
    throw Error(
      "Usage: teleffect check|build|run|plan|deploy|migrate-preview [root] [module] [input] [context]",
    )
  const artifact = await compile(root)
  if (command === "check") {
    console.log(artifact.entries, artifact.hash)
    return
  }
  const out = await emit(root, artifact)
  if (command === "build") {
    console.log(out)
    return
  }
  const token = process.env.TGCLOUD_TOKEN
  if (
    !token ||
    !/^app\d+:[^:\s]+$/.test(token) ||
    process.env.TELEFFECT_TEST_APP !== token.split(":")[0]
  )
    throw Error("Set TGCLOUD_TOKEN and matching TELEFFECT_TEST_APP for an isolated bot")
  if (command === "plan" || command === "deploy") {
    const args = process.argv.slice(4)
    if (
      !name ||
      (command === "plan"
        ? args.length !== 1
        : !/^[a-f0-9]{64}$/.test(input) ||
          args.length > 3 ||
          (args.length === 3 && context !== "--allow-removals"))
    )
      throw Error("Usage: plan <root> <stage> or deploy <root> <stage> <review> [--allow-removals]")
    console.log(
      JSON.stringify(
        await deployment(
          root,
          artifact,
          token,
          name,
          command === "deploy" ? input : undefined,
          context === "--allow-removals",
        ),
        null,
        2,
      ),
    )
    return
  }
  if (command === "run" && (!name || !artifact.entries.includes(name)))
    throw Error("Expected runnable module")
  const dir = await mkdtemp(path.join(tmpdir(), "teleffect-"))
  try {
    await cp(out, dir, { recursive: true })
    const bin = createRequire(import.meta.url).resolve("@tgcloud/cli/bin/tgcloud.js")
    const args =
      command === "run"
        ? ["run", name!, input, "--ctx", context]
        : ["migrate", "--local", "--dry-run"]
    const result = spawnSync(process.execPath, [bin, ...args], {
      cwd: dir,
      encoding: "utf8",
      timeout: 60000,
      env: { PATH: process.env.PATH, HOME: dir, TGCLOUD_TOKEN: token, NO_COLOR: "1" },
    })
    for (const stream of [result.stdout, result.stderr])
      if (stream) process.stdout.write(stream.replaceAll(token, "[redacted]"))
    if (result.status !== 0) throw Error("tgcloud command failed")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
