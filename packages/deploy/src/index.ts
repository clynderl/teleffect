import { decodeStatus, type Status } from "./status.js"
export type { Status } from "./status.js"
import { createHash } from "node:crypto"
import type { Artifact, Schedule } from "@teleffect/compiler"

import {
  compareStatic,
  staticContent,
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
// Written before a deploy request so an interrupted or unverified deploy can be recovered.
// It holds digests only, never module bodies or credentials.
export interface Pending {
  version: 1
  appId: string
  stage: string
  revision: number
  artifact: string
  before: string
  expected: {
    modules: string
    schedules: string
    static: { hash: string | false; content: string } | { unchanged: string }
  }
}
// The server refused the request, so nothing was applied.
export class DeployRejected extends Error {
  override name = "DeployRejected"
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
      {
        ...s,
        input: s.input ?? {},
        enabled: s.enabled ?? true,
        cron: s.cron.trim().replace(/\s+/g, " "),
      },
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
    (remote.schedules !== undefined &&
      (!object(remote.schedules) ||
        Object.values(remote.schedules).some(
          (s) => !object(s) || typeof s.task !== "string" || typeof s.cron !== "string",
        )))
  )
    throw Error("Incomplete remote snapshot")
  return hash({
    modules: remote.canonical_modules,
    schedules: normalize(remote.schedules ?? {}),
    static: remote.static,
  })
}

const digest = (x: unknown) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x)
const appPattern = /^app\d+$/
const stagePattern = /^\w[-\w]*$/
function identity(x: Record<string, unknown>) {
  return (
    typeof x.appId === "string" &&
    appPattern.test(x.appId) &&
    typeof x.stage === "string" &&
    stagePattern.test(x.stage) &&
    Number.isSafeInteger(x.revision) &&
    Number(x.revision) >= 0 &&
    typeof x.artifact === "string"
  )
}
export function decodeOwnership(value: unknown): Ownership {
  const x = value as Record<string, unknown>
  if (!object(value) || !identity(x) || !digest(x.remoteHash))
    throw Error("Invalid ownership state. Restore it from backup")
  return value as Ownership
}
export function decodePending(value: unknown): Pending {
  const x = value as Record<string, any>
  const site = x?.expected?.static
  if (
    !object(value) ||
    x.version !== 1 ||
    !identity(x) ||
    !digest(x.before) ||
    !object(x.expected) ||
    !digest(x.expected.modules) ||
    !digest(x.expected.schedules) ||
    !object(site) ||
    !(
      digest(site.unchanged) ||
      (digest(site.content) &&
        (site.hash === false || (typeof site.hash === "string" && site.hash !== "")))
    )
  )
    throw Error("Invalid pending deployment state")
  return value as Pending
}

const staticHash = (remote: Snapshot) => hash({ static: remote.static })
function matches(remote: Snapshot, { revision, expected }: Pending) {
  fingerprint(remote)
  const site = expected.static
  return (
    remote.revision > revision &&
    hash(remote.canonical_modules) === expected.modules &&
    hash(normalize(remote.schedules ?? {})) === expected.schedules &&
    ("unchanged" in site
      ? staticHash(remote) === site.unchanged
      : (remote.static?.hash ?? false) === site.hash &&
        hash(staticContent(remote.static)) === site.content)
  )
}
function ownership(pending: Pending, remote: Snapshot): Ownership {
  return {
    appId: pending.appId,
    stage: pending.stage,
    revision: revision(remote.revision),
    artifact: pending.artifact,
    remoteHash: fingerprint(remote),
  }
}
// Reads have no side effects. Deploys are never retried.
async function settle(manager: Manager, minimum: number) {
  for (const delay of [200, 1000, 0]) {
    try {
      const remote = await manager.read()
      if (remote.revision >= minimum || !delay) return remote
    } catch (e) {
      // Never let a failed read look like a rejected deploy.
      if (!delay) throw Error("Post-deploy read failed. " + (e as Error).message, { cause: e })
    }
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
  throw Error("Unreachable")
}

function prepare(
  appId: string,
  stage: string,
  artifact: Artifact,
  remote: Snapshot,
  owned?: Ownership,
) {
  if (!appPattern.test(appId) || !stagePattern.test(stage)) throw Error("Invalid app or stage")
  const current = revision(remote.revision)
  const observed = fingerprint(remote)
  const before = remote.canonical_modules
  const existing = remote.schedules ?? {}
  if (owned !== undefined) {
    decodeOwnership(owned)
    if (owned.appId !== appId) throw Error("Ownership belongs to another app")
    if (owned.stage !== stage) throw Error("App belongs to another stage")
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
    pending: {
      version: 1,
      appId,
      stage,
      revision: current,
      artifact: artifact.hash,
      before: observed,
      expected: {
        modules: hash(sources),
        schedules: hash(next),
        static: { unchanged: staticHash(remote) },
      },
    } satisfies Pending as Pending,
  }
}
export type Plan = ReturnType<typeof prepare>["plan"]
export const removes = (plan: Plan) =>
  plan.removed.length > 0 ||
  plan.scheduleRemovals.length > 0 ||
  plan.site.removals.length > 0 ||
  plan.site.remove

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
  // Persist the record durably before resolving. Pass it to recover if apply then fails.
  onPending?: (pending: Pending) => Promise<void>,
): Promise<Ownership> {
  const { plan, batch, pending } = prepare(
    manager.appId,
    stage,
    artifact,
    await manager.read(),
    owned,
  )
  if (review !== plan.review) throw Error("Plan changed. Review again")
  if (!allowRemovals && removes(plan)) throw Error("Explicit --allow-removals required")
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
  if (batch.static)
    pending.expected.static = {
      hash: batch.static.hash,
      content: hash(
        staticContent(
          batch.static.hash === false
            ? null
            : { manifest: artifact.site!.manifest, config: artifact.site!.config },
        ),
      ),
    }
  await onPending?.(pending)
  let deployed: number
  try {
    deployed = revision((await manager.deploy(batch)).revision)
  } catch (e) {
    if (e instanceof DeployRejected) throw e
    // A lost response does not mean a failed deploy. Accept only the exact reviewed result.
    const recovered = await recover(manager, stage, pending).catch(() => undefined)
    if (recovered) return recovered
    throw e
  }
  const after = await settle(manager, deployed)
  if (deployed <= plan.revision || after.revision !== deployed || !matches(after, pending))
    throw Error("Post-deploy verification failed. Inspect the bot before retrying")
  return ownership(pending, after)
}

/**
 * Settle an interrupted deploy by reading the bot. Returns the new ownership when the exact
 * reviewed result is live, or undefined when the bot is still in its previous state.
 */
export async function recover(
  manager: Manager,
  stage: string,
  pending: Pending,
): Promise<Ownership | undefined> {
  decodePending(pending)
  if (pending.appId !== manager.appId) throw Error("Pending deployment belongs to another app")
  if (pending.stage !== stage) throw Error("Pending deployment belongs to another stage")
  const remote = await manager.read()
  if (matches(remote, pending)) return ownership(pending, remote)
  if (remote.revision === pending.revision && fingerprint(remote) === pending.before) return
  throw Error("Bot matches neither the previous nor the reviewed state. Inspect it manually")
}

// Wire contract observed in @tgcloud/cli 0.3.0. Isolate it from runtime code.
export function decodeSnapshot(snapshot: Snapshot): Snapshot {
  if (!object(snapshot)) throw Error("Incomplete remote snapshot")
  // Telegram represents an empty module map as [] on a fresh bot. Treat other empty maps alike.
  const map = <T>(raw: T) => (Array.isArray(raw) && raw.length === 0 ? ({} as T) : raw)
  const remote = { ...snapshot, canonical_modules: map(snapshot.canonical_modules) }
  if (snapshot.schedules !== undefined) {
    remote.schedules = map(snapshot.schedules)
    if (object(remote.schedules))
      remote.schedules = Object.fromEntries(
        Object.entries(remote.schedules).map(([name, s]) => [
          name,
          object(s) && Array.isArray(s.input) ? { ...s, input: map(s.input) } : s,
        ]),
      )
  }
  revision(remote.revision)
  fingerprint(remote)
  return remote
}
export function telegram(token: string): Manager & { status(): Promise<Status> } {
  // A strict alphabet also keeps fetch from quoting the token in a header error.
  if (!/^app\d+:[\w-]+$/.test(token)) throw Error("Invalid CLI token format")
  const appId = token.split(":")[0]!
  async function call<T>(operation: string, body?: object, bytes?: Buffer): Promise<T> {
    const response = await fetch("https://cloud.telegram.org/" + appId + "/manage/" + operation, {
      method: bytes ? "PUT" : body ? "POST" : "GET",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": bytes ? "application/octet-stream" : "application/json",
      },
      signal: AbortSignal.timeout(bytes ? 120000 : 30000),
      body: bytes ? new Uint8Array(bytes) : body ? JSON.stringify(body) : undefined,
    })
    const data = (await response.json().catch(() => undefined)) as
      | { ok?: boolean; result?: T; error_type?: unknown }
      | undefined
    if (!response.ok || data?.ok === false) {
      // Report only the machine-readable code. Descriptions can quote module sources.
      const type = data?.error_type
      const code = typeof type === "string" && /^[A-Z0-9_]{1,64}$/.test(type) ? ", " + type : ""
      const message = `Telegram ${operation.split("?")[0]} failed (HTTP ${response.status}${code}). No automatic retry`
      const { status } = response
      throw operation === "deploy" && status >= 400 && status < 500 && status !== 408
        ? new DeployRejected(message)
        : Error(message)
    }
    if (data?.ok !== true || (!bytes && !data.result)) throw Error("Invalid Telegram response")
    return data.result as T
  }
  return {
    appId,
    status: async () => {
      const [webhook, tasks] = await Promise.all([call("webhook"), call("tasks")])
      return decodeStatus(appId, webhook, tasks)
    },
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
