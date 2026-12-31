import { createHash } from "node:crypto"
import { lstat, readFile, readdir } from "node:fs/promises"
import { join } from "node:path"

export type StaticConfig = { source: string; spa?: boolean }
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
  if (
    !config ||
    typeof config.source !== "string" ||
    (config.spa !== undefined && typeof config.spa !== "boolean") ||
    Object.keys(config).some((k) => k !== "source" && k !== "spa")
  )
    throw Error("Expected static source and optional spa")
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
    config: { spa: config.spa ?? false },
  }
}
export type Bundle = Awaited<ReturnType<typeof collect>>
