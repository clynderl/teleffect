# API reference

Import only the modules needed by each execution environment. The npm package contains JavaScript and TypeScript declarations.

## Server

| Import              | Exports                                                         |
| ------------------- | --------------------------------------------------------------- |
| teleffect           | bot, enqueue, refuse, BotApi, Tasks, AuthUser, Invocation, live |
| teleffect/native    | handler, endpoint, task                                         |
| teleffect/router    | router, command, callback, inline                               |
| teleffect/sdk       | Sdk, request, query, http, bytes, store, counter                |
| teleffect/workflow  | workflow, complete, continueAfter, sweepContract                |
| teleffect/telemetry | measure                                                         |

The native entry requires Telegram’s SDK. For server TypeScript projects use the teleffect/sdk-types ambient declarations.

## Shared and client

| Import          | Exports                                                                               |
| --------------- | ------------------------------------------------------------------------------------- |
| teleffect/rpc   | contract, client, payload, assertJson                                                 |
| teleffect/react | TelegramProvider, useTelegramQuery, useTelegramMutation                               |
| teleffect/vue   | useTelegramQuery, useTelegramMutation, provideTelegramTransport, telegramTransportKey |

Install React 19 for the hooks or Vue 3.5 for the composables. Keep the server SDK out of the browser dependency graph.

## Node tooling

| Import                    | Exports                          |
| ------------------------- | -------------------------------- |
| teleffect/compiler        | compile, emit                    |
| teleffect/deploy          | telegram, plan, apply, recover   |
| teleffect/testing         | sandbox                          |
| teleffect/testing/storage | memoryStore                      |
| teleffect/alchemy         | Deployment, providers, lifecycle |

Alchemy requires its matching optional peer. See [deployment and recovery](/docs/deployment) for CLI syntax and version constraints.

## Delivery and storage

Use `telegram(token).status()` from `teleffect/deploy` for webhook, queue and schedule diagnostics. The [CLI](/docs/deployment#inspect-delivery) exposes the same check.

KV stores from `teleffect/sdk` support typed `list` and `entries` pages. Inspect `SdkError.type`, `parameters` and `retryAfter` when the platform declines a call. See [database and storage](/docs/storage).

## Framework integrations

See [React and Next.js](/docs/react) for Client Components and [Nuxt module](/docs/nuxt) for the separate `teleffect-nuxt` package. Both use the shared RPC contract format.
