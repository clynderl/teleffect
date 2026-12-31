import { isDeepStrictEqual } from "node:util"

const MIN = -(2n ** 63n)
const MAX = 2n ** 63n - 1n
const fits = (value: bigint) => value >= MIN && value <= MAX

type Write = { ttl?: number }
type Read = { bigint?: boolean }
type Increment = Write & { create?: boolean }
type Row = { value: unknown; expires: number }
/** Pass the same object to `sandbox` and `memoryStore` to share one clock. */
export interface ClockOptions {
  /** Current time in Unix milliseconds. Defaults to the host clock. */
  readonly nowMs?: () => number
}

// Integers have one stored form. It is a number in the safe range and a bigint beyond it.
function normalize(value: unknown): unknown {
  if (typeof value === "bigint") {
    if (!fits(value)) throw RangeError("Integer outside the signed 64-bit range")
    const n = Number(value)
    return Number.isSafeInteger(n) ? n : value
  }
  if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)) {
    const n = BigInt(value)
    return fits(n) ? n : value
  }
  return structuredClone(value)
}
// Matches the platform. Large integers are rounded unless the caller asks for a bigint.
const present = (value: unknown, options?: Read) =>
  typeof value === "bigint" && !options?.bigint ? Number(value) : structuredClone(value)

// Mutations complete synchronously before the promise resolves, as one atomic step.
/**
 * In-memory KV or cache. A function argument returns the time in seconds.
 * An options object takes `nowMs` in milliseconds.
 */
export function memoryStore(clock: (() => number) | ClockOptions = {}) {
  // Expiry stays in the clock's own unit, so TTL boundaries are not affected by rounding.
  const seconds = typeof clock === "function"
  const now = seconds ? clock : (clock.nowMs ?? (() => Date.now()))
  const second = seconds ? 1 : 1000
  const rows = new Map<string, Row>()
  function live(key: string) {
    const row = rows.get(key)
    if (row && row.expires <= now()) {
      rows.delete(key)
      return undefined
    }
    return row
  }
  const read = (key: string, options?: Read) => {
    const row = live(key)
    return row ? present(row.value, options) : null
  }
  function put(key: string, value: unknown, opts?: Write) {
    rows.set(key, {
      value: normalize(value),
      expires: opts?.ttl ? now() + opts.ttl * second : Infinity,
    })
  }
  function increment(key: string, delta: number, options?: Increment & Read) {
    if (!Number.isSafeInteger(delta)) throw TypeError("Expected a safe integer delta")
    const row = live(key)
    if (!row && options?.create === false) return null
    const value = row ? row.value : 0
    if (typeof value !== "bigint" && (typeof value !== "number" || !Number.isInteger(value)))
      throw Error("Invalid integer")
    // normalize throws on overflow before anything is written.
    const next = normalize(BigInt(value) + BigInt(delta))
    if (row) row.value = next
    else put(key, next, options)
    return present(next, options) as number | bigint
  }
  async function incr(
    key: string,
    delta?: number,
    options?: Increment & { bigint?: false },
  ): Promise<number | null>
  async function incr(
    key: string,
    delta?: number,
    options?: Increment & Read,
  ): Promise<number | bigint | null>
  async function incr(key: string, delta = 1, options?: Increment & Read) {
    return increment(key, delta, options)
  }
  async function decr(
    key: string,
    delta?: number,
    options?: { bigint?: false },
  ): Promise<number | null>
  async function decr(key: string, delta?: number, options?: Read): Promise<number | bigint | null>
  async function decr(key: string, delta = 1, options?: Read) {
    return increment(key, -delta, { bigint: options?.bigint, create: false })
  }
  type Page = { prefix?: string; limit?: number; cursor?: string | null }
  function list({ prefix = "", limit = 100, cursor = null }: Page = {}) {
    const all = [...rows.keys()]
      .filter((k) => k.startsWith(prefix) && (!cursor || k > cursor) && live(k))
      .sort()
    const keys = all.slice(0, limit)
    return { keys, cursor: all.length > keys.length ? keys.at(-1)! : null }
  }
  return {
    get: async (key: string, opts?: Read) => read(key, opts),
    getMany: async (keys: string[], opts?: Read) => keys.map((key) => read(key, opts)),
    set: async (...args: Parameters<typeof put>) => put(...args),
    add: async (...args: Parameters<typeof put>) => {
      if (live(args[0])) return false
      put(...args)
      return true
    },
    replace: async (...args: Parameters<typeof put>) => {
      if (!live(args[0])) return false
      put(...args)
      return true
    },
    delete: async (key: string) => live(key) !== undefined && rows.delete(key),
    incr,
    decr,
    compareAndSwap: async (key: string, expected: unknown, value: unknown, opts?: Write & Read) => {
      const ok = isDeepStrictEqual(live(key)?.value ?? null, normalize(expected))
      if (ok) put(key, value, opts)
      return { ok, value: read(key, opts) }
    },
    list: async (opts?: Page) => list(opts),
    entries: async (opts?: Page & Read) => {
      const { keys, cursor } = list(opts)
      return { entries: keys.map((k) => [k, read(k, opts)] as [string, unknown]), cursor }
    },
  }
}
