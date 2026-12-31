import { createHash } from "node:crypto"
import { lstat, readFile, readdir } from "node:fs/promises"
import { join } from "node:path"

type HeaderRule = { path: string; set: Record<string, string | null> }
type RedirectRule = { from: string; to: string; status?: 301 | 302 | 307 | 308 }
export type StaticConfig = {
  source: string
  spa?: boolean
  immutable?: string[]
  headers?: HeaderRule[]
  redirects?: RedirectRule[]
}

function object(value: unknown) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}
function fields(value: object, allowed: string[]) {
  return object(value) && Object.keys(value).every((key) => allowed.includes(key))
}

function rules<T>(list: T[] | undefined, name: string): T[] {
  if (list === undefined) return []
  if (!Array.isArray(list) || list.length > 50) throw Error("Invalid static " + name + " rules")
  return [...list]
}

// Match a single route or a directory prefix. Keep encoded separators and dot
// segments out of patterns so local file checks agree with the served paths.
function pathPattern(value: string) {
  if (
    typeof value !== "string" ||
    !/^\/(?:\*|[^*]*(?:\/\*)?)$/.test(value) ||
    /[?#%\\\p{Cc}\s]|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/u.test(value)
  )
    throw Error("Invalid static path pattern")
  return value
}
const restrictedHeaders = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "content-range",
  "content-type",
  "etag",
  "keep-alive",
  "last-modified",
  "location",
  "proxy-authenticate",
  "proxy-authorization",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "vary",
  "x-content-type-options",
])

function headerRule(rule: HeaderRule) {
  if (!fields(rule, ["path", "set"]) || !object(rule.set) || Object.keys(rule.set).length > 20)
    throw Error("Invalid static header rule")
  const seen = new Set<string>()
  for (const [key, value] of Object.entries(rule.set)) {
    const lower = key.toLowerCase()
    if (
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) ||
      restrictedHeaders.has(lower) ||
      seen.has(lower)
    )
      throw Error("Invalid or restricted static header name")
    seen.add(lower)
    if (
      value !== null &&
      (typeof value !== "string" || [...value].length > 1024 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value))
    )
      throw Error("Invalid static header value")
  }
  return { path: pathPattern(rule.path), set: { ...rule.set } }
}

function validTarget(to: string) {
  if (typeof to !== "string" || /[\p{Cc}\s\\]|%(?:0[ad]|00)/iu.test(to)) return false
  if (to.startsWith("/")) return !/^\/(?:\/|%2f|%5c)/i.test(to)
  if (!/^https:\/\/[^/?#]/.test(to) || !URL.canParse(to)) return false
  const url = new URL(to)
  return !url.username && !url.password
}

function redirectRule(rule: RedirectRule) {
  if (
    !fields(rule, ["from", "to", "status"]) ||
    !validTarget(rule.to) ||
    (rule.status !== undefined && ![301, 302, 307, 308].includes(rule.status))
  )
    throw Error("Invalid static redirect")
  return { from: pathPattern(rule.from), to: rule.to, status: rule.status ?? 301 }
}

// Match the management API defaults. No local source path or object reference
// from teleffect.json should reach the serving configuration.
export function servingConfig(config: StaticConfig) {
  if (
    !fields(config, ["source", "spa", "immutable", "headers", "redirects"]) ||
    typeof config.source !== "string" ||
    !config.source.trim() ||
    (config.spa !== undefined && typeof config.spa !== "boolean")
  )
    throw Error("Invalid static config")
  const immutable = rules(config.immutable, "immutable").map(pathPattern).sort()
  if (new Set(immutable).size !== immutable.length) throw Error("Duplicate immutable pattern")
  if (immutable.some((pattern) => pattern === "/" || pattern === "/*" || /\.html?$/i.test(pattern)))
    throw Error("Cannot cache HTML as immutable")
  return {
    spa: config.spa ?? false,
    immutable,
    headers: rules(config.headers, "headers").map(headerRule),
    redirects: rules(config.redirects, "redirects").map(redirectRule),
  }
}

export type Manifest = Record<string, { hash: string; size: number }>

function validSegment(part: string) {
  return (
    part.length > 0 &&
    part !== "." &&
    part !== ".." &&
    !/[\\:\p{Cc}]/u.test(part) &&
    !["node_modules", ".tgcloud", ".teleffect", ".git"].includes(part)
  )
}

export function validAsset(name: string) {
  return (
    name.split("/").every((k) => validSegment(k) && !k.startsWith(".")) &&
    !/^api(?:\/|$)/i.test(name) &&
    !/\.(?:key|pem|p12|pfx)$/i.test(name) &&
    name === name.normalize("NFC")
  )
}

export async function collect(root: string, config: StaticConfig) {
  const serving = servingConfig(config)
  let folder = root
  for (const part of config.source.replace(/^\.\//, "").split("/")) {
    if (!validSegment(part)) throw Error("Invalid static source")
    folder = join(folder, part)
    if (!(await lstat(folder)).isDirectory())
      throw Error("Expected static directory without symlinks")
  }
  const files = new Map<string, Buffer>()
  const manifest: Manifest = Object.create(null)
  async function walk(prefix: string) {
    const entries = await readdir(join(folder, prefix), { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue
      const name = prefix + entry.name
      if (!validAsset(name) || (!entry.isFile() && !entry.isDirectory()))
        throw Error("Unsafe static file " + name)
      if (entry.isDirectory()) {
        await walk(name + "/")
        continue
      }
      if (
        /\.html?$/i.test(name) &&
        serving.immutable.some(
          (pattern) => pattern.endsWith("/*") && ("/" + name).startsWith(pattern.slice(0, -1)),
        )
      )
        throw Error("Cannot cache HTML as immutable: " + name)
      const bytes = await readFile(join(folder, name))
      files.set(name, bytes)
      manifest[name] = {
        hash: createHash("sha256").update(bytes).digest("hex"),
        size: bytes.byteLength,
      }
    }
  }
  await walk("")
  if (!files.has("index.html")) throw Error("Missing static index.html")
  return {
    manifest: Object.fromEntries(
      Object.keys(manifest)
        .sort()
        .map((k) => [k, manifest[k]!]),
    ),
    files,
    config: serving,
  }
}
export type Bundle = Awaited<ReturnType<typeof collect>>
