# Bot handlers

Each TypeScript file directly under `src/handlers` registers one Telegram update type. A file named `callback_query.ts` handles button callbacks. The runtime validates the unwrapped payload before calling your function.

## Route commands

The first matching route wins. A middleware can perform work before or after a route, or skip it entirely. This example assumes a Message schema with a chat id and optional text.

```ts
import * as Effect from "effect/Effect"
import { command, router } from "teleffect/router"
import { bot } from "teleffect"
import { handler } from "teleffect/native"

const routes = router<typeof Message.Type>(
  [
    {
      when: command("start", "my_bot"),
      run: ({ chat }) =>
        bot("sendMessage", {
          chat_id: chat.id,
          text: "Welcome!",
        }),
    },
  ],
  (_, next) => next.pipe(Effect.withSpan("message")),
)

export default handler(Message, routes)
```

Use `callback("confirm")` for an exact callback data match or `inline("find ")` for a query prefix. Check the caller’s permissions before changing data.

## Handle Bot API errors

A known rejection carries a method, numeric code, description, parameters and optional retryAfter. A defect stays outside the typed error channel. Only retry safe operations, and use the task queue for backoff.

## Access the update

In an Effect generator, `yield* Invocation` gives a discriminated context. When its kind is handler, the update property contains the complete Telegram update. Keep references inside the invocation.
