import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, copyFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"

process.chdir(fileURLToPath(new URL("../", import.meta.url)))
const root = JSON.parse(await readFile("package.json", "utf8"))
const stage = await mkdtemp(join(tmpdir(), "teleffect-pack-"))
const destination = resolve("dist")
const entries = {
  ".": "runtime/index",
  "./native": "runtime/native",
  "./rpc": "rpc/index",
  "./sdk": "runtime/sdk",
  "./router": "runtime/router",
  "./workflow": "runtime/workflow",
  "./telemetry": "runtime/telemetry",
  "./testing": "testing/index",
  "./testing/storage": "testing/storage",
  "./compiler": "compiler/index",
  "./deploy": "deploy/index",
  "./vue": "vue/index",
  "./alchemy": "alchemy/index",
}
const dependencies = {}
const exports = Object.fromEntries(
  Object.entries(entries).map(([key, value]) => [
    key,
    { types: "./" + value + ".d.ts", import: "./" + value + ".js" },
  ]),
)
exports["./sdk-types"] = { types: "./sdk-types.d.ts" }
exports["./package.json"] = "./package.json"
try {
  for (const dir of ["runtime", "rpc", "compiler", "deploy", "cli", "testing", "vue", "alchemy"]) {
    const folder = join("packages", dir)
    const pkg = JSON.parse(await readFile(join(folder, "package.json"), "utf8"))
    if (pkg.version !== root.version) throw Error("Version mismatch: " + dir)
    for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
      if (!name.startsWith("@teleffect/") && name !== "effect") dependencies[name] = version
    }
    await mkdir(join(stage, dir))
    // Enumerate current sources so stale compiled modules never enter the tarball.
    for (const name of await readdir(join(folder, "src"))) {
      if (!name.endsWith(".ts") || name.endsWith(".d.ts")) continue
      for (const ext of [".js", ".d.ts"]) {
        const file = name.slice(0, -3) + ext
        const raw = await readFile(join(folder, "dist", file), "utf8")
        const text = raw.replace(
          /(["'])@teleffect\/([\w-]+)(?:\/([\w-]+))?\1/g,
          (_, q, pkg, path) => q + "../" + pkg + "/" + (path ?? "index") + ".js" + q,
        )
        if (text.includes("@teleffect/") && /(?:from |import\()["']@teleffect/.test(text))
          throw Error("Unresolved workspace import: " + file)
        await writeFile(join(stage, dir, file), text, {
          mode: dir === "cli" && file === "index.js" ? 0o755 : 0o644,
        })
      }
    }
  }
  await writeFile(
    join(stage, "sdk-types.d.ts"),
    '/// <reference types="@grammyjs/tgcloud/sdk" />\nexport {}\n',
  )
  await copyFile("README.md", join(stage, "README.md"))
  await copyFile("LICENSE", join(stage, "LICENSE"))
  const pkg = {
    name: "teleffect",
    license: root.license,
    keywords: ["telegram", "serverless", "effect", "typescript", "bot", "mini-app"],
    bugs: { url: "https://github.com/clynderl/teleffect/issues" },
    version: root.version,
    type: "module",
    description: "Effect-first TypeScript framework for Telegram Serverless",
    engines: root.engines,
    homepage: "https://clynderl.github.io/teleffect/",
    repository: { type: "git", url: "git+https://github.com/clynderl/teleffect.git" },
    bin: { teleffect: "./cli/index.js" },
    exports,
    types: "./runtime/index.d.ts",
    dependencies,
    peerDependencies: { effect: "~4.2.3", alchemy: "2.0.0-beta.88", vue: "^3.5.0" },
    peerDependenciesMeta: { alchemy: { optional: true }, vue: { optional: true } },
  }
  await writeFile(join(stage, "package.json"), JSON.stringify(pkg, null, 2) + "\n")
  await mkdir(destination, { recursive: true })
  const [packed] = JSON.parse(
    execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", destination], {
      cwd: stage,
      encoding: "utf8",
    }),
  )
  const path = join(destination, packed.filename)
  const checksum = createHash("sha256")
    .update(await readFile(path))
    .digest("hex")
  await writeFile(path + ".sha256", checksum + "  " + packed.filename + "\n")
  console.log(packed.files.length, "files", packed.size, "bytes", path)
} finally {
  await rm(stage, { recursive: true, force: true })
}
