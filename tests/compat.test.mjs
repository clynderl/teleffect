import test from "node:test"
import assert from "node:assert/strict"
import { rolldown } from "rolldown"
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
  const build = await rolldown({
    input: "tests/probes/" + file + ".ts",
    platform: "neutral",
    transform: { target: "es2025" },
  })
  let code
  try {
    const { output } = await build.generate({ format: "esm", minify: true })
    assert.equal(output.length, 1)
    code = output[0].code
  } finally {
    await build.close()
  }
  for (const [key, expected] of Object.entries(probes)) {
    test("V8 / " + key, { timeout: 3000 }, async () => {
      const { run } = await sandbox({ "probe.js": code }).load("probe.js")
      if (expected instanceof RegExp) await assert.rejects(async () => run(key), expected)
      else if (expected === BigInt) assert.ok(BigInt(await run(key)) > 0n)
      else assert.deepEqual(structuredClone(await run(key)), expected)
    })
  }
}
