# Introduction

Teleffect is a TypeScript framework for [Telegram Serverless](https://core.telegram.org/bots/serverless/). You write Effect programs. Telegram runs them in a V8 isolate with direct access to the Bot API, storage and the task queue.

## Choose an entry point

- A [handler](/docs/handlers) receives one kind of update, such as a message or a button press.
- A [Mini App endpoint](/docs/rpc) accepts a JSON object from an authenticated Telegram Mini App.
- A [task](/docs/tasks) processes a queued payload or a scheduled invocation.

The [compiler](/docs/compiler) bundles the modules you use and leaves the native SDK imports for Telegram. A local [test harness](/docs/testing) lets you exercise the resulting modules without a bot token.

## How a message travels

A user sends a message. Telegram invokes `handlers/message.js` with the message and an update context. Your schema decodes the fields the program needs. An Effect service calls the Bot API. The runtime closes the invocation scope before returning.

```ts
import { handler } from "teleffect/native"
import { bot } from "teleffect"
import * as Schema from "effect/Schema"

const Message = Schema.Struct({ chat: Schema.Struct({ id: Schema.Int }) })

export default handler(Message, ({ chat }) =>
  bot("sendMessage", { chat_id: chat.id, text: "Hello!" }),
)
```

## Before deploying

Start with an isolated bot. The framework can build and test programs locally, but `run` executes against real services. Read the [deployment guide](/docs/deployment) before making changes. Workflows and the Alchemy adapter are experimental.
