# React and Next.js

Use React 19 hooks to call [Mini App endpoints](/docs/rpc). The same contract checks inputs and responses and tells TypeScript what each hook returns.

## Install from source

`teleffect/react` is on the main branch. The published `teleffect@0.1.0` package does not include it. Build the archive from source, then install it in an existing React 19 or Next.js App Router project. These commands assume the front end lives in a sibling directory called `mini-app`.

```bash
git clone https://github.com/clynderl/teleffect.git
cd teleffect
pnpm install --frozen-lockfile
pnpm test:package
cd ../mini-app
pnpm add ../teleffect/dist/teleffect-0.2.0-dev.0.tgz effect@4.2.3
```

Keep React and React DOM on matching 19.x versions. For TypeScript, use the matching React types. Keep browser types and the bot's `teleffect/sdk-types` in separate TypeScript projects.

## Provide the Telegram transport

The native [Serverless bridge](https://core.telegram.org/bots/webapps#serverless) is for Mini Apps hosted on Telegram Serverless. Telegram supplies and validates the caller's init data. In a plain React app, load [Telegram's script](https://core.telegram.org/bots/webapps#initializing-mini-apps) before your other scripts in the document head. For Next.js, use the root layout below.

```tsx
// app/telegram.tsx
"use client"

import type { ReactNode } from "react"
import { TelegramProvider } from "teleffect/react"
import type { Transport } from "teleffect/rpc"

function bridge() {
  const host = globalThis as typeof globalThis & {
    Telegram?: { WebApp?: { Serverless?: Transport } }
  }
  return host.Telegram?.WebApp?.Serverless
}

export function Telegram({ children }: { children: ReactNode }) {
  return <TelegramProvider transport={bridge}>{children}</TelegramProvider>
}
```

The provider accepts a transport object or a lazy function. The function runs only when a request starts. A hook's `transport` option overrides the provider. Keep contracts and transport objects stable across renders. A per-hook resolver is a lazy accessor. If you switch identities, remount the provider with a new React key to discard the previous user’s data. If the SDK arrives late, wait for it with `enabled` or call `refetch()` once it is available.

## Read a profile

Use the shared `Profile` contract and the `getProfile` endpoint from [Mini App RPC](/docs/rpc). Import the contract from a client-safe module. This example assumes you saved it as `contracts.ts` next to the app directory.

```tsx
// app/page.tsx
"use client"

import { useTelegramQuery } from "teleffect/react"
import { Profile } from "../contracts"

export default function Page() {
  const { data, error, isPending, refetch } = useTelegramQuery(Profile, {})
  return (
    <main>
      {data && <h1>Hello, {data.name}</h1>}
      {!data && !error && <p>Loading profile…</p>}
      {error && (
        <p role="alert">
          {error._tag === "EndpointError" ? error.message : "Could not load profile."}
        </p>
      )}
      <button disabled={isPending} onClick={() => void refetch()}>
        Refresh
      </button>
    </main>
  )
}
```

An automatic query starts after mount. Initial server and client renders have no data and `isPending` is false. Structurally equal input objects reuse the request. Replace inputs immutably. Changing input or `enabled` clears earlier results. With `enabled: false`, manual `refetch()` still works. Refresh keeps existing data while the request is pending.

## Submit a mutation

Say your bot has a `saveLanguage` endpoint with this shared contract. Keep writes in event handlers. The server must check permissions and handle duplicate submissions.

```tsx
"use client"

import * as Schema from "effect/Schema"
import { contract } from "teleffect/rpc"
import { useTelegramMutation } from "teleffect/react"

const SaveLanguage = contract(
  "saveLanguage",
  Schema.Struct({ language: Schema.String }),
  Schema.Struct({ saved: Schema.Boolean }),
)

export function LanguageButton() {
  const { mutate, isPending, data, error, reset } = useTelegramMutation(SaveLanguage)
  return (
    <>
      <button disabled={isPending} onClick={() => void mutate({ language: "en" })}>
        Use English
      </button>
      {data?.saved && <p>Language saved.</p>}
      {error && <button onClick={reset}>Dismiss error</button>}
    </>
  )
}
```

Both `mutate` and `refetch` resolve to `{ ok: true, data }` or `{ ok: false, error }`. A deliberate endpoint refusal yields `EndpointError` with a public message and optional code. Handle `TransportError` (including missing SDK and unauthorized calls), `InvalidPayload`, `InvalidResponse` and `SchemaError` with safe fallback text. Keep raw causes private.

Only the latest request updates the hook. Each promise still settles independently. A mutation's `reset()` clears its state. Reset and unmount ignore late responses without cancelling server work. There is no built-in retry, shared cache or timeout.

## Next.js App Router

Keep the provider and hooks inside [Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components). The root layout can remain a Server Component. Define the resolver in the client file so no function has to cross the server boundary.

```tsx
// app/layout.tsx
import type { ReactNode } from "react"
import Script from "next/script"
import { Telegram } from "./telegram"

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Script src="https://telegram.org/js/telegram-web-app.js?65" strategy="beforeInteractive" />
        <Telegram>{children}</Telegram>
      </body>
    </html>
  )
}
```

Use a [static export](https://nextjs.org/docs/app/guides/static-exports) for Telegram hosting. Server Actions and request-time rendering require a separate Next.js server.

```js
// next.config.mjs
export default { output: "export" }
```

Run `pnpm exec next build`. If the Next project lives at `web/` inside your bot project, set `"static": { "source": "web/out" }` in the bot's `teleffect.json`. Review your [deployment plan](/docs/deployment) before publishing. Open the deployed Mini App inside Telegram to test a verified identity.

## Test locally

A local Next.js server has no Telegram-hosted bridge. Inject a fake transport in your development or test entrypoint to check the UI without credentials.

```tsx
import type { Transport } from "teleffect/rpc"
import { TelegramProvider } from "teleffect/react"
import Page from "./page"

const fake: Transport = {
  call(name, _input, done) {
    if (name === "getProfile") done(null, { name: "Ada" })
    else done({ type: "ENDPOINT_ERROR", message: "Unknown endpoint" })
  },
}

export function Preview() {
  return (
    <TelegramProvider transport={fake}>
      <Page />
    </TelegramProvider>
  )
}
```
