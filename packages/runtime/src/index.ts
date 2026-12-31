import { Sdk, type Native } from "./sdk.js"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import type { User, Update } from "@grammyjs/types"
import type { Api } from "sdk"
import { encodePayload, type Contract } from "@teleffect/rpc"

export type Timing = { delay: number; at?: never } | { at: number; delay?: never }
export interface TaskContext {
  name: string
  enqueued_at: number
  run_at: number
  schedule?: { name: string; time: number }
}
export type InvocationInfo =
  | { kind: "handler"; update: Update }
  | { kind: "endpoint"; initData: { user: User } }
  | { kind: "task"; task: Partial<TaskContext> }
export const Invocation = Context.Service<InvocationInfo>("teleffect/Invocation")
export const AuthUser = Context.Service<User>("teleffect/AuthUser")

export interface TasksApi {
  enqueue(name: string, input: Record<string, unknown>, timing?: Timing): Promise<void>
}
export const Tasks = Context.Service<TasksApi>("teleffect/Tasks")
export const BotApi = Context.Service<Api>("teleffect/BotApi")
export type { Native } from "./sdk.js"
export const live = (
  sdk: Native,
  info: InvocationInfo,
): Layer.Layer<InvocationInfo | Native | Api | TasksApi> =>
  Layer.mergeAll(
    Layer.succeed(Invocation, info),
    Layer.succeed(Sdk, sdk),
    Layer.succeed(BotApi, sdk.api),
    Layer.succeed(Tasks, sdk.tasks),
  )

export interface BotApiError<M extends keyof Api = keyof Api> {
  readonly _tag: "BotApiError"
  readonly method: M
  readonly code: number
  readonly description: string
  readonly parameters: import("sdk").BotApiError["parameters"]
  readonly retryAfter: number | undefined
  readonly cause: unknown
}
export function bot<M extends keyof Api>(
  method: M,
  ...args: Parameters<Api[M]>
): Effect.Effect<Awaited<ReturnType<Api[M]>>, BotApiError<M>, Api> {
  return Effect.gen(function* () {
    const api = yield* BotApi
    const call = api[method] as (...params: Parameters<Api[M]>) => ReturnType<Api[M]>
    return yield* Effect.tryPromise({
      try: () => call.apply(api, args) as Promise<Awaited<ReturnType<Api[M]>>>,
      catch: (cause: unknown) => {
        const e = cause as Partial<import("sdk").BotApiError> | null
        if (typeof e?.code !== "number" || typeof e.description !== "string") throw cause
        return {
          _tag: "BotApiError",
          method,
          code: e.code,
          description: e.description,
          parameters: e.parameters,
          retryAfter: e.parameters?.retry_after,
          cause,
        } as const
      },
    })
  })
}

export interface TaskError {
  readonly _tag: "TaskError"
  readonly cause: unknown
  readonly type?: string
  readonly description?: string
  readonly parameters?: Record<string, unknown>
}
function taskError(cause: unknown): TaskError {
  const error = cause as Partial<TaskError> | null
  if (typeof error?.type !== "string" || typeof error.description !== "string")
    return { _tag: "TaskError", cause }
  return {
    _tag: "TaskError",
    cause,
    type: error.type,
    description: error.description,
    parameters: error.parameters,
  }
}

function validTiming(timing: Timing, now: number) {
  if (!timing || typeof timing !== "object" || Array.isArray(timing)) return false
  if (Object.keys(timing).some((key) => key !== "delay" && key !== "at")) return false
  const { delay, at } = timing
  if (at !== undefined)
    return delay === undefined && Number.isSafeInteger(at) && at >= now && at <= now + 86400
  return delay !== undefined && Number.isSafeInteger(delay) && delay >= 0 && delay <= 86400
}

export const enqueue = <I, O>(spec: Contract<I, O>, input: NoInfer<I>, timing?: Timing) =>
  Effect.gen(function* () {
    const tasks = yield* Tasks
    const body = yield* encodePayload(spec.input, input)
    if (
      timing !== undefined &&
      !validTiming(timing, Math.floor((yield* Clock.currentTimeMillis) / 1000))
    )
      return yield* Effect.fail({ _tag: "InvalidTiming" } as const)
    return yield* Effect.tryPromise({
      try: () => tasks.enqueue(spec.name, body, timing),
      catch: taskError,
    })
  })

export type Services = InvocationInfo | Api | TasksApi | Native | Scope.Scope

// The tag alone must not make arbitrary data returned by another service public.
const publicError = Symbol("teleffect/refuse")
export interface PublicError {
  readonly _tag: "PublicError"
  readonly code: string
  readonly description: string
}
export const refuse = (code: string, description: string): Effect.Effect<never, PublicError> =>
  Effect.fail(
    Object.freeze({ _tag: "PublicError", code, description, [publicError]: true } as const),
  )

export const isPublicError = (error: unknown): error is PublicError =>
  error !== null && typeof error === "object" && publicError in error && error[publicError] === true
