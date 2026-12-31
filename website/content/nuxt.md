# Nuxt module

Connect a Nuxt 4 Mini App to your bot’s [Mini App RPC endpoints](/docs/rpc). The module provides the native Telegram transport in the browser and auto-imports three Vue composables.

## Install

In a Nuxt 4 project with Vue 3.5 and Node.js 24.12 or newer, install the [Nuxt module](https://www.npmjs.com/package/teleffect-nuxt) and its runtime peers. Keep the core and module on the same minor version.

```bash
pnpm add teleffect-nuxt@0.3.0 teleffect@0.3.0 effect@4.2.3
```

With npm, run `npm install teleffect-nuxt@0.3.0 teleffect@0.3.0 effect@4.2.3`.

## Enable the module

In `nuxt.config.ts`, opt into the [official Mini App SDK](https://core.telegram.org/bots/webapps#initializing-mini-apps).

```ts
export default defineNuxtConfig({
  modules: ["teleffect-nuxt"],
  teleffect: {
    sdk: true,
    autoImports: true,
  },
})
```

- `sdk` defaults to `false`. Set it to `true` to include Telegram’s script early in the document head. This makes a browser request to `telegram.org`, which your content security policy must allow. If you manage the script yourself, leave this option off.
- `autoImports` defaults to `true`. It exposes `useTelegramQuery`, `useTelegramMutation` and `provideTelegramTransport`. Set it to `false` to import those functions explicitly from `teleffect/vue`.

The module registers a client-only [Nuxt plugin](https://nuxt.com/docs/4.x/api/kit/plugins). Remove any manual plugin providing the same transport. Components can still supply a local override.

## Read a profile

Use the `getProfile` endpoint from the [RPC guide](/docs/rpc). Expose its shared contract to Nuxt at `shared/contracts.ts`. This module can also re-export the same contract from a shared package.

```ts
import * as Schema from "effect/Schema"
import { contract } from "teleffect/rpc"

export const Profile = contract(
  "getProfile",
  Schema.Struct({}),
  Schema.Struct({ name: Schema.String }),
)
```

Use the query in `app/app.vue`. Its first automatic call waits until the component mounts. The server and initial client render both show the loading state.

```vue
<script setup lang="ts">
import { Profile } from "#shared/contracts"

const { data, error, isPending, refetch } = useTelegramQuery(Profile, {})
</script>

<template>
  <main>
    <p v-if="data">Hello, {{ data.name }}</p>
    <p v-else-if="error">Could not load your profile.</p>
    <p v-else>Loading…</p>
    <button :disabled="isPending" @click="refetch()">Refresh</button>
  </main>
</template>
```

An explicit `refetch()` or `mutate(input)` runs immediately. Trigger mutations from client events. The module performs no server-side fetch, credential forwarding or shared response caching. Use a mutation’s `isPending` to guard buttons and enforce idempotency in the endpoint.

## Develop outside Telegram

The transport resolves `Telegram.WebApp.Serverless` for every request. If it is missing, the composable returns a `TransportError`. Once the SDK becomes available, call `refetch()`. There is no automatic retry.

To develop offline, disable `sdk` and pass a fake transport in your component. Keep it out of production builds.

```ts
import type { Transport } from "teleffect/rpc"
import { Profile } from "#shared/contracts"

const mock: Transport = {
  call(_name, _input, done) {
    done(null, { name: "Ada" })
  },
}

const profile = useTelegramQuery(Profile, {}, import.meta.dev ? { transport: () => mock } : {})
```

## Generate and host

Run `pnpm exec nuxt generate` in the Mini App. If the Nuxt project is in `web/` under the bot root, merge this block into the bot’s `teleffect.json`.

```json
{
  "static": { "source": "web/.output/public", "spa": true }
}
```

Review [the deployment plan](/docs/deployment) before publishing. Hosting serves the generated files. Nuxt server routes and Nitro middleware do not run there. Use Telegram endpoints for authenticated work.

Real [Serverless calls](https://core.telegram.org/bots/webapps#serverless) require a Mini App hosted by Telegram Serverless and opened through Telegram. Telegram validates the caller’s init data. Check ownership and roles in your endpoint and keep CLI credentials out of Nuxt. A local browser mock and synthetic `tgcloud run --ctx` calls do not verify Telegram authentication.

## Response deadline

Set `teleffect: { timeoutMs: 18_000 }` in the Nuxt configuration to bound the wait for bridge responses. Queries and mutations can override this value with their own `timeoutMs`. Without a deadline the bridge can wait indefinitely. A `RpcTimeout` leaves the outcome of a write unknown. Refresh the record before deciding whether to retry.
