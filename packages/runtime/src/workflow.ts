import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Schema from "effect/Schema"
import { contract, type Contract } from "@teleffect/rpc"
import { enqueue } from "./index.js"
import { request, store, type Native } from "./sdk.js"

// Version of the queued payloads and of the stored record layout.
const Wake = Schema.Struct({ version: Schema.Literal(1), id: Schema.String })
const Sweep = Schema.Struct({ version: Schema.Literal(1) })

const WorkStatus = Schema.Literals([
  "completed",
  "continued",
  "retry",
  "failed",
  "busy",
  "not-due",
  "finished",
  "missing",
  "incompatible",
  "stale",
])
export type WorkStatus = (typeof WorkStatus)["Type"]
const WorkResult = Schema.Struct({ status: WorkStatus })
const SweepResult = Schema.Struct({
  scanned: Schema.Int,
  enqueued: Schema.Int,
  failed: Schema.Int,
  invalid: Schema.Int,
  more: Schema.Boolean,
})

const Row = Schema.Struct({
  format: Schema.Literal(1),
  version: Schema.Int,
  id: Schema.String,
  input: Schema.Json,
  status: Schema.Literals(["pending", "running", "completed", "failed"]),
  dueAt: Schema.Int,
  lease: Schema.NullOr(Schema.Struct({ token: Schema.String, until: Schema.Int })),
  attempts: Schema.Int,
  checkpoints: Schema.Record(Schema.String, Schema.Json),
  output: Schema.Json,
})
export type WorkflowRecord = (typeof Row)["Type"]
const Cursor = Schema.Struct({ cursor: Schema.NullOr(Schema.String) })

export type Next =
  | { readonly _tag: "Complete"; readonly output: Schema.Json }
  | { readonly _tag: "Continue"; readonly delay: number }
export const complete = (output: Schema.Json = null): Next => ({ _tag: "Complete", output })
export const continueAfter = (delay: number): Next => ({ _tag: "Continue", delay })

export type LeaseLost = { readonly _tag: "LeaseLost"; readonly id: string }
export type SdkError = {
  readonly _tag: "SdkError"
  readonly operation: string
  readonly cause: unknown
}

export interface StepContext {
  readonly id: string
  /** 1 for the first claim. Reset after every continuation. */
  readonly attempt: number
  /**
   * Returns the saved value for `key`, or runs `effect` and saves its result.
   * The effect and the save are not atomic: the effect can run again.
   */
  step<A, E, R>(
    key: string,
    schema: Schema.Codec<A, unknown>,
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E | LeaseLost | SdkError | Schema.SchemaError, R | Native>
}

export interface Options<I, E, R> {
  /** Key namespace. Keep it stable while records exist. */
  readonly name: string
  /** Name of the worker task module. */
  readonly task: string
  /** Version of `input`, checkpoints and the meaning of `run`. */
  readonly version: number
  readonly input: Schema.Codec<I, unknown>
  readonly run: (input: I, context: StepContext) => Effect.Effect<Next, E, R>
  /** Must exceed the longest expected invocation. Default 60. */
  readonly leaseSeconds?: number
  /** Claims without a continuation before the record fails. Default 5. */
  readonly maxAttempts?: number
  /** First retry delay, doubled per attempt up to an hour. Default 30. */
  readonly retryDelay?: number
  /** TTL of finished records. Omit to keep them, and their ids, forever. */
  readonly retainSeconds?: number
}

const integer = (value: number, min: number, max: number) =>
  Number.isSafeInteger(value) && value >= min && value <= max

// Order-independent comparison of JSON values.
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  )

const now = Effect.map(Clock.currentTimeMillis, (ms) => Math.floor(ms / 1000))

export function sweepContract(task: string) {
  return contract(task, Sweep, SweepResult)
}

export function workflow<I, E = never, R = never>(options: Options<I, E, R>) {
  const {
    name,
    version,
    leaseSeconds = 60,
    maxAttempts = 5,
    retryDelay = 30,
    retainSeconds,
  } = options
  if (
    !/^[A-Za-z0-9_]{1,32}$/.test(name) ||
    !integer(version, 1, Number.MAX_SAFE_INTEGER) ||
    !integer(leaseSeconds, 1, 86400) ||
    !integer(maxAttempts, 1, 1000) ||
    !integer(retryDelay, 0, 3600) ||
    (retainSeconds !== undefined && !integer(retainSeconds, 1, 2592000))
  )
    throw new Error("Invalid workflow options")

  const worker: Contract<(typeof Wake)["Type"], (typeof WorkResult)["Type"]> = contract(
    options.task,
    Wake,
    WorkResult,
  )
  const rows = store("kv", "wf:" + name, Row)
  const cursors = store("kv", "wfc", Cursor)

  const checkId = (id: string) =>
    /^[A-Za-z0-9_.-]{1,64}$/.test(id)
      ? Effect.void
      : Effect.fail({ _tag: "InvalidWorkflowId" } as const)

  const get = (id: string) => Effect.andThen(checkId(id), rows.get(id, true))

  const isDue = (row: WorkflowRecord, time: number) =>
    (row.status === "pending" && row.dueAt <= time) ||
    (row.status === "running" && row.lease !== null && row.lease.until <= time)

  // A lost or rejected enqueue is repaired by `recover`, so it is not an error.
  const wake = (id: string, delay = 0) =>
    delay > 86400
      ? Effect.succeed(false)
      : enqueue(worker, { version: 1, id }, delay > 0 ? { delay } : undefined).pipe(
          Effect.as(true),
          Effect.catchTag("TaskError", () => Effect.succeed(false)),
        )

  const start = (id: string, input: I) =>
    Effect.gen(function* () {
      yield* checkId(id)
      const encoded = yield* Schema.decodeUnknownEffect(Schema.Json)(
        yield* Schema.encodeEffect(options.input)(input),
      )
      const time = yield* now
      const created = yield* rows.add(id, {
        format: 1,
        version,
        id,
        input: encoded,
        status: "pending",
        dueAt: time,
        lease: null,
        attempts: 0,
        checkpoints: {},
        output: null,
      })
      if (created) return { created, enqueued: yield* wake(id) }
      const row = yield* rows.get(id, true)
      // `row` is null only if a finished record expired between the two calls.
      if (row === null || row.version !== version || canonical(row.input) !== canonical(encoded))
        return yield* Effect.fail({ _tag: "WorkflowConflict", id } as const)
      return { created, enqueued: isDue(row, time) ? yield* wake(id) : false }
    })

  const execute = (payload: (typeof Wake)["Type"]) =>
    Effect.gen(function* () {
      const { id } = yield* Schema.decodeUnknownEffect(Wake)(payload)
      const done = (status: WorkStatus) => ({ status })
      const found = yield* get(id)
      if (found === null) return done("missing")
      if (found.version !== version) return done("incompatible")
      if (found.status === "completed" || found.status === "failed") return done("finished")
      const claimedAt = yield* now
      if (!isDue(found, claimedAt)) return done(found.status === "running" ? "busy" : "not-due")

      const finish = (
        row: WorkflowRecord,
        status: "completed" | "failed",
        output: Schema.Json,
      ) => ({
        ...row,
        status,
        output,
        lease: null,
        checkpoints: {},
      })
      // Only reachable through an expired lease: the previous owners never reported back.
      if (found.attempts >= maxAttempts) {
        const result = yield* rows.compareAndSwap(
          id,
          found,
          finish(found, "failed", null),
          retainSeconds,
        )
        return done(result.ok ? "failed" : "busy")
      }

      const token = crypto.randomUUID()
      let current: WorkflowRecord = {
        ...found,
        status: "running",
        lease: { token, until: claimedAt + leaseSeconds },
        attempts: found.attempts + 1,
      }
      if (!(yield* rows.compareAndSwap(id, found, current)).ok) return done("busy")

      // Every write after the claim is fenced by both the token and the lease deadline.
      const update = (change: (row: WorkflowRecord) => WorkflowRecord, ttl?: number) =>
        Effect.gen(function* () {
          const lost: LeaseLost = { _tag: "LeaseLost", id }
          while (true) {
            if (current.lease === null || current.lease.until <= (yield* now))
              return yield* Effect.fail(lost)
            const next = change(current)
            const result = yield* rows.compareAndSwap(id, current, next, ttl)
            if (result.ok) {
              current = next
              return
            }
            // Parallel steps of this owner may race each other; anyone else is fatal.
            if (result.value?.lease?.token !== token) return yield* Effect.fail(lost)
            current = result.value
          }
        })

      const context: StepContext = {
        id,
        attempt: current.attempts,
        step: <A, SE, SR>(
          key: string,
          schema: Schema.Codec<A, unknown>,
          effect: Effect.Effect<A, SE, SR>,
        ) =>
          Effect.gen(function* () {
            if (!/^[A-Za-z0-9_.-]{1,64}$/.test(key) || key === "__proto__")
              return yield* Effect.die(new Error("Invalid checkpoint key"))
            const saved = () =>
              Object.hasOwn(current.checkpoints, key)
                ? Schema.decodeUnknownEffect(schema)(current.checkpoints[key])
                : null
            const before = saved()
            if (before) return yield* before
            const value = yield* effect
            const encoded = yield* Schema.decodeUnknownEffect(Schema.Json)(
              yield* Schema.encodeEffect(schema)(value),
            )
            // The first saved value wins.
            yield* update((row) =>
              Object.hasOwn(row.checkpoints, key)
                ? row
                : { ...row, checkpoints: { ...row.checkpoints, [key]: encoded } },
            )
            return yield* saved()!
          }),
      }

      const attempt = Effect.gen(function* () {
        const input = yield* Schema.decodeUnknownEffect(options.input)(current.input)
        const next = yield* options.run(input, context)
        if (next._tag === "Continue" && !integer(next.delay, 0, 31536000))
          return yield* Effect.die(new Error("Invalid continuation delay"))
        return next
      })

      return yield* Effect.gen(function* () {
        const exit = yield* Effect.exit(attempt)
        if (Exit.isFailure(exit)) {
          const spent = current.attempts >= maxAttempts
          const delay = Math.min(retryDelay * 2 ** (current.attempts - 1), 3600)
          const time = yield* now
          yield* update(
            (row) =>
              spent
                ? finish(row, "failed", null)
                : { ...row, status: "pending", lease: null, dueAt: time + delay },
            spent ? retainSeconds : undefined,
          )
          yield* Effect.logError("Workflow attempt failed", exit.cause)
          if (spent) return done("failed")
          yield* wake(id, delay)
          return done("retry")
        }
        const next = exit.value
        if (next._tag === "Complete") {
          yield* update((row) => finish(row, "completed", next.output), retainSeconds)
          return done("completed")
        }
        const time = yield* now
        yield* update((row) => ({
          ...row,
          status: "pending",
          lease: null,
          attempts: 0,
          dueAt: time + next.delay,
        }))
        yield* wake(id, next.delay)
        return done("continued")
      }).pipe(Effect.catchIf(isLeaseLost, () => Effect.succeed(done("stale"))))
    })

  /**
   * Enqueues due and expired records, `pages` pages of `limit` keys at a time.
   * The scan position is persisted, so successive calls walk the whole namespace.
   */
  const recover = ({ limit = 50, pages = 1 }: { limit?: number; pages?: number } = {}) =>
    Effect.gen(function* () {
      if (!integer(limit, 1, 100) || !integer(pages, 1, 100))
        return yield* Effect.fail({ _tag: "InvalidPage" } as const)
      const total = { scanned: 0, enqueued: 0, failed: 0, invalid: 0, more: false }
      let cursor = (yield* cursors.get(name, true))?.cursor ?? null
      for (let page = 0; page < pages; page++) {
        const from = cursor
        const result = yield* request("kv.entries", (sdk) =>
          sdk.kv.entries({ prefix: "wf:" + name + ":", limit, cursor: from }),
        ).pipe(
          // Never stay stuck on a cursor the platform no longer accepts.
          Effect.tapError(() => cursors.set(name, { cursor: null })),
        )
        const time = yield* now
        for (const [, value] of result.entries) {
          total.scanned++
          const row = yield* Schema.decodeUnknownEffect(Row)(value).pipe(
            Effect.catch(() => Effect.succeed(null)),
          )
          if (row === null || row.version !== version) total.invalid++
          else if (isDue(row, time)) {
            if (yield* wake(row.id)) total.enqueued++
            else total.failed++
          }
        }
        cursor = result.cursor
        yield* cursors.set(name, { cursor })
        if (cursor === null) break
      }
      total.more = cursor !== null
      return total
    })

  return { contract: worker, start, execute, recover, get }
}

function isLeaseLost(error: unknown): error is LeaseLost {
  return (
    error !== null && typeof error === "object" && "_tag" in error && error._tag === "LeaseLost"
  )
}
