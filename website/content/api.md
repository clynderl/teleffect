# API reference

Import only the modules needed by each execution environment. The local archive contains JavaScript and TypeScript declarations.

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

| Import        | Exports                                                                               |
| ------------- | ------------------------------------------------------------------------------------- |
| teleffect/rpc | contract, client, payload, assertJson                                                 |
| teleffect/vue | useTelegramQuery, useTelegramMutation, provideTelegramTransport, telegramTransportKey |

Install Vue 3.5 separately for the composables. Keep the server SDK out of the browser dependency graph.

## Node tooling

| Import                    | Exports                          |
| ------------------------- | -------------------------------- |
| teleffect/compiler        | compile, emit                    |
| teleffect/deploy          | telegram, plan, apply            |
| teleffect/testing         | sandbox                          |
| teleffect/testing/storage | memoryStore                      |
| teleffect/alchemy         | Deployment, providers, lifecycle |

Alchemy requires its matching optional peer. See [deployment and recovery](/docs/deployment) for CLI syntax and version constraints.
