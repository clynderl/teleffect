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
import { isDeepStrictEqual } from "node:util"
import { rolldown } from "rolldown"
import { transform } from "rolldown/utils"
import { CronExpressionParser } from "cron-parser"
import { updates } from "./updates.js"
import { collect, servingConfig, validAsset, type StaticConfig } from "./static.js"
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
      !/^[\w-]{1,64}$/.test(name) ||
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
    const directory = path.join(src, kind)
    const info = await lstat(directory).catch((e) => {
      if (e.code !== "ENOENT") throw e
    })
    if (!info) continue
    if (!info.isDirectory()) throw Error("Expected " + kind + " directory without symlinks")
    const files = await readdir(directory, { withFileTypes: true })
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
  if (!(await lstat(src)).isDirectory()) throw Error("Expected src directory without symlinks")
  const schema = path.join(src, "schema.ts")
  if (!(await lstat(schema)).isFile())
    throw Error("Expected one canonical schema.ts without symlinks")
  const entries = await discover(src)
  const config = await configFor(root, entries)
  const sources: Record<string, string> = {}
  const inputs = new Set<string>()
  const exportsByFile = new Map<string, string[]>()
  const stale = path.join(src, "schema.js")
  const projectFile = (file: string) =>
    !path.relative(root, file).split(path.sep).includes("node_modules")
  // Keep exactly one schema namespace, even when several entry points share a chunk.
  for (const schemaOnly of [true, false]) {
    const bundle = await rolldown({
      cwd: root,
      input: schemaOnly
        ? { schema }
        : Object.fromEntries(entries.map((name) => [name, path.join(src, name + ".ts")])),
      platform: "neutral",
      preserveEntrySignatures: "strict",
      resolve: { extensionAlias: { ".js": [".js", ".ts"] } },
      transform: { target: "es2025" },
      external: /^sdk(?:\/|$)/,
      onLog(level, log, handler) {
        if (log.code === "UNRESOLVED_IMPORT") throw Error(log.message)
        if (log.code !== "CIRCULAR_DEPENDENCY" && log.code !== "EMPTY_BUNDLE") handler(level, log)
      },
      plugins: [
        {
          name: "teleffect-serverless",
          async resolveId(id, importer, options) {
            if (!importer || schemaOnly || !projectFile(importer)) return null
            const resolved = await this.resolve(id, importer, { ...options, skipSelf: true })
            if (resolved?.id === schema) return { id: "teleffect:canonical-schema", external: true }
            return resolved
          },
          async transform(code, file) {
            if (!path.isAbsolute(file)) return
            if (file === stale || (!schemaOnly && file === schema))
              throw Error(
                "Expected one canonical schema.ts. Check for stale JavaScript or symlinked schema files",
              )
            if (inputs.has(file)) return
            inputs.add(file)
            if (!projectFile(file) || file.endsWith(".json")) return
            const result = await transform(file, code, { target: "es2025" })
            if (result.errors.length) throw Error(result.errors[0]!.message)
            inspect(result.code, path.relative(root, file))
          },
        },
      ],
    })
    try {
      const { output } = await bundle.generate({
        format: "esm",
        entryFileNames: "[name].js",
        chunkFileNames: "lib/chunks/shared-[hash].js",
        hashCharacters: "hex",
        minify: true,
        comments: false,
      })
      for (const chunk of output) {
        const name = chunk.fileName
        if (chunk.type !== "chunk" || !isModule(name) || Object.hasOwn(sources, name))
          throw Error("Invalid output module " + name)
        if (schemaOnly && chunk.exports.includes("default"))
          throw Error("schema.ts must use named exports")
        if (!schemaOnly && chunk.isEntry && !chunk.exports.includes("default"))
          throw Error(name + " must export default")
        if (chunk.dynamicImports.length) throw Error("Unsupported import in " + name)
        exportsByFile.set(name, chunk.exports)
        // Telegram rejects zero-byte modules (MODULE_CODE_REQUIRED).
        sources[name] = chunk.code.trim() ? chunk.code : "export {};\n"
      }
    } finally {
      await bundle.close()
    }
  }
  const effects = new Set<string>()
  for (const file of inputs) {
    const normalized = file.split(path.sep).join("/")
    // Include subpath-only imports (Schema, Context, etc.) from nested installations.
    const effectRoot = /^(.*\/node_modules\/effect\/(?:dist|src))\//.exec(normalized)
    if (effectRoot) effects.add(effectRoot[1]!)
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
      !isDeepStrictEqual(site.config, servingConfig(config.static)) ||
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
  const nativeConfig = site ? { ...config, static: { source: "web", ...site.config } } : config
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
