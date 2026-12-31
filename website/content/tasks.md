# Tasks and schedules

A [background task](https://core.telegram.org/bots/serverless/#background-tasks) starts a new invocation with a JSON payload. Use it when work can outlive the original request. The worker has no caller identity. Authorize the request before enqueueing it and recheck any permissions that may change before execution.

## Declare a worker

Use a shared contract so the handler and worker agree on both the task name and the payload. Put this in `src/contracts.ts`.

```ts
import * as Schema from "effect/Schema"
import { contract } from "teleffect/rpc"

export const Reminder = contract(
  "reminder",
  Schema.Struct({ version: Schema.Literal(1), chatId: Schema.Int }),
  Schema.Boolean,
)
```

The contract name must match the deployed task. Save the worker as `src/tasks/reminder.ts`.

```ts
import * as Effect from "effect/Effect"
import { bot } from "teleffect"
import { task } from "teleffect/native"
import { Reminder } from "../contracts.js"

export default task(Reminder, ({ chatId }) =>
  bot("sendMessage", { chat_id: chatId, text: "Break time!" }).pipe(Effect.as(true)),
)
```

The result is useful in a local harness or a direct test run. Telegram ignores the return value of a queued worker. Store the outcome if another invocation needs it.

## Enqueue a task

Use this helper in a handler or endpoint after checking the destination. The worker must already be deployed when Telegram accepts the request.

```ts
import { enqueue } from "teleffect"
import { Reminder } from "../contracts.js"

export const remindLater = (chatId: number) =>
  enqueue(Reminder, { version: 1, chatId }, { delay: 60 })
```

Omit the timing argument for the next available slot. Teleffect accepts either `delay` in whole seconds or `at` as a Unix timestamp in seconds, up to 24 hours ahead. Convert milliseconds with `Math.floor(timestampMs / 1000)`. The native SDK also accepts a Date for `at`. Use the numeric form with Teleffect.

A failed payload check or `InvalidTiming` stops the request locally. Telegram can still refuse a valid request, for example when a worker is missing. Inspect `TaskError` and its optional `type`, `description` and `parameters`. A failure in the caller after a successful enqueue leaves the task in the queue.

## Design for missed work

Each accepted queue item runs **at most once**. It may start late, and a failed worker receives no automatic retry. The application can still submit two items for the same business operation. The queue provides no per-item ID, cancellation or ordering guarantee.

- **Cancel a reminder.** Persist a reminder record, pass its ID to the worker and check the record immediately before sending. A cancellation racing an in-flight send may arrive too late.
- **Wait longer than a day.** Store a due time and use a recurring scan to find pending records.
- **Resume a large job.** Process a bounded page, save progress and enqueue the next page. Give retries an attempt limit and make repeated effects safe.
- **Deploy a new version.** Pending items use the worker code active when they start. Keep decoding old payloads until outstanding work has drained.

The experimental [workflow helper](/docs/workflow) combines persisted state, leases and checkpoints. It needs a recovery sweep to find work that never started.

## Schedule recurring work

Telegram [schedules](https://core.telegram.org/bots/serverless/#schedules) use five-field UTC cron expressions. The fields are minute, hour, day of month, month and day of week. This disabled example targets the playground’s `health` task. Save it in `teleffect.json` only in a project with that worker.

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

Once enabled, this schedule targets the minute beginning at 06:00 UTC. Telegram serializes scheduled runs for a bot. A slow run can delay other schedules, and the next tick of the same schedule can be skipped. Missed ticks are never replayed. Keep the scheduled part short and hand off heavy processing to queued workers.

Use one scan for many users. A task can enqueue more tasks, while schedule definitions change through deployment. Omitting `schedules` preserves deployed schedules. Supplying `{}` requests removal of all schedules and requires explicit approval during [deployment](/docs/deployment).

## Inspect timing

The `Invocation` service exposes the task’s enqueue time, intended run time and optional schedule. The schedule time identifies the planned UTC minute. Context fields can be absent during a direct test run.

```ts
import * as Effect from "effect/Effect"
import { Invocation } from "teleffect"

export const scheduledTime = Effect.map(Invocation, (ctx) =>
  ctx.kind === "task" ? ctx.task.schedule?.time : undefined,
)
```

For queue counters, active schedules and next runs, see [deployment diagnostics](/docs/platform#diagnose-a-deployment). A successful direct test of a worker bypasses queue delivery.
