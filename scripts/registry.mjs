// Opt-in post-publish check. The release archives must be present in dist/.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"

const { version } = JSON.parse(await readFile("package.json", "utf8"))
const registry = "https://registry.npmjs.org/"
async function download(url) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw Error("Registry returned HTTP " + response.status + " for " + url)
  return response
}
for (const name of ["teleffect", "teleffect-nuxt"]) {
  const metadata = await (await download(registry + name)).json()
  assert.equal(metadata["dist-tags"].latest, version, name + " latest tag")
  const pkg = metadata.versions[version]
  assert.equal(pkg.name, name)
  assert.equal(pkg.version, version)
  assert.equal(pkg.license, "MIT")
  if (name === "teleffect-nuxt") assert.equal(pkg.peerDependencies.teleffect, "^" + version)
  const file = name + "-" + version + ".tgz"
  const local = await readFile("dist/" + file)
  assert.equal(pkg.dist.integrity, "sha512-" + createHash("sha512").update(local).digest("base64"))
  assert.equal(pkg.dist.tarball, registry + name + "/-/" + file)
  const remote = Buffer.from(await (await download(pkg.dist.tarball)).arrayBuffer())
  assert.ok(local.equals(remote), "Published archive differs from " + file)
  console.log(name + "@" + version, "latest, verified", remote.length, "bytes")
}
