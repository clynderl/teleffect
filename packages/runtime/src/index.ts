import { Sdk, type Native } from "./sdk.js"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import type { User, Update } from "@grammyjs/types"
import type { Api } from "sdk"
import { payload, type Contract } from "@teleffect/rpc"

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
export const live = (sdk: Native, info: InvocationInfo) =>
  Layer.mergeAll(
    Layer.succeed(Invocation, info),
    Layer.succeed(Sdk, sdk),
    Layer.succeed(BotApi, sdk.api),
    Layer.succeed(Tasks, sdk.tasks),
  )

export function bot<M extends keyof Api>(method: M, ...args: Parameters<Api[M]>) {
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

export const enqueue = <I, O>(spec: Contract<I, O>, input: NoInfer<I>, timing?: Timing) =>
  Effect.gen(function* () {
    const tasks = yield* Tasks
    const encoded = yield* Schema.encodeEffect(spec.input)(input)
    const delay =
      timing?.at !== undefined ? timing.at - Math.floor(Date.now() / 1000) : timing?.delay
    if (
      timing &&
      (delay === undefined ||
        !Number.isSafeInteger(delay) ||
        delay < 0 ||
        delay > 86400 ||
        (timing.at !== undefined && timing.delay !== undefined))
    )
      return yield* Effect.fail({ _tag: "InvalidTiming" } as const)
    return yield* Effect.tryPromise({
      try: () => tasks.enqueue(spec.name, payload(encoded), timing),
      catch: (cause) => ({ _tag: "TaskError", cause }) as const,
    })
  })

export type Services = InvocationInfo | Api | TasksApi | Native | Scope.Scope
export const refuse = (code: string, description: string) =>
  Effect.fail({ _tag: "PublicError", code, description } as const)
