import { resolve, extname, sep } from "node:path"
import { stat } from "node:fs/promises"
export const base = "https://clynderl.github.io/teleffect/"
export async function local(page) {
  const root = resolve(".output/public")
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    if (!url.href.startsWith(base)) return route.abort()
    let file = resolve(root, url.pathname.slice("/teleffect/".length))
    if (file !== root && !file.startsWith(root + sep)) return route.abort()
    if (!extname(file)) file += "/index.html"
    if (!(await stat(file).catch(() => null)))
      return route.fulfill({ status: 404, body: "missing" })
    return route.fulfill({ path: file })
  })
}
