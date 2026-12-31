import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { createRequire } from "node:module"
import { mkdtemp, mkdir, realpath, symlink, rm, writeFile, readFile, cp } from "node:fs/promises"
import { join, extname } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import teleffect from "../packages/nuxt/dist/index.js"

const require = createRequire(new URL("../packages/nuxt/package.json", import.meta.url))
const { loadNuxt } = await import(pathToFileURL(require.resolve("@nuxt/kit")))
const sdk = "https://telegram.org/js/telegram-web-app.js"

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "teleffect-nuxt-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ name: "nuxt-consumer", private: true, type: "module" }),
  )
  const modules = join(root, "node_modules")
  await mkdir(join(modules, "@nuxt"), { recursive: true })
  // Exercise the package entry and its public subpath imports with real pnpm peers.
  for (const name of ["nuxt", "vue", "@nuxt/kit", "effect"]) {
    const path = await realpath(
      name === "effect" ? "node_modules/effect" : join("packages/nuxt/node_modules", name),
    )
    await symlink(path, join(modules, name), "junction")
  }
  if (process.env.TELEFFECT_NUXT_E2E === "1") {
    const { version } = JSON.parse(await readFile("package.json", "utf8"))
    for (const name of ["teleffect", "teleffect-nuxt"]) {
      const dest = join(modules, name)
      await mkdir(dest)
      await promisify(execFile)("tar", [
        "-xzf",
        "dist/" + name + "-" + version + ".tgz",
        "--strip-components=1",
        "-C",
        dest,
      ])
      const pkg = JSON.parse(await readFile(join(dest, "package.json"), "utf8"))
      assert.equal(pkg.name, name)
      assert.equal(pkg.version, version)
      assert.equal(pkg.license, "MIT")
      assert.equal(pkg.private, undefined)
      if (name === "teleffect-nuxt") {
        assert.equal(pkg.peerDependencies.teleffect, "^" + version)
        assert.equal(pkg.peerDependenciesMeta, undefined)
      }
      assert.match(await readFile(join(dest, "LICENSE"), "utf8"), /MIT License/)
    }
  } else
    for (const entry of ["package.json", "dist"]) {
      await cp(join("packages/nuxt", entry), join(modules, "teleffect-nuxt", entry), {
        recursive: true,
      })
    }
  await mkdir(join(root, "app"))
  await writeFile(join(root, "app/app.vue"), "<template><p>test</p></template>")
  return root
}

async function setup(t, options = {}, script = []) {
  const rootDir = await fixture(t)
  const nuxt = await loadNuxt({
    cwd: rootDir,
    dev: false,
    overrides: {
      modules: ["teleffect-nuxt"],
      teleffect: options,
      app: { head: { script } },
      devtools: { enabled: false },
      telemetry: false,
      compatibilityDate: "2026-09-01",
    },
  })
  t.after(() => nuxt.close())
  const imports = []
  await nuxt.callHook("imports:extend", imports)
  const hooks = imports.filter((entry) => entry.from === "teleffect/vue").map((entry) => entry.name)
  const plugins = nuxt.options.plugins.filter((p) => p.src?.endsWith("/teleffect.client.mjs"))
  const scripts = nuxt.options.app.head.script.filter((tag) => tag.src?.startsWith(sdk))
  return { hooks, plugins, scripts }
}

test("Nuxt 4 installs a client-only transport and three auto-imports without opting into a remote script", async (t) => {
  assert.equal((await teleffect.getMeta()).configKey, "teleffect")
  const { hooks, plugins, scripts } = await setup(t)
  assert.deepEqual(hooks.sort(), [
    "provideTelegramTransport",
    "useTelegramMutation",
    "useTelegramQuery",
  ])
  assert.equal(plugins.length, 1)
  assert.equal(plugins[0].mode, "client")
  assert.equal(scripts.length, 0)
})
test("Nuxt respects manual imports and an existing Telegram SDK script", async (t) => {
  const { hooks, plugins, scripts } = await setup(t, { autoImports: false, sdk: true }, [
    { src: sdk + "?custom" },
  ])
  assert.deepEqual(hooks, [])
  assert.equal(plugins.length, 1)
  assert.deepEqual(
    scripts.map((tag) => tag.src),
    [sdk + "?custom"],
  )
})

if (process.env.TELEFFECT_NUXT_E2E === "1")
  test(
    "prerender, hydrate, then call a query and mutation through the mock SDK",
    { timeout: 120000 },
    async (t) => {
      const root = await fixture(t)
      await writeFile(
        join(root, "nuxt.config.ts"),
        `export default defineNuxtConfig({
   modules:["teleffect-nuxt"],
   teleffect:{sdk:true, timeoutMs:100},
   devtools:{enabled:false},telemetry:false,
   compatibilityDate:"2026-09-01",ssr:true
 })`,
      )
      await writeFile(
        join(root, "app/app.vue"),
        `<script setup lang="ts">
 import {contract} from 'teleffect/rpc'
 import * as Schema from 'effect/Schema'
 const profile=contract('getProfile',Schema.Struct({}),Schema.String)
 const rename=contract('rename',Schema.Struct({name:Schema.String}),Schema.String)
 const {data,error,refetch}=useTelegramQuery(profile,{})
 const {mutate,data:saved}=useTelegramMutation(rename)
 if (false) {
   // @ts-expect-error Auto-imports must preserve the schema input type.
   void mutate({name:42})
 }
 </script>
 <template>
   <p>{{ data ?? error?._tag ?? 'Pending' }}</p>
   <button @click="refetch()">Retry</button>
   <button @click="mutate({name:'Ada'})">Save</button>
   <output>{{ saved }}</output>
 </template>`,
      )
      await cp("website/tsconfig.json", join(root, "tsconfig.json"))
      for (const name of ["typescript", "vue-tsc", "vue-router"])
        await symlink(
          await realpath("website/node_modules/" + name),
          join(root, "node_modules", name),
          "junction",
        )
      const nuxtCli = join(root, "node_modules/nuxt/bin/nuxt.mjs")
      try {
        for (const command of ["typecheck", "generate"])
          await promisify(execFile)(process.execPath, [nuxtCli, command], {
            cwd: root,
            env: {
              ...process.env,
              NUXT_APP_BASE_URL: "/",
              NUXT_TELEMETRY_DISABLED: "1",
              CI: "true",
            },
            timeout: 90000,
          })
      } catch (error) {
        throw Error([error.stdout, error.stderr, error.message].join("\n"))
      }
      const dist = join(root, ".output/public")
      const html = await readFile(join(dist, "index.html"), "utf8")
      assert.match(html, /<p>Pending<\/p>/)
      assert.equal(html.split(sdk).length, 2)
      const { chromium } = createRequire(new URL("../website/package.json", import.meta.url))(
        "@playwright/test",
      )
      const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
      t.after(() => browser.close())
      const page = await browser.newPage()
      const failures = []
      page.on("pageerror", (e) => failures.push(e.message))
      page.on("console", (m) => {
        if (m.type() === "error" || /hydration/i.test(m.text())) failures.push(m.text())
      })
      const origin = "https://mini.example"
      const types = {
        ".js": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".html": "text/html",
      }
      await page.route("**/*", async (route) => {
        const uri = new URL(route.request().url())
        if (uri.origin + uri.pathname === sdk)
          return route.fulfill({
            contentType: "text/javascript",
            body: "window.Telegram={WebApp:{}}",
          })
        if (uri.origin !== origin) return route.abort()
        const name = uri.pathname === "/" ? "/index.html" : uri.pathname
        const body = await readFile(join(dist, name)).catch(() => null)
        if (!body) return route.fulfill({ status: 404 })
        return route.fulfill({
          contentType: types[extname(name)] || "application/octet-stream",
          body,
        })
      })
      await page.goto(origin + "/")
      // Install a native transport after mount. The initial call must fail safely.
      await page.getByText("TransportError", { exact: true }).waitFor({ timeout: 5000 })
      await page.evaluate(() => {
        window.calls = []
        window.Telegram.WebApp.Serverless = {
          call(name, input, done) {
            if (this !== window.Telegram.WebApp.Serverless) throw Error("unbound call")
            window.calls.push({ name, input })
            if (window.calls.length === 1) return
            done(null, name === "rename" ? input.name : "Sam")
          },
        }
      })
      await page.getByText("Retry").click()
      await page.getByText("RpcTimeout", { exact: true }).waitFor({ timeout: 5000 })
      await page.getByText("Retry").click()
      await page.getByText("Sam", { exact: true }).waitFor({ timeout: 5000 })
      await page.getByText("Save").click()
      await page.getByText("Ada", { exact: true }).waitFor({ timeout: 5000 })
      assert.deepEqual(await page.evaluate(() => window.calls), [
        { name: "getProfile", input: {} },
        { name: "getProfile", input: {} },
        { name: "rename", input: { name: "Ada" } },
      ])
      assert.deepEqual(failures, [])
    },
  )
