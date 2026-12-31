# teleffect-nuxt

A Nuxt 4 module for the [Teleffect](https://github.com/clynderl/teleffect) Mini App client. It registers a client-only transport and auto-imports `useTelegramQuery`, `useTelegramMutation` and `provideTelegramTransport` from `teleffect/vue`.

## Install

The npm package `teleffect@0.1.0` supplies the Vue composables. The Nuxt module ships separately as a development archive. Build it from a checkout with `pnpm install --frozen-lockfile` and `pnpm pack:release`. Copy `dist/teleffect-nuxt-0.1.0-dev.0.tgz` to a Nuxt 4 app using Vue 3.5 and Node 24.12 or newer.

```bash
pnpm add --allow-build=esbuild teleffect@0.1.0 effect@4.2.3 ./teleffect-nuxt-0.1.0-dev.0.tgz
```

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

Read the [Nuxt guide](https://github.com/clynderl/teleffect/blob/main/website/content/nuxt.md) for contracts, configuration, local testing and deployment.
