#!/usr/bin/env node
import { telegram } from "@teleffect/deploy"
import { deployment, recovery } from "./deployment.js"
import { help, parse, target } from "./args.js"
import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { mkdtemp, rm, cp, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { compile, emit, type Artifact } from "@teleffect/compiler"

const require = createRequire(import.meta.url)
const token = process.env.TGCLOUD_TOKEN ?? ""
const secrets = [token, token.slice(token.indexOf(":") + 1)].filter((s) => s.length >= 8)
const redact = (text: string) => secrets.reduce((s, x) => s.replaceAll(x, "[redacted]"), text)
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

function refuseSecrets(artifact: Artifact) {
  const files: [string, string | Buffer][] = [
    ...Object.entries(artifact.sources),
    ...(artifact.site?.files ?? []),
    ["teleffect.json", JSON.stringify(artifact.config)],
  ]
  for (const [name, body] of files)
    if (secrets.some((s) => body.includes(s))) throw Error("CLI token found in " + name)
}

async function official(out: string, args: string[]) {
  const dir = await mkdtemp(path.join(tmpdir(), "teleffect-"))
  try {
    await cp(out, dir, { recursive: true })
    const bin = require.resolve("@tgcloud/cli/bin/tgcloud.js")
    const result = spawnSync(process.execPath, [bin, ...args], {
      cwd: dir,
      encoding: "utf8",
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: dir, TGCLOUD_TOKEN: token, NO_COLOR: "1" },
    })
    process.stdout.write(redact(result.stdout ?? ""))
    process.stderr.write(redact(result.stderr ?? ""))
    if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
      throw Error("tgcloud timed out after 60 seconds. The outcome is unknown")
    if (result.status !== 0) throw Error("tgcloud command failed")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function main() {
  const args = parse(process.argv.slice(2))
  if (args.command === "help") {
    console.log(help(args.topic))
    return
  }
  if (args.command === "version") {
    console.log(require("../package.json").version)
    return
  }
  if (args.command === "status") {
    target(args.command, args.production, process.env)
    const status = await telegram(token).status()
    console.log(redact(JSON.stringify(status, null, 2)))
    return
  }
  const { command, root } = args
  const local = command === "check" || command === "build"
  // Settle the target before doing any work.
  if (!local) target(command, args.production, process.env)
  if (command === "recover") {
    print(await recovery(root, token, args.stage))
    return
  }
  if (!(await stat(path.join(root, "src/schema.ts")).catch(() => undefined))?.isFile())
    throw Error(`No Teleffect project at ${path.resolve(root)}. Expected src/schema.ts`)
  const artifact = await compile(root)
  if (command === "check") {
    console.log(artifact.entries, artifact.hash)
    return
  }
  refuseSecrets(artifact)
  if (command === "run" && !artifact.entries.includes(args.module))
    throw Error("Expected runnable module. Found " + artifact.entries.join(", "))
  const out = await emit(root, artifact)
  if (command === "build") console.log(out)
  else if (command === "plan") print(await deployment(root, artifact, token, args.stage))
  else if (command === "deploy")
    print(await deployment(root, artifact, token, args.stage, args.review, args.allowRemovals))
  else if (command === "run")
    await official(out, ["run", args.module, args.input, "--ctx", args.context])
  else await official(out, ["migrate", "--local", "--dry-run"])
}
main().catch((e) => {
  console.error(redact("teleffect: " + (e instanceof Error ? e.message : String(e))))
  process.exitCode = 1
})
