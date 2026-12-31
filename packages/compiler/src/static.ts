import { createHash } from "node:crypto"
import { lstat, readFile, readdir } from "node:fs/promises"
import { join, relative, sep } from "node:path"

export type StaticConfig = { source: string; spa?: boolean }
export type Manifest = Record<string, { hash: string; size: number }>

export async function collect(root: string, config: StaticConfig) {
  if (
    !config ||
    typeof config.source !== "string" ||
    (config.spa !== undefined && typeof config.spa !== "boolean") ||
    Object.keys(config).some((k) => k !== "source" && k !== "spa")
  )
    throw Error("Expected static source and optional spa")
  let folder = root
  for (const part of config.source.split("/")) {
    if (
      !part ||
      part === "." ||
      part === ".." ||
      part.includes("\\") ||
      ["node_modules", ".tgcloud", ".teleffect", ".git"].includes(part)
    )
      throw Error("Invalid static source")
    folder = join(folder, part)
    if (!(await lstat(folder)).isDirectory())
      throw Error("Expected static directory without symlinks")
  }
  const files = new Map<string, Buffer>()
  const manifest: Manifest = Object.create(null)
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  for (const entry of entries) {
    const full = join(entry.parentPath, entry.name)
    const name = relative(folder, full).split(sep).join("/")
    if (name.split("/").some((k) => k.startsWith(".")) || entry.isDirectory()) continue
    if (
      !entry.isFile() ||
      name.startsWith("api/") ||
      name.includes("\\") ||
      /\.(?:key|pem)$/i.test(name)
    )
      throw Error("Unsafe static file " + name)
    const bytes = await readFile(full)
    files.set(name, bytes)
    manifest[name] = {
      hash: createHash("sha256").update(bytes).digest("hex"),
      size: bytes.byteLength,
    }
  }
  if (!files.has("index.html")) throw Error("Missing static index.html")
  return {
    manifest: Object.fromEntries(
      Object.keys(manifest)
        .sort()
        .map((k) => [k, manifest[k]!]),
    ),
    files,
    config: { spa: config.spa ?? false },
  }
}
export type Bundle = Awaited<ReturnType<typeof collect>>
