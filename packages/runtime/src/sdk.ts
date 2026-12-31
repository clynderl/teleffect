import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { assertJson } from "@teleffect/rpc"
import type { TasksApi } from "./index.js"

type Write = { ttl?: number }
type Read = { bigint?: boolean; consistent?: boolean }
type Page = { prefix?: string; limit?: number; cursor?: string | null }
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

export function request<A>(operation: string, fn: (sdk: Native) => Promise<A>) {
  return Effect.flatMap(Sdk, (sdk) =>
    Effect.tryPromise({
      try: () => fn(sdk),
      catch: (cause) => ({ _tag: "SdkError", operation, cause }) as const,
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
type Kind = "kv" | "cache"
export function store<A>(kind: Kind, namespace: string, schema: Schema.Codec<A, unknown>) {
  const encode = Schema.encodeEffect(schema)
  const decode = (value: unknown) =>
    value === null ? Effect.succeed(null) : Schema.decodeUnknownEffect(schema)(value)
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
    get: (key: string, consistent = false) =>
      request(kind + ".get", (sdk) =>
        sdk[kind].get(keyOf(namespace, key), kind === "kv" ? { consistent } : {}),
      ).pipe(Effect.flatMap(decode)),
    getMany: (keys: string[]) =>
      request(kind + ".getMany", (sdk) => {
        if (keys.length > 100) throw Error("Too many keys")
        return sdk[kind].getMany(keys.map((k) => keyOf(namespace, k)))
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
        return { ok: result.ok, value: yield* decode(result.value) }
      }),
  }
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
