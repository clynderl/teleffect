# Durable work (M4 prototype)

`@teleffect/runtime/workflow` keeps work in KV and treats the task queue only as a wake-up signal. Each instance is one record with its input, status, due time, lease and checkpoints.

- `start(id, input)` creates the record with an atomic `add`, then enqueues. Repeating it with the same id and input is safe. Different input or version fails with `WorkflowConflict`.
- `execute(payload)` claims a due record with compare-and-swap, runs the handler and saves the outcome.
- `recover()` re-enqueues due records and records whose lease expired.
- `get(id)` reads the record.

The handler returns `complete(output)` or `continueAfter(seconds)`. A failure or defect is logged and retried after `retryDelay`, doubled each time up to an hour. After `maxAttempts` claims without a continuation the record becomes `failed`.

## Guarantees and limits

- **The queue is at-most-once.** A job can be lost and is not redelivered. A failed enqueue is therefore ignored (`start` reports `enqueued: false`). A scheduled `recover()` is required, not optional. Delays over 86400 seconds are never enqueued and also rely on it.
- **Side effects are not atomic with KV.** `step(key, schema, effect)` saves a result after the effect succeeds. If the invocation dies, or the lease is lost, between the two, the effect runs again. A completed step is skipped on later attempts. Use your own idempotency key (workflow id plus step key) where the target supports one. Otherwise accept duplicates, such as a repeated Telegram message.
- **Leases do not cancel work.** Every checkpoint and completion checks the deadline and the owner token, so a stale worker cannot change the record (`stale`). Its external calls still happen, possibly in parallel with the new owner. There is no heartbeat: set `leaseSeconds` above the longest expected invocation and split long work with `continueAfter`.
- **Time has one-second resolution** and comes from the invocation clock.
- **One record is at most 64 KiB**, including input, checkpoints and output. An oversized checkpoint fails the attempt. An oversized output leaves the lease to expire. Store large data elsewhere and keep references.
- **Records are kept forever** unless `retainSeconds` (up to 30 days) is set. After a finished record expires its id can start again.
- **Recovery scans every key** of the workflow, finished ones included, so its cost grows with retained records. A sweep reads `limit` (up to 100) × `pages` keys and saves the cursor. The time to reach a lost job is roughly the number of records divided by that, times the schedule interval. A record can be enqueued more than once while it waits; claims make the duplicates harmless.
- **Upgrades.** Payloads carry `version: 1`. `version` in the definition covers the input, checkpoints and handler meaning. A worker leaves other versions untouched (`incompatible`), and recovery counts them as `invalid`. Drain old records before replacing a definition, or deploy the new one under a new `name` and task.

The tests use the in-memory fixture. Atomicity of `add` and `compareAndSwap`, structural comparison in CAS, cursor behaviour and listing consistency have not been verified on the live platform.

## Schedule example

A shared definition, for example `src/report.ts`:

```ts
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { bot } from "@teleffect/runtime"
import { complete, continueAfter, workflow } from "@teleffect/runtime/workflow"

export const Report = workflow({
  name: "report",
  task: "reportWorker",
  version: 1,
  input: Schema.Struct({ chatId: Schema.Int }),
  leaseSeconds: 120,
  retainSeconds: 2592000,
  run: ({ chatId }, ctx) =>
    Effect.gen(function* () {
      const startedAt = yield* ctx.step(
        "announce",
        Schema.Int,
        bot("sendMessage", { chat_id: chatId, text: "Preparing your report" }).pipe(
          Effect.map((message) => message.date),
        ),
      )
      // Continue in a new invocation after a minute.
      if (Date.now() / 1000 < startedAt + 60) return continueAfter(60)
      yield* ctx.step(
        "send",
        Schema.Null,
        bot("sendMessage", { chat_id: chatId, text: "Report ready" }).pipe(Effect.as(null)),
      )
      return complete()
    }),
})
```

The worker, `src/tasks/reportWorker.ts`. Its file name must match `task`:

```ts
import { task } from "@teleffect/runtime/native"
import { Report } from "../report.js"

export default task(Report.contract, Report.execute)
```

The dispatcher, `src/tasks/reportSweep.ts`:

```ts
import { task } from "@teleffect/runtime/native"
import { sweepContract } from "@teleffect/runtime/workflow"
import { Report } from "../report.js"

export default task(sweepContract("reportSweep"), () => Report.recover({ limit: 50, pages: 2 }))
```

The schedule in `teleffect.json`:

```json
{
  "schedules": {
    "report_sweep": {
      "task": "reportSweep",
      "cron": "* * * * *",
      "enabled": true,
      "input": { "version": 1 }
    }
  }
}
```

Start work from a handler with a stable business id, so that a repeated update does not create a second report:

```ts
yield * Report.start("report-" + chat.id + "-" + message_id, { chatId: chat.id })
```
