# Mini App RPC timeouts

A Mini App can set a deadline for a response from Telegram's bridge. By default the client waits for the callback indefinitely. The deadline starts after input validation and applies only while waiting for the bridge. Use a whole number of milliseconds from 1 through 2,147,483,647.

## Effect client

```ts
import { client } from "teleffect/rpc"
import * as Effect from "effect/Effect"
import { Profile } from "./contracts.js"

const call = client(Telegram.WebApp.Serverless, { timeoutMs: 10_000 })
const profile = await Effect.runPromise(
  call(Profile, {}).pipe(
    Effect.catchTag("RpcTimeout", ({ name, timeoutMs }) =>
      Effect.sync(() => {
        console.warn(name, "timed out after", timeoutMs, "ms")
        return null
      }),
    ),
  ),
)
```

The client uses the Effect clock. An invalid deadline gives a `TransportError` before dispatch. Keep timed calls in the Mini App because the Telegram server isolate has no timers. Shared contracts and ordinary untimed calls require no timer.

## Vue, React and Nuxt

Both `useTelegramMutation(Save, { timeoutMs: 18_000 })` and `useTelegramQuery(Profile, {}, { timeoutMs: 10_000 })` accept the same option in Vue and React. A deadline ends the pending state for that request. Check `!result.ok && result.error._tag === "RpcTimeout"` after `mutate()` or `refetch()`. The error carries the endpoint name and the configured duration. Late callbacks cannot overwrite a newer result.

Nuxt can supply a default through its client plugin. Each composable can override the default. Invalid module configuration fails during Nuxt setup.

```ts
export default defineNuxtConfig({
  modules: ["teleffect-nuxt"],
  teleffect: { timeoutMs: 18_000 },
})
```

In a standalone Vue app, import `telegramTimeoutKey` from `teleffect/vue` and call `app.provide(telegramTimeoutKey, 18_000)` before mounting.

## Handling a timeout after a write

A missing callback leaves the server outcome unknown. Teleffect stops waiting and ignores a late callback. It never resends the request automatically. Refresh the server state before asking the user to retry a write. For operations that must support retries, use an idempotency key or compare a versioned result with the previous request on the server.
