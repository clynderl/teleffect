import { test, expect } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { base, local } from "../scripts/preview.mjs"
const pages = JSON.parse(await readFile(".data/pages.json", "utf8"))
const issues = new WeakMap()
test.beforeEach(async ({ page }) => {
  issues.set(page, [])
  page.on("pageerror", (e) => issues.get(page).push(e.message))
  page.on("console", (m) => {
    if (m.type() === "error" || /hydration/i.test(m.text())) issues.get(page).push(m.text())
  })
  page.on("response", (r) => {
    if (r.status() >= 400) issues.get(page).push(r.url())
  })
  if (!process.env.LIVE_PAGES) await local(page)
})
test.afterEach(async ({ page }) => expect(issues.get(page)).toEqual([]))
test("all three programs execute in the browser and reset", async ({ page }) => {
  await page.goto(base)
  const replies = page.locator(".incoming")
  await page.getByLabel("Message", { exact: true }).fill("Hi")
  await page.getByLabel("Send message").click()
  await expect(replies).toHaveCount(2)
  await expect(replies.last()).toContainText("Hello from Teleffect!")
  await page.getByLabel("Reset preview").click()
  await expect(replies).toHaveCount(1)
  for (const [tab, button, result] of [
    ["Mini App RPC", "Call endpoint", "Alex"],
    ["Background task", "Run task", "Time for a break"],
  ]) {
    await page.getByRole("button", { name: tab }).click()
    await page.getByRole("button", { name: button }).click()
    await expect(replies).toHaveCount(2)
    await expect(replies.last()).toContainText(result)
  }
  await page.getByLabel("Copy code").click()
  await expect(page.getByLabel("Copied")).toHaveCount(1)
})
test("documentation navigation, keyboard search, links, theme persistence", async ({ page }) => {
  await page.goto(base)
  await page.getByText("Get started", { exact: true }).click()
  await expect(page.locator("h1")).toHaveText("Installation")
  await page.locator(".copy-text").first().click()
  await expect(page.locator(".copy-text").first()).toHaveText("Copied")
  await page.keyboard.press("Control+k")
  await page.getByLabel("Search terms").fill("recover an interrupted")
  await page.keyboard.press("Enter")
  await expect(page.locator("h1")).toHaveText("Deployment and recovery")
  await expect(page).toHaveURL(/deployment.*#recover-an-interrupted-deploy/)
  await page.getByLabel("Toggle theme").click()
  await page.reload()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light")
  await page.getByText("Examples", { exact: true }).first().click()
  await expect(page.locator("h1")).toHaveText("Examples")
  for (const project of ["playground", "button-poll", "private-notes"]) {
    await expect(
      page.locator(
        '.projects a[href="https://github.com/clynderl/teleffect/tree/main/examples/' +
          project +
          '"]',
      ),
    ).toHaveCount(1)
  }
})
test("mobile layout, menu and docs drawer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 820 })
  await page.goto(base)
  await page.getByRole("button", { name: "Navigation" }).click()
  await page.getByText("Docs", { exact: true }).first().click()
  await page.getByRole("button", { name: "Documentation" }).click()
  await page.getByRole("link", { name: "API reference" }).click()
  await expect(page.locator("h1")).toHaveText("API reference")
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
})
test("prerendered articles have usable anchors and internal links", async ({ page }) => {
  test.setTimeout(90000)
  for (const article of pages) {
    await page.goto(base + article.path.slice(1) + "/")
    await expect(page.locator("h1")).toHaveText(article.title)
    for (const { id } of article.headings) await expect(page.locator("#" + id)).toHaveCount(1)
    const urls = await page.locator(".prose a").evaluateAll((nodes) => nodes.map((a) => a.href))
    for (const url of urls.filter((link) => link.includes("clynderl.github.io"))) {
      expect(url).toMatch(/^https:\/\/clynderl.github.io\/teleffect\//)
      const path = new URL(url).pathname.replace(/^\/teleffect/, "").replace(/\/$/, "")
      expect(["/examples", "/changelog", ...pages.map((p) => p.path)]).toContain(path)
    }
  }
})

test("the homepage, changelog and installation commands identify the same release", async ({
  page,
}) => {
  const { version } = JSON.parse(await readFile("../package.json", "utf8"))
  await page.goto(base)
  await expect(page.locator(".release")).toContainText("v" + version)
  await page.locator(".release").click()
  await expect(page.locator("h2").first()).toHaveText("v" + version)
  await expect(
    page.locator('a[href="https://github.com/clynderl/teleffect/releases/tag/v' + version + '"]'),
  ).toHaveCount(1)
  for (const [slug, packages] of [
    ["installation", ["teleffect"]],
    ["react", ["teleffect"]],
    ["nuxt", ["teleffect", "teleffect-nuxt"]],
  ]) {
    await page.goto(base + "docs/" + slug + "/")
    const commands = page.locator(".prose pre").first()
    for (const name of packages) await expect(commands).toContainText(name + "@" + version)
    await expect(commands).not.toContainText(".tgz")
  }
})
