// Opt-in only. The SDK and data services behind runFunction are real.
import { isDeepStrictEqual } from "node:util"
import { createRequire } from "node:module"
import { telegram } from "../packages/deploy/dist/index.js"
import { compile } from "../packages/compiler/dist/index.js"

const token = process.env.TGCLOUD_TOKEN
if (
  !token ||
  !/^app\d+:[^:\s]+$/.test(token) ||
  token.split(":")[0] !== process.env.TELEFFECT_TEST_APP ||
  process.env.TELEFFECT_TEST_APP === process.env.TELEFFECT_PRODUCTION_APP
)
  throw Error("Set the isolated test app identifier and its CLI token")
if (process.env.TG_CLOUD_API_URL || process.env.TGCLOUD_BETA || process.env.TGCLOUD_DEBUG)
  throw Error("Use the standard Telegram host with debug logging disabled")

const require = createRequire(new URL("../packages/cli/package.json", import.meta.url))
// Use the pinned CLI transport for structured assertions without parsing terminal output.
const { runFunction } = await import(require.resolve("@tgcloud/cli/src/api/endpoints.js"))
const artifact = await compile("examples/playground")
const modules = Object.fromEntries(
  Object.entries(artifact.sources).map(([k, v]) => [k.slice(0, -3), v]),
)
const cases = [
  ["tasks/health", { version: 1 }, {}, { ok: true, answer: 42 }],
  ["tasks/inspectSdk", { version: 1 }, {}, { bot: true, storage: true, queue: true }],
  [
    "endpoints/getProfile",
    { id: 99 },
    { initData: { user: { id: 17, first_name: "Test" } } },
    { id: 17, firstName: "Test" },
  ],
]
for (const [name, input, ctx, expected] of cases) {
  const response = await runFunction(token, name, modules, input, ctx).catch(() => {
    throw Error(name + " failed on Telegram")
  })
  // Do not print remote data on mismatch.
  if (!isDeepStrictEqual(response.result, expected))
    throw Error(name + " returned an unexpected result")
  console.log(name, "passed", Math.round(response.time * 1000), "ms")
}

// Decode both read-only management responses without logging the bot's data.
await telegram(token).status()
console.log("Webhook and queue diagnostics passed")
