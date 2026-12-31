import * as Effect from "effect/Effect"
import { task } from "@teleffect/runtime/native"
import { Health } from "../contracts.js"
export default task(Health, () =>
  Effect.gen(function* () {
    yield* Effect.yieldNow
    const values = yield* Effect.all(
      [Effect.succeed(20), Effect.tryPromise(() => Promise.resolve(22))],
      { concurrency: 2 },
    )
    return { ok: true, answer: values[0] + values[1] }
  }),
)
