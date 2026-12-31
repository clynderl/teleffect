import { createRequire } from "node:module"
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
  "./react": "react/index",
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
  for (const dir of [
    "runtime",
    "rpc",
    "compiler",
    "deploy",
    "cli",
    "testing",
    "vue",
    "react",
    "alchemy",
  ]) {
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
          /(\bfrom\s+|\bimport\s*\(?\s*)(["'])@teleffect\/([\w-]+)(?:\/([\w-]+))?\2/g,
          (_, prefix, q, pkg, path) =>
            prefix + q + "../" + pkg + "/" + (path ?? "index") + ".js" + q,
        )
        if (text.includes("@teleffect/") && /(?:from |import\()["']@teleffect/.test(text))
          throw Error("Unresolved workspace import: " + file)
        await writeFile(join(stage, dir, file), text, {
          mode: dir === "cli" && file === "index.js" ? 0o755 : 0o644,
        })
      }
    }
  }
  // Only the MIT ambient declarations are used. Leave grammY's separate bundler in devDependencies.
  const require = createRequire(new URL("../packages/runtime/package.json", import.meta.url))
  const grammy = resolve(require.resolve("@grammyjs/tgcloud"), "../..")
  const upstream = JSON.parse(await readFile(join(grammy, "package.json"), "utf8"))
  if (upstream.name !== "@grammyjs/tgcloud" || upstream.license !== "MIT")
    throw Error("Review the upstream SDK declarations before packaging")
  await copyFile(join(grammy, "types/sdk.d.ts"), join(stage, "sdk-types.d.ts"))
  await writeFile(
    join(stage, "THIRD-PARTY-NOTICES.txt"),
    "sdk-types.d.ts from " +
      upstream.name +
      "@" +
      upstream.version +
      " (MIT)\n\n" +
      (await readFile(join(grammy, "LICENSE"), "utf8")),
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
    peerDependencies: {
      react: "^19.0.0",
      effect: "~4.2.3",
      alchemy: "2.0.0-beta.88",
      vue: "^3.5.0",
    },
    peerDependenciesMeta: {
      react: { optional: true },
      alchemy: { optional: true },
      vue: { optional: true },
    },
  }
  await pack(stage, pkg)
  const nuxt = join(stage, "nuxt")
  await mkdir(join(nuxt, "dist"), { recursive: true })
  const module = JSON.parse(await readFile("packages/nuxt/package.json", "utf8"))
  if (module.version !== root.version)
    throw Error("The Nuxt module must target the current core version")
  for (const file of ["dist/index.js", "dist/index.d.ts", "README.md"])
    await copyFile(join("packages/nuxt", file), join(nuxt, file))
  await copyFile("LICENSE", join(nuxt, "LICENSE"))
  await pack(nuxt, {
    name: module.name,
    version: module.version,
    type: "module",
    description: module.description,
    license: root.license,
    homepage: pkg.homepage + "docs/nuxt/",
    bugs: pkg.bugs,
    engines: root.engines,
    repository: { ...pkg.repository, directory: "packages/nuxt" },
    exports: module.exports,
    types: module.types,
    dependencies: module.dependencies,
    // Only the distribution has a public teleffect package. Avoid a registry dependency on our own unpublished version.
    peerDependencies: { ...module.peerDependencies, teleffect: "^" + root.version },
  })
} finally {
  await rm(stage, { recursive: true, force: true })
}

async function pack(stage, pkg) {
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
}
