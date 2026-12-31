# Runtime limits

A Telegram invocation gets a V8 isolate and an Effect scope. Keep state that must survive another invocation in [storage](/docs/storage). Wait for work to finish before returning or give it to a [task](/docs/tasks).

## Choose compatible APIs

| Need                          | Use in server code                                                  |
| ----------------------------- | ------------------------------------------------------------------- |
| Compose asynchronous work     | Effect generators, scoped resources, Layers and bounded concurrency |
| Call a host method            | The typed adapter or `request` from `teleffect/sdk`                 |
| Wait before a retry           | A task with a delay and a bounded attempt count                     |
| Encode text                   | `TextEncoder` and `TextDecoder`                                     |
| Read a response incrementally | `bytes` from `teleffect/sdk` and Effect Stream                      |

The compatibility tests cover generators, typed errors, scoped finalizers, bounded immediate retry, schemas, streams and spans. Keep retries limited to operations you can safely repeat.

## Missing globals

The isolate lacks Node built-ins, dynamic import, the DOM, global fetch, timers and `AbortController`. Avoid `Effect.sleep`, timeouts and spaced retry schedules. A signal-aware promise adapter can fail before your SDK call begins. For `Effect.tryPromise`, use a callback with no arguments.

Static analysis checks common mistakes in your code and the emitted imports. A library can still depend on a missing global in a branch the compiler cannot evaluate. Exercise the compiled modules with the [VM harness](/docs/testing) and a test bot.

## Outbound HTTP

Telegram provides [outbound HTTP](https://core.telegram.org/bots/serverless/#http) through its SDK. The Teleffect adapter returns a response even for HTTP errors. Check the status before decoding and validate JSON at the boundary.

```ts
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { http } from "teleffect/sdk"

const Availability = Schema.Struct({ available: Schema.Boolean })

export const checkAvailability = Effect.gen(function* () {
  const response = yield* http("https://api.example.com/availability")
  if (!response.ok) {
    return yield* Effect.fail({ _tag: "HttpStatus", status: response.status } as const)
  }
  const body = yield* Effect.tryPromise(() => response.json())
  return yield* Schema.decodeUnknownEffect(Availability)(body)
})
```

Replace the example address with a trusted service URL. Read each body once. Choose `response.json()`, `response.text()` or `bytes(response)`. Streaming reduces buffering and still counts toward Telegram’s 30 MB response limit. Interrupting a fiber cannot cancel host work already in progress.

## Telegram files

Use `bot("getFileContent", fileId)` for a small file. To process a larger file one chunk at a time, pass the result of `getFileStream` to the same `bytes` adapter. This example counts downloaded bytes without storing the whole file.

```ts
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { bot } from "teleffect"
import { bytes } from "teleffect/sdk"

export const countBytes = (fileId: string) =>
  Effect.gen(function* () {
    const file = yield* bot("getFileStream", fileId)
    let size = 0
    yield* Stream.runForEach(bytes(file), (chunk) =>
      Effect.sync(() => {
        size += chunk.byteLength
      }),
    )
    return size
  })
```

Telegram resolves a `file_id` internally. Both download methods share the [20 MB download limit](https://core.telegram.org/bots/serverless/#files). For an upload, construct an `InputFile` from the virtual SDK in a server module.

```ts
import { InputFile } from "sdk"
import { bot } from "teleffect"

export const sendReport = (chatId: number, report: string) =>
  bot("sendDocument", {
    chat_id: chatId,
    document: new InputFile(new TextEncoder().encode(report), "report.txt", {
      type: "text/plain",
    }),
  })
```

The upload limit depends on the [Bot API method](https://core.telegram.org/bots/api#senddocument). Prefer reusing the existing `file_id` when sending the same Telegram file again.

## Observability

Use `measure(name, record)` from `teleffect/telemetry` to record duration and outcome. The observer runs synchronously and receives a name, `durationMs` and `outcome`. A thrown observer error does not repeat the operation. Keep names stable and keep tokens, user payloads and raw exceptions out of logs. The host captures [console output](https://core.telegram.org/bots/serverless/#logging) during a cloud run.
