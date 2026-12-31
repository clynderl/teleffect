import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { Bundle, Manifest } from "@teleffect/compiler/static"
import type { Artifact } from "@teleffect/compiler"
export interface StaticState {
  hash: string
  manifest: Manifest
  config: Record<string, unknown>
}

const defaults = { spa: false, headers: [], immutable: [], redirects: [] }
// The parts of a static version that Teleffect reviews, independent of server metadata.
export function staticContent(site?: Pick<StaticState, "manifest" | "config"> | null) {
  if (!site) return null
  return {
    files: Object.fromEntries(
      Object.entries(site.manifest ?? {}).map(([path, e]) => [path, e.hash]),
    ),
    config: { ...defaults, ...site.config },
  }
}

export function compareStatic(artifact: Artifact, remote?: StaticState | null) {
  const site = artifact.site
  const prior = remote?.manifest ?? {}
  const changes: string[] = []
  const removals: string[] = []
  const managed = artifact.config.static !== undefined
  if (managed && remote === undefined) throw Error("Server did not report static state")
  if (managed && artifact.config.static !== false && !site) throw Error("Missing static bundle")
  if (remote && (!remote.hash || !remote.manifest || !remote.config))
    throw Error("Invalid static state")
  if (managed) {
    for (const [path, value] of Object.entries(site?.manifest ?? {}))
      if (prior[path]?.hash !== value.hash) changes.push(path)
    for (const path of Object.keys(prior)) if (!site?.files.has(path)) removals.push(path)
  }
  const configChanged =
    !!site &&
    !isDeepStrictEqual({ ...defaults, ...remote?.config }, { ...defaults, ...site.config })
  const remove = artifact.config.static === false && !!remote
  return { changes: changes.sort(), removals: removals.sort(), configChanged, remove }
}

export type Prepare = (
  manifest: Manifest,
  config: Bundle["config"],
) => Promise<{ hash: string; missing: string[] }>
export type Upload = (hash: string, bundle: string, bytes: Buffer) => Promise<void>
export async function uploadStatic(site: Bundle, prepare: Prepare, upload: Upload) {
  const blobs = new Map<string, Buffer>()
  for (const [name, entry] of Object.entries(site.manifest)) {
    const data = site.files.get(name)
    if (
      !data ||
      data.length !== entry.size ||
      createHash("sha256").update(data).digest("hex") !== entry.hash
    )
      throw Error("Static bundle changed")
    blobs.set(entry.hash, data)
  }
  const prepared = await prepare(site.manifest, site.config)
  if (typeof prepared.hash !== "string" || !prepared.hash || !Array.isArray(prepared.missing))
    throw Error("Unexpected prepare result")
  for (const id of new Set(prepared.missing)) {
    const data = blobs.get(id)
    if (!data) throw Error("Unknown static blob")
    await upload(id, prepared.hash, data)
  }
  return prepared.hash
}
