import { createHash } from "node:crypto"
import {
  readFile,
  readdir,
  writeFile,
  mkdir,
  mkdtemp,
  rename,
  rm,
  lstat,
  realpath,
} from "node:fs/promises"
import path from "node:path"
import { build, transform, type BuildOptions } from "esbuild"
import { CronExpressionParser } from "cron-parser"
import { updates } from "./updates.js"
import { collect, validAsset, type StaticConfig } from "./static.js"
import { inspect, linkModule } from "./validate.js"

const isModule = (name: string) =>
  /^(?:schema|(?:handlers|tasks|endpoints)\/[A-Za-z_]\w*|lib\/chunks\/[\w-]+)\.js$/.test(name)
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex")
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
  const config: Config = JSON.parse(text, (_, value) => {
    if (typeof value === "number" && !Number.isFinite(value))
      throw Error("Non-finite number in teleffect.json")
    if (!record(value)) return value
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, value[k]]),
    )
  })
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
      Object.keys(s).some((key) => !["task", "cron", "input", "enabled"].includes(key)) ||
      typeof s.task !== "string" ||
      !entries.includes("tasks/" + s.task) ||
      typeof s.cron !== "string" ||
      s.cron.trim().split(/\s+/).length !== 5 ||
      !/^[0-9*,/ A-Za-z\t-]+$/.test(s.cron) ||
      /[a-z]/i.test(
        s.cron.replace(
          /JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|MON|TUE|WED|THU|FRI|SAT|SUN/gi,
          "",
        ),
      ) ||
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
  const root = await realpath(directory),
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
    logLevel: "silent",
    chunkNames: "lib/chunks/[name]-[hash]",
    legalComments: "none",
  }
  const schema = path.join(src, "schema.ts")
  const inputs = new Set<string>()
  const exportsByFile = new Map<string, string[]>()
  for (const schemaOnly of [true, false]) {
    const result = await build({
      ...options,
      splitting: !schemaOnly,
      entryPoints: schemaOnly ? [schema] : entries.map((name) => path.join(src, name + ".ts")),
      external: schemaOnly ? ["sdk", "sdk/*"] : ["sdk", "sdk/*", schema],
    })
    for (const file of Object.keys(result.metafile!.inputs)) {
      const resolved = path.resolve(root, file)
      if (!schemaOnly && (resolved === schema || resolved === path.join(src, "schema.js")))
        throw Error(
          "Expected one canonical schema.ts. Check for stale JavaScript or symlinked schema files",
        )
      inputs.add(resolved)
    }
    for (const [file, meta] of Object.entries(result.metafile!.outputs)) {
      const name = path
        .relative(path.join(root, "tgcloud"), path.resolve(root, file))
        .split(path.sep)
        .join("/")
      if (!isModule(name)) throw Error("Invalid output module " + name)
      if (schemaOnly && meta.exports.includes("default"))
        throw Error("schema.ts must use named exports")
      exportsByFile.set(name, meta.exports)
      if (meta.entryPoint && !schemaOnly && !meta.exports.includes("default"))
        throw Error(file + " must export default")
      if (meta.imports.some((i) => i.kind === "dynamic-import" || i.kind === "require-call"))
        throw Error("Unsupported import in " + file)
    }
    for (const f of result.outputFiles!) {
      const name = path.relative(path.join(root, "tgcloud"), f.path).split(path.sep).join("/")
      // esbuild removes empty exports. Telegram rejects zero-byte modules (MODULE_CODE_REQUIRED).
      sources[name] = f.text.trim() ? f.text : "export {};\n"
    }
  }
  const effects = new Set<string>()
  for (const file of inputs) {
    const normalized = file.split(path.sep).join("/")
    // Include subpath-only imports (Schema, Context, etc.) from nested installations.
    const effectRoot = /^(.*\/node_modules\/effect\/(?:dist|src))\//.exec(normalized)
    if (effectRoot) effects.add(effectRoot[1]!)
    if (
      path.relative(root, file).split(path.sep).includes("node_modules") ||
      file.endsWith(".json")
    )
      continue
    const code = await readFile(file, "utf8")
    inspect(
      (await transform(code, { loader: file.endsWith(".ts") ? "ts" : "js", target: "es2025" }))
        .code,
      path.relative(root, file),
    )
  }
  if (effects.size > 1) throw Error("Duplicate Effect runtimes")
  const files = Object.keys(sources).sort()
  for (const file of files) sources[file] = linkModule(sources[file]!, file, exportsByFile)
  const hashes = Object.fromEntries(files.map((f) => [f, sha(sources[f]!)]))
  const site =
    config.static === false || config.static === undefined
      ? undefined
      : await collect(root, config.static)
  const hash = sha(JSON.stringify({ hashes, config, staticManifest: site?.manifest }))
  return { hash, hashes, entries, config, sources, site }
}

export type Artifact = Awaited<ReturnType<typeof compile>>

// Convert a public Artifact into an immutable snapshot before touching the filesystem.
// The caller may have retained mutable Buffers, maps and plain objects after compile().
function snapshot(artifact: Artifact) {
  const { hash, sources, site, entries, config, hashes } = artifact
  if (hash !== sha(JSON.stringify({ hashes, config, staticManifest: site?.manifest })))
    throw Error("Invalid artifact hash")
  const files = new Map<string, string | Buffer>()
  const modules = Object.keys(sources).sort()
  const expectedEntries = modules
    .filter((file) => !file.startsWith("lib/") && file !== "schema.js")
    .map((name) => name.slice(0, -3))
  if (
    !modules.includes("schema.js") ||
    modules.length !== Object.keys(hashes).length ||
    JSON.stringify(expectedEntries) !== JSON.stringify(entries)
  )
    throw Error("Invalid artifact manifest")
  for (const file of modules) {
    const code = sources[file]!
    if (!isModule(file) || sha(code) !== hashes[file])
      throw Error("Invalid artifact module " + file)
    files.set("tgcloud/" + file, code)
  }
  if (Boolean(config.static) !== Boolean(site)) throw Error("Invalid static bundle")
  if (site) {
    if (
      !config.static ||
      site.config.spa !== (config.static.spa ?? false) ||
      site.files.size !== Object.keys(site.manifest).length
    )
      throw Error("Invalid static manifest")
    for (const [name, bytes] of site.files) {
      const copy = Buffer.from(bytes)
      const entry = site.manifest[name]
      if (!validAsset(name) || entry?.hash !== sha(copy) || entry.size !== copy.length)
        throw Error("Invalid static file " + name)
      files.set("web/" + name, copy)
    }
  }
  const nativeConfig = site
    ? { ...config, static: { source: "web", spa: site.config.spa } }
    : config
  files.set("tgcloud.jsonc", JSON.stringify(nativeConfig, null, 2))
  files.set(
    "manifest.json",
    JSON.stringify({ hash, hashes, entries, config, staticManifest: site?.manifest }, null, 2),
  )
  return files
}

async function verifyOutput(out: string, files: Map<string, string | Buffer>) {
  const directory = await lstat(out).catch((e) => {
    if (e.code !== "ENOENT") throw e
  })
  if (!directory) return false
  if (!directory.isDirectory()) throw Error("Unexpected artifact link or file")
  const seen = new Set<string>()
  for (const f of await readdir(out, { withFileTypes: true, recursive: true })) {
    const file = path.join(f.parentPath, f.name)
    const name = path.relative(out, file).split(path.sep).join("/")
    if (f.isDirectory()) continue
    const expected = files.get(name)
    if (
      !f.isFile() ||
      expected === undefined ||
      !Buffer.from(expected).equals(await readFile(file))
    )
      throw Error("Modified artifact: " + name)
    seen.add(name)
  }
  if (seen.size !== files.size) throw Error("Incomplete artifact")
  return true
}

export async function emit(root: string, artifact: Artifact) {
  const files = snapshot(artifact)
  const base = path.resolve(root, ".teleffect"),
    out = path.join(base, artifact.hash)
  await mkdir(base, { recursive: true })
  if (!(await lstat(base)).isDirectory())
    throw Error("Expected .teleffect directory without symlinks")
  if (await verifyOutput(out, files)) return out
  const stage = await mkdtemp(path.join(base, "stage-"))
  try {
    for (const [name, body] of files) {
      const target = path.join(stage, name)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, body)
    }
    try {
      await rename(stage, out)
    } catch (e) {
      // Another build may have published the same hash while we were writing.
      if (
        !["EEXIST", "ENOTEMPTY"].includes((e as NodeJS.ErrnoException).code ?? "") ||
        !(await verifyOutput(out, files))
      )
        throw e
    }
    return out
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
