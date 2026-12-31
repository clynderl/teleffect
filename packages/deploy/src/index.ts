import { createHash } from "node:crypto"
import type { Artifact, Schedule } from "@teleffect/compiler"

import {
  compareStatic,
  uploadStatic,
  type StaticState,
  type Prepare,
  type Upload,
} from "./static.js"
type Schedules = Record<string, Schedule>
type Sources = Record<string, string>
export interface Snapshot {
  revision: number
  canonical_modules: Sources
  schedules?: Schedules
  static?: StaticState | null
}
export interface Batch {
  static?: { hash: string | false }
  expected_revision: number
  manifest?: string[]
  changed_sources?: Sources
  schedules?: Schedules
}
export interface Manager {
  appId: string
  prepare?: Prepare
  upload?: Upload
  read(): Promise<Snapshot>
  deploy(batch: Batch): Promise<{ revision: number }>
}
export interface Ownership {
  appId: string
  stage: string
  revision: number
  artifact: string
  remoteHash: string
}

function hash(data: unknown) {
  return createHash("sha256")
    .update(
      JSON.stringify(data, (_, value) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((k) => [k, value[k]]),
            )
          : value,
      ),
    )
    .digest("hex")
}
const object = (x: unknown) => x !== null && typeof x === "object" && !Array.isArray(x)
function normalize(schedules: Schedules) {
  return Object.fromEntries(
    Object.entries(schedules).map(([name, s]) => [
      name,
      { input: {}, enabled: true, ...s, cron: s.cron.trim().replace(/\s+/g, " ") },
    ]),
  )
}
function revision(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error("Missing or invalid remote revision")
  return n
}
function fingerprint(remote: Snapshot) {
  if (
    !object(remote.canonical_modules) ||
    Object.values(remote.canonical_modules).some((v) => typeof v !== "string") ||
    (remote.schedules !== undefined && !object(remote.schedules))
  )
    throw Error("Incomplete remote snapshot")
  return hash({
    modules: remote.canonical_modules,
    schedules: normalize(remote.schedules ?? {}),
    static: remote.static,
  })
}

function prepare(
  appId: string,
  stage: string,
  artifact: Artifact,
  remote: Snapshot,
  owned?: Ownership,
) {
  if (!/^app\d+$/.test(appId) || !/^[-\w]+$/.test(stage)) throw Error("Invalid app or stage")
  const current = revision(remote.revision)
  const observed = fingerprint(remote)
  const before = remote.canonical_modules
  const existing = remote.schedules ?? {}
  if (owned) {
    if (owned.stage !== stage || owned.appId !== appId) throw Error("App belongs to another stage")
    if (owned.revision !== current || owned.remoteHash !== observed)
      throw Error("Remote drift. Review the bot before continuing")
  } else if (Object.keys(before).length || Object.keys(existing).length || remote.static) {
    throw Error("Refusing adoption of unmanaged resources")
  }
  const sources = Object.fromEntries(
    Object.entries(artifact.sources).map(([file, body]) => [file.replace(/\.js$/, ""), body]),
  )
  const names = Object.keys(sources).sort()
  if (
    !names.includes("schema") ||
    !artifact.entries.length ||
    artifact.entries.some((name) => !Object.hasOwn(sources, name))
  )
    throw Error("Incomplete artifact")
  const changed = names.filter((name) => sources[name] !== before[name])
  const removed = Object.keys(before)
    .filter((name) => !Object.hasOwn(sources, name))
    .sort()
  const schedules = artifact.config.schedules
  if (schedules !== undefined && remote.schedules === undefined)
    throw Error("Server did not report schedules")
  const desired = schedules ?? existing
  for (const s of Object.values(desired))
    if (!names.includes("tasks/" + s.task)) throw Error("Schedule references missing task")
  const old = normalize(existing),
    next = normalize(desired)
  const scheduleChanges = Object.keys(next)
    .filter((name) => hash(next[name]) !== hash(old[name] ?? null))
    .sort()
  const scheduleRemovals = Object.keys(old)
    .filter((name) => !Object.hasOwn(next, name))
    .sort()
  const batch: Batch = { expected_revision: current }
  if (changed.length || removed.length) {
    batch.manifest = names
    batch.changed_sources = Object.fromEntries(changed.map((name) => [name, sources[name]!]))
  }
  if (scheduleChanges.length || scheduleRemovals.length) batch.schedules = schedules
  const site = compareStatic(artifact, remote.static)
  const summary = {
    site,
    appId,
    stage,
    revision: current,
    artifact: artifact.hash,
    changed,
    removed,
    scheduleChanges,
    scheduleRemovals,
  }
  const review = hash({
    summary,
    observed,
    sources,
    desired,
    staticManifest: artifact.site?.manifest,
    config: artifact.site?.config,
  })
  return {
    plan: { ...summary, review },
    batch,
    expected: { ...remote, canonical_modules: sources, schedules: desired },
  }
}

export async function plan(manager: Manager, stage: string, artifact: Artifact, owned?: Ownership) {
  return prepare(manager.appId, stage, artifact, await manager.read(), owned).plan
}
export async function apply(
  manager: Manager,
  stage: string,
  artifact: Artifact,
  owned: Ownership | undefined,
  review: string,
  allowRemovals = false,
): Promise<Ownership> {
  const { plan, batch, expected } = prepare(
    manager.appId,
    stage,
    artifact,
    await manager.read(),
    owned,
  )
  if (review !== plan.review) throw Error("Plan changed. Review again")
  if (
    !allowRemovals &&
    (plan.removed.length ||
      plan.scheduleRemovals.length ||
      plan.site.removals.length ||
      plan.site.remove)
  )
    throw Error("Explicit --allow-removals required")
  if (plan.site.remove) batch.static = { hash: false }
  else if (plan.site.changes.length || plan.site.removals.length || plan.site.configChanged) {
    if (!artifact.site || !manager.prepare || !manager.upload)
      throw Error("Static hosting unavailable")
    batch.static = { hash: await uploadStatic(artifact.site, manager.prepare, manager.upload) }
  }
  if (!batch.manifest && !batch.schedules && !batch.static) {
    if (!owned) throw Error("Missing ownership")
    return { ...owned, artifact: plan.artifact }
  }
  const result = await manager.deploy(batch)
  const deployed = revision(result.revision)
  const after = await manager.read()
  if (batch.static) {
    const site = compareStatic(artifact, after.static)
    if (
      (after.static?.hash ?? false) !== batch.static.hash ||
      site.changes.length ||
      site.removals.length ||
      site.configChanged
    )
      throw Error("Static verification failed")
    expected.static = after.static
  }
  if (
    deployed <= plan.revision ||
    after.revision !== deployed ||
    fingerprint(after) !== fingerprint(expected)
  )
    throw Error("Post-deploy verification failed. Inspect the bot before retrying")
  return {
    appId: plan.appId,
    stage,
    revision: deployed,
    artifact: plan.artifact,
    remoteHash: fingerprint(after),
  }
}

// Wire contract observed in @tgcloud/cli 0.3.0. Isolate it from runtime code.
export function decodeSnapshot(snapshot: Snapshot): Snapshot {
  // Telegram represents an empty module map as [] on a fresh bot.
  const raw = snapshot.canonical_modules
  const remote =
    Array.isArray(raw) && raw.length === 0 ? { ...snapshot, canonical_modules: {} } : snapshot
  revision(remote.revision)
  fingerprint(remote)
  return remote
}
export function telegram(token: string): Manager {
  const appId = token.split(":")[0]!
  if (!/^app\d+:[^:\s]+$/.test(token)) throw Error("Invalid CLI token format")
  async function call<T>(operation: string, body?: object, bytes?: Buffer): Promise<T> {
    const response = await fetch("https://cloud.telegram.org/" + appId + "/manage/" + operation, {
      method: bytes ? "PUT" : body ? "POST" : "GET",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": bytes ? "application/octet-stream" : "application/json",
      },
      signal: AbortSignal.timeout(30000),
      body: bytes ? new Uint8Array(bytes) : body ? JSON.stringify(body) : undefined,
    })
    if (!response.ok)
      throw Error(
        "Telegram " + operation + " failed (HTTP " + response.status + "). No automatic retry",
      )
    const data = (await response.json()) as { ok?: boolean; result?: T }
    if (data.ok !== true || (!bytes && !data.result)) throw Error("Invalid Telegram response")
    return data.result as T
  }
  return {
    appId,
    prepare: (manifest, config) => call("static/prepare", { manifest, config }),
    upload: (id, bundle, bytes) =>
      call("static/blob/" + id + "?bundle=" + encodeURIComponent(bundle), undefined, bytes),
    read: () => call<Snapshot>("get").then(decodeSnapshot),
    deploy: (batch) => {
      revision(batch.expected_revision)
      return call<{ revision: number }>("deploy", batch)
    },
  }
}
