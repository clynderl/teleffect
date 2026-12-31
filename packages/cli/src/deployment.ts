import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import type { Artifact } from "@teleffect/compiler"
import { telegram, plan, apply, type Ownership } from "@teleffect/deploy"

export async function deployment(
  root: string,
  artifact: Artifact,
  token: string,
  stage: string,
  review?: string,
  allowRemovals = false,
) {
  const manager = telegram(token)
  const dir = join(root, ".teleffect", "ownership")
  const path = join(dir, manager.appId + ".json")
  const owned: Ownership | undefined = await readFile(path, "utf8")
    .then((s) => JSON.parse(s))
    .catch((e) => {
      if (e.code !== "ENOENT") throw e
    })
  if (!review) return plan(manager, stage, artifact, owned)
  await mkdir(dir, { recursive: true })
  const result = await apply(manager, stage, artifact, owned, review, allowRemovals)
  const temp = path + "." + randomUUID()
  await writeFile(temp, JSON.stringify(result, null, 2), { mode: 0o600, flag: "wx" })
  await rename(temp, path)
  return result
}
