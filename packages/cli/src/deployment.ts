import { mkdir, open, readFile, rename, rm } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import type { Artifact } from "@teleffect/compiler"
import {
  telegram,
  plan,
  apply,
  recover,
  decodeOwnership,
  decodePending,
  DeployRejected,
  type Manager,
} from "@teleffect/deploy"

async function load<T>(path: string, decode: (value: unknown) => T): Promise<T | undefined> {
  const text = await readFile(path, "utf8").catch((e) => {
    if (e.code !== "ENOENT") throw e
  })
  if (text === undefined) return
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw Error("Invalid JSON in " + path)
  }
  try {
    return decode(value)
  } catch (e) {
    throw Error((e as Error).message + " (" + path + ")")
  }
}
async function write(path: string, value: unknown) {
  const file = await open(path, "wx", 0o600)
  try {
    await file.writeFile(JSON.stringify(value, null, 2))
    await file.sync()
  } catch (e) {
    await rm(path, { force: true })
    throw e
  } finally {
    await file.close()
  }
}
async function replace(path: string, value: unknown) {
  const temp = path + "." + randomUUID()
  try {
    await write(temp, value)
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}
function files(root: string, appId: string) {
  const dir = join(root, ".teleffect", "ownership")
  return { dir, path: join(dir, appId + ".json"), pending: join(dir, appId + ".pending.json") }
}
const connect = (target: string | Manager) =>
  typeof target === "string" ? telegram(target) : target

export async function deployment(
  root: string,
  artifact: Artifact,
  target: string | Manager,
  stage: string,
  review?: string,
  allowRemovals = false,
) {
  const manager = connect(target)
  const { dir, path, pending } = files(root, manager.appId)
  if (await load(pending, decodePending))
    throw Error("An earlier deploy is unfinished. Run teleffect recover with its stage first")
  const owned = await load(path, decodeOwnership)
  if (!review) return plan(manager, stage, artifact, owned)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  let recorded = false
  try {
    const result = await apply(
      manager,
      stage,
      artifact,
      owned,
      review,
      allowRemovals,
      async (record) => {
        // Exclusive creation also stops a second local deploy.
        await write(pending, record)
        recorded = true
      },
    )
    await replace(path, result)
    if (recorded) await rm(pending)
    return result
  } catch (e) {
    if (!recorded) throw e
    if (e instanceof DeployRejected) {
      await rm(pending)
      throw e
    }
    throw Error(
      (e instanceof Error ? e.message : "Deploy failed") +
        ". The deploy may have been applied. Run teleffect recover to check",
      { cause: e },
    )
  }
}

export async function recovery(root: string, target: string | Manager, stage: string) {
  const manager = connect(target)
  const { path, pending } = files(root, manager.appId)
  const record = await load(pending, decodePending)
  if (!record) return { status: "nothing-pending" as const }
  const ownership = await recover(manager, stage, record)
  if (ownership) await replace(path, ownership)
  await rm(pending)
  return ownership
    ? { status: "applied" as const, ownership }
    : { status: "not-applied" as const, revision: record.revision }
}
