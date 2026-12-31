# Vue and Nuxt

@teleffect/vue wraps the @teleffect/rpc client in two Vue 3.5 composables. Contracts type the input and the data. The package is a private workspace package, so build it locally with `pnpm --filter @teleffect/vue build` (after @teleffect/rpc).

## Provide the transport

The package never reads Telegram globals itself. You inject a function that returns the transport, and it runs only when a request is sent. Load Telegram's `telegram-web-app.js` script in the Mini App.

In Nuxt, add `plugins/telegram.client.ts`:

```ts
import type { Transport } from "@teleffect/rpc"
import { telegramTransportKey } from "@teleffect/vue"

declare global {
  var Telegram: { WebApp?: { Serverless?: Transport } } | undefined
}

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.provide(telegramTransportKey, () => globalThis.Telegram?.WebApp?.Serverless)
})
```

In plain Vue, call `app.provide(telegramTransportKey, source)` the same way. `provideTelegramTransport(source)` in a component provides it to descendants only, not to that component. The `transport` option overrides the injected one for a single composable.

## Query and mutation

```vue
<script setup lang="ts">
import { useTelegramMutation, useTelegramQuery } from "@teleffect/vue"
// Contracts from your shared module.
import { Profile, Rename } from "~/shared/contracts"

const profile = useTelegramQuery(Profile, {})
const rename = useTelegramMutation(Rename)

async function save() {
  const result = await rename.mutate({ name: "Ada" })
  if (result.ok) await profile.refetch()
}
</script>

<template>
  <p v-if="profile.error.value">Could not load ({{ profile.error.value._tag }})</p>
  <p v-else-if="profile.data.value">{{ profile.data.value.name }}</p>
  <p v-else>Loading…</p>
  <button :disabled="rename.isPending.value" @click="save">Rename</button>
  <p v-if="rename.error.value">Could not save</p>
</template>
```

The returned object is not reactive, so templates need `.value` on its refs. You can also destructure them: `const { data, error } = useTelegramQuery(...)`.

For changing input, pass a ref or getter. `enabled` holds back automatic requests until you have what you need:

```ts
const item = useTelegramQuery(Item, () => ({ id: selected.value! }), {
  enabled: () => selected.value !== undefined,
})
```

## Errors

`refetch` and `mutate` resolve to `{ ok: true, data }` or `{ ok: false, error }` and do not reject. The same error appears in the `error` ref. Switch on `error._tag`:

| Tag              | Meaning                                                                               |
| ---------------- | ------------------------------------------------------------------------------------- |
| `EndpointError`  | The endpoint returned a public error. See `message`, `code` and `parameters`.         |
| `TransportError` | No transport, a failed call or an unexpected exception. Do not show `cause` to users. |
| `SchemaError`    | The input or response does not match the contract.                                    |
| `InvalidPayload` | The encoded input is not a JSON object.                                               |

## Request lifecycle

- A query sends its first request after the component mounts, so SSR sends nothing. Server HTML and the first client render have no data and `isPending` is `false`. Treat missing data and error as loading.
- A change to the input or `enabled` clears `data` and `error`. A getter reruns the query whenever its reactive dependencies change, even if it returns an equal value. `refetch` keeps the current data while it runs.
- Only the latest request updates the state. An older `await` still resolves with its own result, so check that it still applies before acting on it.
- `enabled` affects automatic requests only. `refetch` always sends.
- Unmounting ignores pending responses. Outside a component, for example in an `effectScope` or a store, a query never starts on its own: call `refetch`.
- Do not call `refetch` or `mutate` during SSR. With the client plugin above they return a `TransportError`.

## Limitations

- Superseded requests, `reset` and unmounting do not cancel server work. Every `mutate` call is sent, and the server may finish them in any order. Disable the button while pending and make operations idempotent.
- There is no cache, deduplication, retry or timeout. If the transport never calls back, `isPending` stays `true` until another request or `reset`.
- Nuxt `useAsyncData` integration and server-side prefetching are not provided.
- Tests use a fake transport. Behavior inside a real Telegram client and a Nuxt build has not been verified.

## Testing

Pass a fake as the `transport` option:

```ts
const fake = {
  call: (name, input, done) => done(null, { name: "Ada" }),
} satisfies Transport
const rename = useTelegramMutation(Rename, { transport: () => fake })
```

Run the package tests with `node --test tests/vue.test.mjs` after building.
