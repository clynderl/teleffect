import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

export interface Contract<I, O> {
  readonly name: string
  readonly input: Schema.Codec<I, unknown>
  readonly output: Schema.Codec<O, unknown>
}

export function contract<I, O>(
  name: string,
  input: Schema.Codec<I, unknown>,
  output: Schema.Codec<O, unknown>,
): Contract<I, O> {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("Invalid endpoint or task name")
  return { name, input, output }
}

export function assertJson(value: unknown, stack = new Set<object>()): void {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return
  if (typeof value !== "object" || stack.has(value))
    throw new TypeError("Expected finite, acyclic JSON")
  stack.add(value)
  if (Array.isArray(value)) {
    for (const item of value) assertJson(item, stack)
  } else {
    const proto = Object.getPrototypeOf(value)
    if (proto !== null && Object.getPrototypeOf(proto) !== null)
      throw new TypeError("Expected plain JSON object")
    for (const item of Object.values(value)) assertJson(item, stack)
  }
  stack.delete(value)
}

export function payload(value: unknown): Record<string, unknown> {
  if (value === null || Array.isArray(value) || typeof value !== "object")
    throw new TypeError("Expected object payload")
  assertJson(value)
  return value as Record<string, unknown>
}

export interface Transport {
  call(
    name: string,
    input: Record<string, unknown>,
    callback: (
      error: { type: string; message: string; parameters?: Record<string, unknown> } | null,
      result?: unknown,
    ) => void,
  ): void
}

export const client =
  (transport: Transport) =>
  <I, O>(spec: Contract<I, O>, input: NoInfer<I>) =>
    Effect.gen(function* () {
      const encoded = yield* Schema.encodeEffect(spec.input)(input)
      const body = yield* Effect.try({
        try: () => payload(encoded),
        catch: (cause) => ({ _tag: "InvalidPayload", cause }) as const,
      })
      const response = yield* Effect.tryPromise({
        try: () =>
          new Promise<unknown>((resolve, reject) =>
            transport.call(spec.name, body, (error, result) =>
              error ? reject(error) : resolve(result),
            ),
          ),
        catch: (cause: unknown) => {
          if (
            cause &&
            typeof cause === "object" &&
            "type" in cause &&
            cause.type === "ENDPOINT_ERROR"
          ) {
            const err = cause as { message?: string; parameters?: Record<string, unknown> }
            return {
              _tag: "EndpointError",
              message: err.message,
              code: err.parameters?.code,
              parameters: err.parameters,
            } as const
          }
          return { _tag: "TransportError", cause } as const
        },
      })
      return yield* Schema.decodeUnknownEffect(spec.output)(response)
    })
