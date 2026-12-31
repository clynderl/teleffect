import { test } from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { Effect } from "effect"
import { Deployment, providers } from "../packages/alchemy/dist/index.js"
import { plan } from "../packages/deploy/dist/index.js"

const require = createRequire(new URL("../packages/alchemy/package.json", import.meta.url))
const { Stage } = await import(require.resolve("alchemy/Stage"))

test("Alchemy layer reconciles one reviewed batch, retains the bot and rejects drift", async () => {
  const remote = { revision: 0, canonical_modules: {}, schedules: {} }
  let writes = 0
  const manager = {
    appId: "app9",
    read: async () => structuredClone(remote),
    deploy: async (batch) => {
      writes++
      remote.canonical_modules = batch.changed_sources
      return { revision: ++remote.revision }
    },
  }
  const artifact = {
    hash: "test",
    config: {},
    entries: ["tasks/hello"],
    sources: { "schema.js": "export {}", "tasks/hello.js": "export default ()=>42" },
  }
  const { review } = await plan(manager, "dev", artifact)
  const news = { appId: manager.appId, artifact: artifact.hash, review }
  const provider = await Effect.runPromise(
    Deployment.Provider.pipe(
      Effect.provide(providers(manager, artifact)),
      Effect.provideService(Stage, "dev"),
    ),
  )
  const run = Effect.runPromise
  await assert.rejects(run(provider.reconcile({ news: { ...news, review: "stale" } })), {
    _tag: "DeploymentError",
  })
  const output = await run(provider.reconcile({ news }))
  assert.equal(output.revision, 1)
  assert.equal((await run(provider.diff({ news, output }))).action, "noop")
  assert.deepEqual(await run(provider.reconcile({ news, output })), output)
  await assert.rejects(run(provider.delete({ output })), { _tag: "RetainedDeployment" })
  remote.revision++
  await assert.rejects(run(provider.read({ output })), { _tag: "DeploymentError" })
  assert.equal(writes, 1)
  remote.revision--
  const next = { ...artifact, hash: "next" }
  next.entries = ["tasks/other"]
  next.sources = { "schema.js": "export {}", "tasks/other.js": "export default ()=>1" }
  const update = await Effect.runPromise(
    Deployment.Provider.pipe(
      Effect.provide(providers(manager, next)),
      Effect.provideService(Stage, "dev"),
    ),
  )
  const removal = {
    appId: manager.appId,
    artifact: next.hash,
    review: (await plan(manager, "dev", next, output)).review,
  }
  await assert.rejects(run(update.diff({ news: removal, output })), { message: /allowRemovals/ })
  const allowed = { news: { ...removal, allowRemovals: true }, output }
  assert.equal((await run(update.diff(allowed))).action, "update")
})
