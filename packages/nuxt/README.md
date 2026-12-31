# teleffect-nuxt

A Nuxt 4 module for the [Teleffect](https://github.com/clynderl/teleffect) Mini App client. It registers a client-only transport and auto-imports `useTelegramQuery`, `useTelegramMutation` and `provideTelegramTransport` from `teleffect/vue`.

## Install

In a Nuxt 4 project with Vue 3.5 and Node.js 24.12 or newer, install the [Nuxt module](https://www.npmjs.com/package/teleffect-nuxt) and its runtime peers. Keep the core and module on the same minor version.

```bash
pnpm add teleffect-nuxt@0.3.0 teleffect@0.3.0 effect@4.2.3
```

With npm, run `npm install teleffect-nuxt@0.3.0 teleffect@0.3.0 effect@4.2.3`.

Enable the module in `nuxt.config.ts`.

```ts
export default defineNuxtConfig({
  modules: ["teleffect-nuxt"],
  teleffect: { sdk: true },
})
```

By default, `sdk` is false. Enable it to add [Telegram's official Mini App script](https://core.telegram.org/bots/webapps#initializing-mini-apps). Leave it disabled if your app loads the SDK separately. Set `autoImports: false` to import composables explicitly.

## Use

Define a matching `getProfile` endpoint on the bot. Share its contract with your Mini App and keep the server SDK out of the client.

```vue
<script setup lang="ts">
import { Profile } from "#shared/contracts"
const { data, error, refetch } = useTelegramQuery(Profile, {})
</script>

<template>
  <button v-if="error" @click="refetch()">Try again</button>
  <p v-else>{{ data?.name ?? "Loading…" }}</p>
</template>
```

Queries run after mount. The transport looks up `Telegram.WebApp.Serverless` on every call. Outside Telegram, use a fake transport or handle `TransportError`. For real calls, serve the generated static files on [Telegram Serverless](https://core.telegram.org/bots/serverless/) and open the Mini App in Telegram. Never put the bot token or CLI credentials into client code.

Read the [Nuxt guide](https://clynderl.github.io/teleffect/docs/nuxt/) for contracts, configuration, local testing and deployment.

## Response deadline

Set `teleffect: { timeoutMs: 18_000 }` in the Nuxt configuration to bound the wait for bridge responses. Queries and mutations can override this value with their own `timeoutMs`. Without a deadline the bridge can wait indefinitely. A `RpcTimeout` leaves the outcome of a write unknown. Refresh the record before deciding whether to retry.
