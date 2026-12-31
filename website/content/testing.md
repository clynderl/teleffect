# Testing

A local harness links compiled modules in a Node VM without timers or browser globals. A separate cloud check exercises Telegram’s real infrastructure.

## Run locally

Save the following as `check.mjs` at the root of the [first bot](/docs/first-bot). The synthetic SDK records messages in memory.

```js
import assert from "node:assert/strict"
import { compile } from "teleffect/compiler"
import { sandbox } from "teleffect/testing"

const { sources } = await compile(".")
const sent = []
const sdk = {
  api: { sendMessage: async (msg) => sent.push(msg) },
  tasks: {},
  EndpointError: Error,
}
const vm = sandbox(sources, { sdk })
const message = { chat: { id: 42 }, text: "/start" }
await vm.invoke("handlers/message", message, { update: { message } })
assert.equal(sent[0].text, "Welcome!")
```

```bash
node --experimental-vm-modules check.mjs
```

Use the VM for trusted modules. It is not a security boundary. Add mocks for SDK submodules your app imports.

## Check on Telegram

Create a separate test bot in BotFather, enable Serverless and obtain its CLI access token. Inject TGCLOUD_TOKEN through a secret manager and set TELEFFECT_TEST_APP to the matching public app id. Never embed tokens in code.

From the framework repository, run `pnpm test:cloud`. It invokes health, calls getMe, reads diagnostic keys, lists one page of a dedicated KV prefix, checks queue and webhook status and supplies a synthetic profile context. No migration, deployment or message is required.

## Before production

Test real Mini App sign-in, authorization, rate limits and delayed delivery on a staging bot. Exercise deployment recovery and restore ownership metadata from backup. Review privacy and log retention. Do not use a production bot for exploratory runs.
