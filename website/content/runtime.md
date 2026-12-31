# Runtime limits

Telegram Serverless executes JavaScript modules in a V8 isolate. Each invocation gets a fresh Effect scope. Assume no persistent process state.

## Supported paths

The compatibility suite covers generators, typed errors, Layers, schemas, scoped finalizers, bounded immediate retry, concurrent effects, streams and spans. SDK promise adapters use callbacks without an AbortSignal parameter.

## Missing globals

Node built-ins, dynamic imports, DOM APIs, global fetch, AbortController and timers are unavailable. Positive sleep, timeout and spaced retry require timers. Use [native delayed tasks](/docs/tasks) for delays.

Static checks catch common mistakes. They cannot prove that every branch of a dependency works on Telegram. Exercise compiled modules in the VM and then on a test bot.

## Outbound HTTP

Use `http(url, options)` from teleffect/sdk. The response body is an async iterable. The bytes adapter exposes it as an Effect Stream. Interruption of a fiber does not cancel a host operation already in progress.

## Observability

Use `measure(name, record)` from teleffect/telemetry to collect outcome and duration. Supply a synchronous observer and a stable name without personal data. Keep tokens, user payloads and raw exceptions out of logs.
