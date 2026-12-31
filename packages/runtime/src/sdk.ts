import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { assertJson } from "@teleffect/rpc"
import type { TasksApi } from "./index.js"

type Write = { ttl?: number }
type Read = { bigint?: boolean; consistent?: boolean }
export type Page = { prefix?: string; limit?: number; cursor?: string | null }
export interface Store {
  get(key: string, options?: Read): Promise<unknown>
  getMany(keys: string[], options?: Read): Promise<unknown[]>
  set(key: string, value: unknown, options?: Write): Promise<void>
  add(key: string, value: unknown, options?: Write): Promise<boolean>
  replace(key: string, value: unknown, options?: Write): Promise<boolean>
  delete(key: string): Promise<boolean>
  incr(
    key: string,
    delta?: number,
    options?: Write & { create?: boolean; bigint?: boolean },
  ): Promise<number | bigint | null>
  decr(key: string, delta?: number, options?: { bigint?: boolean }): Promise<number | bigint | null>
  compareAndSwap(
    key: string,
    expected: unknown,
    value: unknown,
    options?: Write & { bigint?: boolean },
  ): Promise<{ ok: boolean; value: unknown }>
}
export interface Persistent extends Store {
  list(options?: Page): Promise<{ keys: string[]; cursor: string | null }>
  entries(
    options?: Page & { bigint?: boolean },
  ): Promise<{ entries: [string, unknown][]; cursor: string | null }>
}
export type Native = typeof import("sdk") & { tasks: TasksApi; kv: Persistent; cache: Store }
export const Sdk = Context.Service<Native>("teleffect/Sdk")

export interface SdkError {
  readonly _tag: "SdkError"
  readonly operation: string
  readonly cause: unknown
  readonly type?: string
  readonly parameters?: Record<string, unknown>
  readonly retryAfter?: number
}

function sdkError(operation: string, cause: unknown): SdkError {
  const base = { _tag: "SdkError", operation, cause } as const
  if (
    typeof cause !== "object" ||
    cause === null ||
    !("type" in cause) ||
    typeof cause.type !== "string"
  )
    return base
  const params = "parameters" in cause ? cause.parameters : null
  const parameters =
    params && typeof params === "object" && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : undefined
  const delay = parameters?.retry_after
  return {
    ...base,
    type: cause.type,
    parameters,
    retryAfter:
      typeof delay === "number" && Number.isFinite(delay) && delay >= 0 ? delay : undefined,
  }
}

export function request<A>(operation: string, fn: (sdk: Native) => Promise<A>) {
  return Effect.flatMap(Sdk, (sdk) =>
    Effect.tryPromise({
      try: () => fn(sdk),
      catch: (cause) => sdkError(operation, cause),
    }),
  )
}
export const query = <A>(fn: (db: Native["db"]) => Promise<A>) => request("db", (sdk) => fn(sdk.db))
export const http = (...args: Parameters<Native["fetch"]>) =>
  request("fetch", (sdk) => sdk.fetch(...args))
export const bytes = (response: Pick<import("sdk").FetchResponse, "body">) =>
  Stream.fromAsyncIterable(response.body, (cause) => ({ _tag: "BodyError", cause }) as const)

function keyOf(namespace: string, key: string) {
  const full = namespace + ":" + key
  if (!namespace || !key || !/^[A-Za-z0-9_.:/-]{1,128}$/.test(full))
    throw Error("Invalid storage key")
  return full
}
function options(ttl?: number) {
  if (ttl === undefined) return {}
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 2592000) throw Error("Invalid ttl")
  return { ttl }
}
function validate(value: unknown) {
  assertJson(value)
  if (value === null || new TextEncoder().encode(JSON.stringify(value)).byteLength > 65536)
    throw Error("Expected non-null storage value up to 64 KiB")
  return value
}
/** The codec cannot reproduce the stored JSON. Retrying the same edit cannot fix this. */
export interface StorageSchemaMismatch {
  readonly _tag: "StorageSchemaMismatch"
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        sameJson((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  )
}

type Kind = "kv" | "cache"
function baseStore<A>(kind: Kind, namespace: string, schema: Schema.Codec<A, unknown>) {
  const encode = Schema.encodeEffect(schema)
  const decode = (value: unknown) =>
    value === null ? Effect.succeed(null) : Schema.decodeUnknownEffect(schema)(value)
  // Compare wire values, including nested fields that a Struct may strip on decode.
  const checked = (raw: unknown) =>
    Effect.gen(function* () {
      if (raw === null) return null
      const value = yield* Schema.decodeUnknownEffect(schema)(raw)
      const roundTrip = yield* encode(value)
      if (value === null || !sameJson(raw, roundTrip))
        return yield* Effect.fail<StorageSchemaMismatch>({ _tag: "StorageSchemaMismatch" })
      return value
    })
  const read = (key: string, consistent: boolean) =>
    request(kind + ".get", (sdk) =>
      sdk[kind].get(keyOf(namespace, key), kind === "kv" ? { consistent } : {}),
    )
  const write =
    <M extends "set" | "add" | "replace">(method: M) =>
    (key: string, data: A, ttl?: number) =>
      Effect.flatMap(encode(data), (v) =>
        request(
          kind + "." + method,
          (sdk) =>
            sdk[kind][method](keyOf(namespace, key), validate(v), options(ttl)) as Promise<
              Awaited<ReturnType<Store[M]>>
            >,
        ),
      )
  return {
    get: (key: string, consistent = false) => read(key, consistent).pipe(Effect.flatMap(decode)),
    /** One strong KV read. Fail before a write if encoding would lose data. */
    getForUpdate: (key: string) => read(key, true).pipe(Effect.flatMap(checked)),
    getMany: (keys: string[], consistent = false) =>
      request(kind + ".getMany", (sdk) => {
        if (keys.length > 100) throw Error("Too many keys")
        return sdk[kind].getMany(
          keys.map((k) => keyOf(namespace, k)),
          kind === "kv" ? { consistent } : {},
        )
      }).pipe(Effect.flatMap((rows) => Effect.forEach(rows, decode))),
    set: write("set"),
    add: write("add"),
    replace: write("replace"),
    delete: (key: string) =>
      request(kind + ".delete", (sdk) => sdk[kind].delete(keyOf(namespace, key))),
    compareAndSwap: (key: string, expected: A | null, data: A, ttl?: number) =>
      Effect.gen(function* () {
        const prev = expected === null ? null : yield* encode(expected)
        const next = yield* encode(data)
        const result = yield* request(kind + ".compareAndSwap", (sdk) =>
          sdk[kind].compareAndSwap(
            keyOf(namespace, key),
            expected === null ? null : validate(prev),
            validate(next),
            options(ttl),
          ),
        )
        return {
          ok: result.ok,
          value: yield* result.ok ? decode(result.value) : checked(result.value),
        }
      }),
  }
}
// Telegram cursors are opaque. Forward a single page per call, including empty pages.
function listing<A>(namespace: string, schema: Schema.Codec<A, unknown>) {
  function page(options: Page, max: number) {
    const { limit, cursor, prefix = "" } = options
    if (
      typeof prefix !== "string" ||
      (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > max)) ||
      (cursor != null && typeof cursor !== "string")
    )
      throw Error("Invalid KV page")
    const base = namespace + ":"
    const full = prefix ? keyOf(namespace, prefix) : base
    if (!namespace || !/^[A-Za-z0-9_.:/-]{1,127}$/.test(base)) throw Error("Invalid KV namespace")
    return {
      prefix: full,
      ...(limit === undefined ? {} : { limit }),
      ...(cursor === undefined ? {} : { cursor }),
    }
  }
  function local(key: string, prefix: string) {
    const id = key.slice(namespace.length + 1)
    if (!key.startsWith(prefix) || keyOf(namespace, id) !== key) throw Error("Unexpected KV key")
    return id
  }
  function next(cursor: string | null) {
    if (cursor !== null && typeof cursor !== "string") throw Error("Invalid KV cursor")
    return cursor
  }
  const decode = Schema.decodeUnknownEffect(schema)
  return {
    list: (options: Page = {}) =>
      request("kv.list", async (sdk) => {
        const args = page(options, 1000)
        const { keys, cursor } = await sdk.kv.list(args)
        return { keys: keys.map((key) => local(key, args.prefix)), cursor: next(cursor) }
      }),
    entries: (options: Page = {}) =>
      request("kv.entries", async (sdk) => {
        const args = page(options, 100)
        const { entries, cursor } = await sdk.kv.entries(args)
        return {
          entries: entries.map(([key, value]) => [local(key, args.prefix), value] as const),
          cursor: next(cursor),
        }
      }).pipe(
        Effect.flatMap(({ entries, cursor }) =>
          Effect.forEach(entries, ([key, value]) =>
            Effect.map(decode(value), (v) => [key, v] as [string, A]),
          ).pipe(Effect.map((entries) => ({ entries, cursor }))),
        ),
      ),
  }
}

type StoreApi<A> = ReturnType<typeof baseStore<A>>
export function store<A>(
  kind: "kv",
  namespace: string,
  schema: Schema.Codec<A, unknown>,
): StoreApi<A> & ReturnType<typeof listing<A>>
export function store<A>(
  kind: Kind,
  namespace: string,
  schema: Schema.Codec<A, unknown>,
): StoreApi<A>
export function store<A>(kind: Kind, namespace: string, schema: Schema.Codec<A, unknown>) {
  const common = baseStore(kind, namespace, schema)
  return kind === "kv" ? { ...common, ...listing(namespace, schema) } : common
}

export function counter(kind: Kind, namespace: string) {
  return {
    incr: (key: string, delta = 1, ttl?: number, create = true) =>
      request(kind + ".incr", (sdk) => {
        if (!Number.isSafeInteger(delta)) throw Error("Invalid delta")
        return sdk[kind].incr(keyOf(namespace, key), delta, {
          ...options(ttl),
          create,
          bigint: true,
        })
      }),
    decr: (key: string, delta = 1) =>
      request(kind + ".decr", (sdk) => {
        if (!Number.isSafeInteger(delta)) throw Error("Invalid delta")
        return sdk[kind].decr(keyOf(namespace, key), delta, { bigint: true })
      }),
  }
}
