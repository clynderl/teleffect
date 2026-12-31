import { createHash } from "node:crypto"
import { readFile, readdir, writeFile, mkdir, mkdtemp, rename, rm, lstat } from "node:fs/promises"
import path from "node:path"
import { build, transform, type BuildOptions } from "esbuild"
import { CronExpressionParser } from "cron-parser"
import { updates } from "./updates.js"
import { collect, type StaticConfig } from "./static.js"
import { inspect } from "./validate.js"

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
export interface Schedule {
  task: string
  cron: string
  enabled?: boolean
  input?: Record<string, unknown>
}
export interface Config {
  static?: StaticConfig | false
  schedules?: Record<string, Schedule>
}
const record = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v)
async function configFor(root: string, entries: string[]): Promise<Config> {
  const text = await readFile(path.join(root, "teleffect.json"), "utf8").catch((e) => {
    if (e.code === "ENOENT") return "{}"
    throw e
  })
  const config: Config = JSON.parse(text)
  if (
    !record(config) ||
    Object.keys(config).some((key) => key !== "schedules" && key !== "static") ||
    (config.schedules !== undefined && !record(config.schedules))
  )
    throw Error("Invalid teleffect.json")
  for (const [name, s] of Object.entries(config.schedules ?? {})) {
    if (
      !/^[\w-]+$/.test(name) ||
      !record(s) ||
      typeof s.task !== "string" ||
      !entries.includes("tasks/" + s.task) ||
      typeof s.cron !== "string" ||
      s.cron.trim().split(/\s+/).length !== 5 ||
      (s.input !== undefined && !record(s.input)) ||
      (s.enabled !== undefined && typeof s.enabled !== "boolean")
    )
      throw Error("Invalid schedule " + name)
    CronExpressionParser.parse(s.cron, { tz: "UTC" })
  }
  return config
}

async function discover(src: string) {
  const entries: string[] = []
  for (const kind of ["handlers", "endpoints", "tasks"]) {
    const files = await readdir(path.join(src, kind), { withFileTypes: true }).catch((e) => {
      if (e.code === "ENOENT") return []
      throw e
    })
    for (const file of files) {
      const name = file.name.slice(0, -3)
      if (
        !file.isFile() ||
        !/^[A-Za-z_]\w*\.ts$/.test(file.name) ||
        (kind === "handlers" && !updates.includes(name))
      )
        throw Error("Invalid " + kind + " entry " + file.name)
      entries.push(kind + "/" + name)
    }
  }
  if (!entries.length) throw Error("No entrypoints")
  return entries.sort()
}

export async function compile(directory: string) {
  const root = path.resolve(directory),
    src = path.join(root, "src")
  const entries = await discover(src)
  const config = await configFor(root, entries)
  const sources: Record<string, string> = {}
  const options: BuildOptions = {
    absWorkingDir: root,
    outbase: src,
    outdir: "tgcloud",
    format: "esm",
    platform: "neutral",
    target: "es2025",
    bundle: true,
    write: false,
    minify: true,
    metafile: true,
    external: ["sdk", "sdk/*"],
    logLevel: "silent",
    chunkNames: "lib/chunks/[name]-[hash]",
    legalComments: "none",
  }
  const schema = path.join(src, "schema.ts")
  const inputs = new Set<string>()
  for (const schemaOnly of [true, false]) {
    const result = await build({
      ...options,
      splitting: !schemaOnly,
      entryPoints: schemaOnly ? [schema] : entries.map((name) => path.join(src, name + ".ts")),
      plugins: [
        {
          name: "canonical-schema",
          setup(builder) {
            if (schemaOnly) return
            builder.onResolve({ filter: /\/schema(?:\.[jt]s)?$/ }, (args) => {
              const resolved = path.resolve(args.resolveDir, args.path).replace(/\.js$/, ".ts")
              if (resolved === schema || resolved + ".ts" === schema)
                return { path: "teleffect:schema", external: true }
            })
          },
        },
      ],
    })
    for (const file of Object.keys(result.metafile!.inputs)) inputs.add(path.resolve(root, file))
    for (const [file, meta] of Object.entries(result.metafile!.outputs)) {
      if (meta.entryPoint && !schemaOnly && !meta.exports.includes("default"))
        throw Error(file + " must export default")
      if (meta.imports.some((i) => i.kind === "dynamic-import" || i.kind === "require-call"))
        throw Error("Unsupported import in " + file)
    }
    for (const f of result.outputFiles!) {
      const name = path.relative(path.join(root, "tgcloud"), f.path).split(path.sep).join("/")
      const rel = path.posix.relative(path.posix.dirname(name), "schema.js")
      sources[name] = f.text.replaceAll('"teleffect:schema"', JSON.stringify(rel))
    }
  }
  const effects = new Set<string>()
  for (const file of inputs) {
    if (file.endsWith("/effect/dist/Effect.js")) effects.add(file)
    if (file.includes("/node_modules/") || file.endsWith(".json")) continue
    const code = await readFile(file, "utf8")
    inspect(
      (await transform(code, { loader: file.endsWith(".ts") ? "ts" : "js", target: "es2025" }))
        .code,
      path.relative(root, file),
    )
  }
  if (effects.size > 1) throw Error("Duplicate Effect runtimes")
  const files = Object.keys(sources).sort()
  const modules = new Set(files)
  for (const file of files) inspect(sources[file]!, file, modules)
  const hashes = Object.fromEntries(files.map((f) => [f, sha(sources[f]!)]))
  const site =
    config.static === false || config.static === undefined
      ? undefined
      : await collect(root, config.static)
  const hash = sha(JSON.stringify({ hashes, config, staticManifest: site?.manifest }))
  return { hash, hashes, entries, config, sources, site }
}

export type Artifact = Awaited<ReturnType<typeof compile>>

export async function emit(root: string, artifact: Artifact) {
  const { hash, sources, site, ...manifest } = artifact
  const base = path.resolve(root, ".teleffect"),
    out = path.join(base, hash)
  await mkdir(base, { recursive: true })
  const stage = await mkdtemp(path.join(base, "stage-"))
  const files = new Map<string, string | Buffer>(
    Object.entries(sources).map(([file, code]) => ["tgcloud/" + file, code]),
  )
  if (site) for (const [name, bytes] of site.files) files.set("web/" + name, bytes)
  const config = site
    ? { ...artifact.config, static: { source: "web", ...site.config } }
    : artifact.config
  files.set("tgcloud.jsonc", JSON.stringify(config, null, 2))
  files.set(
    "manifest.json",
    JSON.stringify({ hash, ...manifest, staticManifest: site?.manifest }, null, 2),
  )
  try {
    for (const [name, body] of files) {
      const target = path.join(stage, name)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, body)
    }
    try {
      await rename(stage, out)
    } catch (e) {
      if (!["EEXIST", "ENOTEMPTY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e
      if ((await lstat(out)).isSymbolicLink()) throw Error("Unexpected artifact link")
      for (const f of await readdir(out, { withFileTypes: true, recursive: true })) {
        const name = path.relative(out, path.join(f.parentPath, f.name))
        if (f.isDirectory()) continue
        if (
          !f.isFile() ||
          !files.has(name) ||
          !Buffer.from(files.get(name)!).equals(await readFile(path.join(out, name)))
        )
          throw Error("Modified artifact: " + name)
        files.delete(name)
      }
      if (files.size) throw Error("Incomplete artifact")
    }
    return out
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
