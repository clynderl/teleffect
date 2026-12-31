import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { compile, emit } from "../packages/compiler/dist/index.js"
import { collect, servingConfig } from "../packages/compiler/dist/static.js"
import { compareStatic } from "../packages/deploy/dist/static.js"

const options = (extra) => ({ source: "dist", ...extra })

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "teleffect-hosting-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, "dist/assets"), { recursive: true })
  const put = (file, body) => writeFile(join(root, file), body)
  await put("dist/index.html", "<main></main>")
  await put("dist/assets/app.e37f.js", "export {}")
  return { root, put }
}

test("hosting normalizes Telegram defaults and preserves the order of serving rules", async (t) => {
  const { root, put } = await fixture(t)
  assert.deepEqual(servingConfig(options()), {
    spa: false,
    immutable: [],
    headers: [],
    redirects: [],
  })
  const config = options({
    spa: true,
    immutable: ["/fonts/*", "/assets/*"],
    headers: [
      { path: "/*", set: { "Referrer-Policy": "no-referrer" } },
      { path: "/index.html", set: { "X-Robots-Tag": null } },
    ],
    redirects: [
      { from: "/old", to: "/new?x=1#intro" },
      { from: "/old/*", to: "https://example.org/help", status: 307 },
    ],
  })
  await mkdir(join(root, "src/tasks"), { recursive: true })
  await put("src/schema.ts", "export {}")
  await put("src/tasks/start.ts", "export default () => 1")
  await put("teleffect.json", JSON.stringify({ static: config }))
  const artifact = await compile(root)
  const expected = {
    spa: true,
    immutable: ["/assets/*", "/fonts/*"],
    headers: config.headers,
    redirects: [{ ...config.redirects[0], status: 301 }, config.redirects[1]],
  }
  assert.deepEqual(artifact.site.config, expected)
  const output = await emit(root, artifact)
  const native = JSON.parse(await readFile(join(output, "tgcloud.jsonc"), "utf8"))
  assert.deepEqual(native.static, { ...expected, source: "web" })
  const unchanged = { hash: "deployed", manifest: artifact.site.manifest, config: expected }
  assert.equal(compareStatic(artifact, unchanged).configChanged, false)
  const redirected = { ...expected, redirects: expected.redirects.toReversed() }
  assert.equal(compareStatic(artifact, { ...unchanged, config: redirected }).configChanged, true)
  artifact.site.config.headers[0].set["Referrer-Policy"] = "origin"
  assert.equal(artifact.config.static.headers[0].set["Referrer-Policy"], "no-referrer")
  await assert.rejects(emit(root, artifact), /Invalid static manifest/)
})

test("immutable patterns cannot cover HTML, including nested pages", async (t) => {
  const { root, put } = await fixture(t)
  for (const pattern of ["/", "/*", "/index.html", "/app.HTML", "/page.htm"]) {
    assert.throws(() => servingConfig(options({ immutable: [pattern] })), /HTML/)
  }
  await mkdir(join(root, "dist/assets/pages"))
  await put("dist/assets/pages/help.HTML", "<main>help</main>")
  await assert.rejects(collect(root, options({ immutable: ["/assets/*"] })), /HTML/)
  await collect(root, options({ immutable: ["/asset/*", "/assets/app.e37f.js"] }))
})

test("serving rules reject unknown fields, wildcard misuse and oversized lists", () => {
  for (const opts of [
    { unexpected: true },
    { spa: "yes" },
    { source: " " },
    { headers: null },
    { immutable: {} },
    { redirects: [null] },
    { headers: [{ path: "/*", set: {}, extra: 1 }] },
    { redirects: [{ from: "/a", to: "/b", rewrite: true }] },
    { immutable: ["/assets/*", "/assets/*"] },
    { immutable: Array.from({ length: 51 }, (_, i) => "/a" + i) },
    { headers: Array(51).fill({ path: "/a", set: {} }) },
    { redirects: Array(51).fill({ from: "/a", to: "/b" }) },
  ])
    assert.throws(() => servingConfig(options(opts)))
  for (const path of [
    "",
    1,
    "relative",
    "/a*",
    "/x*.js",
    "/a/*/b",
    "/a/**",
    "/a/*/*",
    "//host",
    "/x/../b",
    "/a\\b",
    "/x\n",
    "/a?query",
    "/x#hash",
    "/a/%2f",
  ]) {
    assert.throws(() => servingConfig(options({ immutable: [path] })), /pattern/)
    assert.throws(() => servingConfig(options({ headers: [{ path, set: {} }] })), /pattern/)
    assert.throws(
      () => servingConfig(options({ redirects: [{ from: path, to: "/ok" }] })),
      /pattern/,
    )
  }
})

test("response headers reject restricted names and control characters", () => {
  const build = (set) => servingConfig(options({ headers: [{ path: "/*", set }] }))
  for (const key of [
    "Content-Type",
    "CONTENT-LENGTH",
    "Location",
    "Set-Cookie",
    "Vary",
    "ETag",
    "X-Content-Type-Options",
    "Transfer-Encoding",
    "Bad:Name",
    "A B",
    "X-Name\n",
  ]) {
    assert.throws(() => build({ [key]: null }), /header/)
  }
  for (const value of [true, 0, "abc\r\nLocation: x", "bad\u0000", "bad\u007f", "a".repeat(1025)]) {
    assert.throws(() => build({ "X-Test": value }), /value/)
  }
  for (const value of [
    null,
    [],
    { "X-Test": "ok", "x-test": null },
    Object.fromEntries(Array.from({ length: 21 }, (_, i) => ["X-" + i, "ok"])),
  ]) {
    assert.throws(() => build(value), /header/)
  }
  build({ "X-Test": "a".repeat(1024) })
})

test("redirects require a fixed local path or HTTPS destination", () => {
  const build = (to, status) =>
    servingConfig(options({ redirects: [{ from: "/old", to, status }] }))
  for (const to of [
    null,
    "",
    "next",
    "//external.test",
    "/\\external.test",
    "/%2fexternal.test",
    "/x%0D%0A",
    "\n/a",
    "http://example.org",
    "https://",
    "https:///example.org",
    "https://name:secret@example.org",
    "javascript:void(0)",
  ]) {
    assert.throws(() => build(to), /redirect/)
  }
  for (const status of [null, "301", 200, 303, 400])
    assert.throws(() => build("/", status), /redirect/)
  for (const status of [301, 302, 307, 308]) build("/help", status)
})
