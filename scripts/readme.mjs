// Run the README as a separate project using only the consumer's installed dependencies.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

export async function checkReadme(consumer) {
  const root = join(consumer, "reminder-bot")
  const markdown = await readFile("README.md", "utf8")
  const blocks = [...markdown.matchAll(/\x60{3}(ts|json|js)\n([\s\S]*?)\x60{3}/g)]
  const get = (label) => {
    const hits = blocks.filter(
      ([, lang, body]) => lang === label || body.startsWith("// " + label + "\n"),
    )
    assert.equal(hits.length, 1, "Missing or ambiguous README example: " + label)
    return hits[0][2]
  }
  const put = (file, body) => writeFile(join(root, file), body)
  const run = (exe, ...args) => execFileSync(exe, args, { cwd: root, stdio: "inherit" })
  const bin = (name, ...args) => run(join(consumer, "node_modules/.bin", name), ...args)
  for (const dir of ["src/handlers", "src/tasks", "src/endpoints", "client"]) {
    await mkdir(join(root, dir), { recursive: true })
  }
  await put("tsconfig.json", get("json"))
  await put("src/schema.ts", "export {}\n")
  await put("src/contracts.ts", get("src/contracts.ts"))
  for (const file of ["src/handlers/message.ts", "src/tasks/remind.ts"]) await put(file, get(file))
  await put("check.mjs", get("js"))
  bin("tsc")
  bin("teleffect", "check")
  bin("teleffect", "build")
  run(process.execPath, "--experimental-vm-modules", "check.mjs")

  const shared = get("src/contracts.ts") + "\n" + get("Append to src/contracts.ts")
  await put("src/contracts.ts", shared)
  await put("src/endpoints/getProfile.ts", get("src/endpoints/getProfile.ts"))
  bin("tsc")
  await put("client/contracts.ts", shared)
  await put(
    "client/main.ts",
    `
    declare const Telegram: { WebApp: { Serverless: import("teleffect/rpc").Transport } }
    ${get("Mini App client")}
    export { profile }
  `,
  )
  bin(
    "tsc",
    "--target",
    "ES2025",
    "--module",
    "NodeNext",
    "--strict",
    "--skipLibCheck",
    "--ignoreConfig",
    "client/main.ts",
  )
  await put(
    "profile.mjs",
    `
    import assert from "node:assert/strict"
    import { compile } from "teleffect/compiler"
    import { sandbox } from "teleffect/testing"
    const { sources } = await compile(".")
    const app = sandbox(sources, {sdk:{api:{},tasks:{},EndpointError:Error}})
    const ctx = { initData:{ user:{id:42,first_name:"Ada"} } }
    globalThis.Telegram = {WebApp:{Serverless:{
      call(name, body, callback) {
        app.invoke("endpoints/" + name, body, ctx).then(value=>callback(null,value),callback)
      }
    }}}
    const {profile} = await import("./client/main.js")
    assert.equal(profile.name,"Ada")
  `,
  )
  run(process.execPath, "--experimental-vm-modules", "profile.mjs")
  console.log("README reminder and Mini App round trip verified")
}
