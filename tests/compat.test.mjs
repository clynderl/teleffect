import test from "node:test"
import assert from "node:assert/strict"
import { build } from "esbuild"
import { sandbox } from "../packages/testing/dist/index.js"
const missingTimer = /setTimeout is not defined/
const missingSignal = /AbortController is not defined/
const cases = {
  probe: {
    sync: 3,
    layer: "Hello Pavel",
    schema: { name: "Pavel" },
    schemaInvalid: /Expected string/,
    promise: 7,
    rejectedPromise: /oops/,
    promiseWithSignal: missingSignal,
    yield: 42,
    concurrency: [1, 2],
    child: 42,
    deferredQueue: [4, 5],
    scoped: 3,
    clock: BigInt,
    sleep: missingTimer,
    timeout: missingTimer,
    log: undefined,
    longLoop: 10000,
    customScheduler: 123,
  },
  "extra-probe": { immediate: 3, delayed: missingTimer, stream: [1, 2, 3], span: 42 },
  "http-probe": { http: missingSignal },
}
for (const [file, probes] of Object.entries(cases)) {
  const { outputFiles } = await build({
    entryPoints: ["tests/probes/" + file + ".ts"],
    write: false,
    bundle: true,
    platform: "neutral",
    format: "esm",
    target: "es2025",
    minify: true,
  })
  for (const [key, expected] of Object.entries(probes)) {
    test("V8 / " + key, { timeout: 3000 }, async () => {
      const { run } = await sandbox({ "probe.js": outputFiles[0].text }).load("probe.js")
      if (expected instanceof RegExp) await assert.rejects(async () => run(key), expected)
      else if (expected === BigInt) assert.ok(BigInt(await run(key)) > 0n)
      else assert.deepEqual(structuredClone(await run(key)), expected)
    })
  }
}
