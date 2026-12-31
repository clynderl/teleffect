import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

export interface Measurement {
  readonly name: string
  readonly durationMs: number
  readonly outcome: "success" | "failure"
}

// Keep payloads, user identity and exception details out of measurements.
export function measure(name: string, record: (event: Measurement) => void) {
  return <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const start = yield* Clock.currentTimeNanos
      return yield* program.pipe(
        Effect.withSpan(name),
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const end = yield* Clock.currentTimeNanos
            const event: Measurement = {
              name,
              durationMs: Number(end - start) / 1e6,
              outcome: Exit.isSuccess(exit) ? "success" : "failure",
            }
            // A broken observer must not turn a successful side effect into a retry.
            yield* Effect.try({ try: () => record(event), catch: () => null }).pipe(Effect.ignore)
          }),
        ),
      )
    })
}
