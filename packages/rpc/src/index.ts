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
  if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    throw new Error("Invalid endpoint or task name")
  return Object.freeze({ name, input, output })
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
  const keys = Object.keys(value)
  if (Array.isArray(value)) {
    if (keys.length !== value.length || keys.some((key, i) => key !== String(i)))
      throw new TypeError("Expected a dense JSON array")
  } else {
    const proto = Object.getPrototypeOf(value)
    if (proto !== null && Object.getPrototypeOf(proto) !== null)
      throw new TypeError("Expected plain JSON object")
  }
  // Accessors or custom serializers can change the value between validation and transmission.
  if (
    Object.getOwnPropertySymbols(value).some((key) =>
      Object.prototype.propertyIsEnumerable.call(value, key),
    )
  )
    throw new TypeError("Expected JSON string keys")
  for (let proto: object | null = value; proto; proto = Object.getPrototypeOf(proto)) {
    const hook = Object.getOwnPropertyDescriptor(proto, "toJSON")
    if (hook && (!("value" in hook) || typeof hook.value === "function"))
      throw new TypeError("Unexpected JSON serializer")
  }
  stack.add(value)
  try {
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !("value" in descriptor)) throw new TypeError("Unexpected JSON accessor")
      assertJson(descriptor.value, stack)
    }
  } finally {
    stack.delete(value)
  }
}

export function payload(value: unknown): Record<string, unknown> {
  if (value === null || Array.isArray(value) || typeof value !== "object")
    throw new TypeError("Expected object payload")
  assertJson(value)
  return value as Record<string, unknown>
}

export const encodePayload = <I>(schema: Schema.Codec<I, unknown>, input: NoInfer<I>) =>
  Schema.encodeEffect(schema)(input).pipe(
    Effect.flatMap((encoded) =>
      Effect.try({
        try: () => payload(encoded),
        catch: (cause) => ({ _tag: "InvalidPayload", cause }) as const,
      }),
    ),
  )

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
      const body = yield* encodePayload(spec.input, input)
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
      yield* Effect.try({
        try: () => assertJson(response),
        catch: (cause) => ({ _tag: "InvalidResponse", cause }) as const,
      })
      return yield* Schema.decodeUnknownEffect(spec.output)(response)
    })
