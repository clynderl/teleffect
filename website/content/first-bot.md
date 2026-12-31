# Your first bot

Create a bot that greets anyone who sends a text message. Start in the project you created during [installation](/docs/installation).

## Declare the schema

An app needs one schema entry. If you have no tables yet, create `src/schema.ts` with an empty module.

```ts
export {}
```

## Handle a message

Save the following as `src/handlers/message.ts`. Telegram supplies the unwrapped message as the first argument. A photo without a caption or text should not trigger a reply.

```ts
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { bot } from "teleffect"
import { handler } from "teleffect/native"

const Message = Schema.Struct({
  chat: Schema.Struct({ id: Schema.Int }),
  text: Schema.optionalKey(Schema.String),
})

export default handler(Message, ({ chat, text }) =>
  Effect.gen(function* () {
    if (!text) return
    yield* bot("sendMessage", {
      chat_id: chat.id,
      text: text === "/start" ? "Welcome!" : "Hello!",
    })
  }),
)
```

## Check and build

```bash
pnpm exec tsc
pnpm exec teleffect check
pnpm exec teleffect build
```

The final command prints a directory under `.teleffect/`. Inspect its manifest, native tgcloud modules and generated config. Add `.teleffect/`, `.tgcloud/` and `.env*` to your project’s gitignore.

## Test without sending

Open the [interactive examples](/examples) to see a simulated reply. To execute your own compiled code, use the [VM harness](/docs/testing). A real cloud run of this handler sends a real message.
