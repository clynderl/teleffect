# Tasks and schedules

Move delayed work to a new invocation. Tasks have no caller identity. Include the minimum required data and a payload version in the contract.

## Declare a worker

Place this in `src/tasks/reminder.ts`. For use by a handler, move the Reminder contract into a shared file.

```ts
import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { bot } from "teleffect"
import { contract } from "teleffect/rpc"
import { task } from "teleffect/native"

const Reminder = contract(
  "reminder",
  Schema.Struct({ version: Schema.Literal(1), chatId: Schema.Int }),
  Schema.Boolean,
)

export default task(Reminder, ({ chatId }) =>
  bot("sendMessage", { chat_id: chatId, text: "Break time!" }).pipe(Effect.as(true)),
)
```

## Enqueue a task

In your handler, import enqueue from teleffect and the shared Reminder contract. This Effect asks Telegram to run the deployed task in one minute.

```ts
yield * enqueue(Reminder, { version: 1, chatId: chat.id }, { delay: 60 })
```

Use delay or at in whole seconds, up to 24 hours in the future. A task id, cancellation, ordering and automatic retry are unavailable. An accepted task can still execute if the caller later fails.

## Schedule recurring work

Declare five-field UTC cron schedules in `teleffect.json`. This disabled example targets the playground health task.

```json
{
  "schedules": {
    "daily-check": {
      "task": "health",
      "cron": "0 6 * * *",
      "input": { "version": 1 },
      "enabled": false
    }
  }
}
```

Scheduled ticks may be skipped. Queued work runs against the currently deployed code. Keep old payloads compatible while jobs are pending. For important operations, persist intent and [recover missed work](/docs/workflow).
