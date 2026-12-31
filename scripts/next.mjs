// After pack:release, exercise the public React examples as an isolated Next.js consumer.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

const { chromium, expect } = createRequire(new URL("../website/package.json", import.meta.url))(
  "@playwright/test",
)
const { version } = JSON.parse(await readFile("package.json", "utf8"))
const archive = "teleffect-" + version + ".tgz"
const dir = await mkdtemp(join(tmpdir(), "teleffect-next-"))
const put = (name, body) => writeFile(join(dir, name), body)
const run = (cmd, ...args) =>
  execFileSync(cmd, args, {
    cwd: dir,
    stdio: "inherit",
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
  })

async function examples(article) {
  const md = await readFile("website/content/" + article + ".md", "utf8")
  const blocks = [...md.matchAll(/\x60{3}\w+\n([\s\S]*?)\x60{3}/g)].map(([, code]) => code)
  return (snippet) => {
    const block = blocks.find((code) => code.includes(snippet))
    assert.ok(block, "Missing " + article + " example containing " + snippet)
    return block
  }
}

async function build() {
  const react = await examples("react")
  const rpc = await examples("rpc")
  await copyFile("dist/" + archive, join(dir, archive))
  await put("package.json", JSON.stringify({ name: "mini-app", private: true, type: "module" }))
  run(
    "npm",
    "install",
    "--no-fund",
    "--no-audit",
    "--ignore-scripts",
    "--prefer-online",
    "./" + archive,
    "effect@4.2.3",
    "next@16.5.3",
    "react@19.3.1",
    "react-dom@19.3.1",
    "typescript@6.0.3",
    "@types/react@19.3.4",
    "@types/react-dom@19.3.0",
    "@types/node@24.19.5",
  )
  await mkdir(join(dir, "app"))
  await put("contracts.ts", rpc("export const Profile"))
  await put("next.config.mjs", react("// next.config.mjs"))
  await put("app/telegram.tsx", react("// app/telegram.tsx"))
  await put("app/page.tsx", react("// app/page.tsx"))
  await put("app/language.tsx", react("export function LanguageButton"))
  // Keep Next's beforeInteractive script loading and the documented lazy provider intact.
  const layout = react("// app/layout.tsx")
    .replace(/https:\/\/telegram\.org\/js\/telegram-web-app\.js[^"]*/, "/bridge.js")
    .replace("{children}</Telegram>", "{children}<LanguageButton /></Telegram>")
  assert.ok(layout.includes('src="/bridge.js"'))
  await put("app/layout.tsx", 'import { LanguageButton } from "./language"\n' + layout)
  run(process.execPath, "node_modules/next/dist/bin/next", "build")
}

async function verify(page) {
  const root = join(dir, "out")
  const html = await readFile(join(root, "index.html"), "utf8")
  assert.match(html, /<p>Loading profile…<\/p>/)
  assert.match(html, /<button[^>]*>Use English<\/button>/)
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error" || /hydration/i.test(message.text())) errors.push(message.text())
  })
  page.setDefaultTimeout(10000)
  const origin = "https://teleffect.invalid"
  const scripts = Promise.withResolvers()
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    const path = resolve(
      root,
      "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname),
    )
    if (url.origin !== origin || !path.startsWith(root + sep)) {
      errors.push(url.href)
      return route.abort()
    }
    if (route.request().resourceType() === "script") await scripts.promise
    if (url.pathname === "/bridge.js") {
      return route.fulfill({
        contentType: "application/javascript",
        body: [
          "window.calls = []",
          "window.Telegram = { WebApp: { Serverless: {",
          "  call(name, input, done) { window.calls.push({ name, input, done }) }",
          "} } }",
        ].join("\n"),
      })
    }
    if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 })
    return route.fulfill({ path })
  })
  const refresh = page.getByRole("button", { name: "Refresh" })
  const language = page.getByRole("button", { name: "Use English" })
  const heading = page.getByRole("heading")
  const alert = page.getByRole("main").getByRole("alert")
  // Capture the actual server-rendered node before Chromium can run any external script.
  let serverButton
  try {
    await page.goto(origin, { waitUntil: "commit" })
    await expect(page.getByText("Loading profile…")).toBeVisible()
    await expect(refresh).toBeEnabled()
    serverButton = await refresh.elementHandle()
  } finally {
    scripts.resolve()
  }
  const reply = async (index, error, value) => {
    await page.waitForFunction((i) => window.calls?.length > i, index)
    await page.evaluate(
      ([i, err, result]) => window.calls[i].done(err, result),
      [index, error, value],
    )
  }
  await expect(refresh).toBeDisabled()
  assert.ok(
    await refresh.evaluate((button, initial) => button === initial, serverButton),
    "Hydration replaced the server-rendered button",
  )
  await reply(0, null, { name: "Ada" })
  await expect(heading).toHaveText("Hello, Ada")
  await refresh.click()
  await expect(refresh).toBeDisabled()
  await expect(heading).toHaveText("Hello, Ada")
  await reply(1, { type: "ENDPOINT_ERROR", message: "Profile unavailable" })
  await expect(alert).toHaveText("Profile unavailable")
  await refresh.click()
  await reply(2, null, { name: "Grace" })
  await expect(heading).toHaveText("Hello, Grace")
  await expect(alert).toHaveCount(0)
  await language.click()
  await expect(language).toBeDisabled()
  await reply(3, null, { saved: true })
  await expect(page.getByText("Language saved.")).toBeVisible()
  await expect(language).toBeEnabled()
  assert.deepEqual(
    await page.evaluate(() => window.calls.map(({ name, input }) => [name, input])),
    [
      ["getProfile", {}],
      ["getProfile", {}],
      ["getProfile", {}],
      ["saveLanguage", { language: "en" }],
    ],
  )
  assert.deepEqual(errors, [])
}

try {
  await build()
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    await verify(await browser.newPage())
  } finally {
    await browser.close()
  }
  console.log("Next.js static export, hydration and React RPC passed for " + archive)
} finally {
  await rm(dir, { recursive: true, force: true })
}
