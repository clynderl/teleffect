import * as host from "sdk"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { User, Update } from "@grammyjs/types"
import { assertJson, payload, type Contract } from "@teleffect/rpc"
import {
  live,
  AuthUser,
  refuse,
  type InvocationInfo,
  type Services,
  type Native,
  type TaskContext,
} from "./index.js"

const sdk: Native = {
  api: host.api,
  EndpointError: host.EndpointError,
  tasks: (host as typeof host & Pick<Native, "tasks">).tasks,
}
function run<A, E>(info: InvocationInfo, program: Effect.Effect<A, E, Services>) {
  return Effect.runPromise(
    program.pipe(
      Effect.scoped,
      Effect.provide(live(sdk, info)),
      Effect.withSpan("telegram." + info.kind),
    ),
  )
}

export function handler<I, E, A>(
  schema: Schema.Codec<I, unknown>,
  fn: (input: I) => Effect.Effect<A, E, Services>,
) {
  return (input: unknown, ctx: { update: Update }) =>
    run(
      { kind: "handler", update: ctx.update },
      Schema.decodeUnknownEffect(schema)(input).pipe(Effect.flatMap(fn)),
    )
}

export function endpoint<I, O, E>(
  spec: Contract<I, O>,
  fn: (input: I) => Effect.Effect<NoInfer<O>, E, Services | User>,
) {
  return (input: unknown, ctx: { initData?: { user?: User } }) => {
    const user = ctx.initData?.user
    if (!user || !Number.isSafeInteger(user.id))
      throw new sdk.EndpointError("Missing identity", { code: "UNAUTHORIZED" })
    const program = Effect.gen(function* () {
      const body = yield* Effect.try({ try: () => payload(input), catch: () => null }).pipe(
        Effect.catch(() => refuse("BAD_INPUT", "Invalid input")),
      )
      const data = yield* Schema.decodeUnknownEffect(spec.input)(body).pipe(
        Effect.catch(() => refuse("BAD_INPUT", "Invalid input")),
      )
      const result = yield* fn(data)
      const encoded = yield* Schema.encodeEffect(spec.output)(result)
      assertJson(encoded)
      return encoded
    }).pipe(
      Effect.provideService(AuthUser, user),
      Effect.catch((e) => {
        if (
          e &&
          typeof e === "object" &&
          "_tag" in e &&
          e._tag === "PublicError" &&
          "code" in e &&
          "description" in e
        )
          return Effect.fail(new sdk.EndpointError(String(e.description), { code: e.code }))
        return Effect.die(e)
      }),
    )
    return run({ kind: "endpoint", initData: { ...ctx.initData, user } }, program)
  }
}

export function task<I, O, E>(
  spec: Contract<I, O>,
  fn: (input: I) => Effect.Effect<NoInfer<O>, E, Services>,
) {
  return (input: unknown, ctx: { task?: Partial<TaskContext> }) =>
    run(
      { kind: "task", task: ctx.task ?? {} },
      Effect.gen(function* () {
        const data = yield* Schema.decodeUnknownEffect(spec.input)(payload(input))
        const result = yield* fn(data)
        const encoded = yield* Schema.encodeEffect(spec.output)(result)
        assertJson(encoded)
        return encoded
      }),
    )
}
