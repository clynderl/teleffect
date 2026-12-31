import { isDeepStrictEqual } from "node:util"

// Mutations complete synchronously before the promise resolves, as one atomic step.
export function memoryStore(now = () => Date.now() / 1000) {
  const rows = new Map<string, { value: unknown; expires: number }>()
  function read(key: string) {
    const row = rows.get(key)
    if (!row) return null
    if (row.expires <= now()) {
      rows.delete(key)
      return null
    }
    return structuredClone(row.value)
  }
  function put(key: string, value: unknown, opts?: { ttl?: number }) {
    rows.set(key, {
      value: structuredClone(value),
      expires: opts?.ttl ? now() + opts.ttl : Infinity,
    })
  }
  function increment(key: string, delta: number, options?: { ttl?: number; create?: boolean }) {
    const value = read(key)
    if (value === null && options?.create === false) return null
    if (value !== null && (typeof value !== "number" || !Number.isInteger(value)))
      throw Error("Invalid integer")
    const next = (value ?? 0) + delta
    const row = rows.get(key)
    if (row) row.value = next
    else put(key, next, options)
    return next
  }
  type Page = { prefix?: string; limit?: number; cursor?: string | null }
  function list({ prefix = "", limit = 100, cursor = null }: Page = {}) {
    const all = [...rows.keys()]
      .filter((k) => k.startsWith(prefix) && (!cursor || k > cursor) && read(k) !== null)
      .sort()
    const keys = all.slice(0, limit)
    return { keys, cursor: all.length > keys.length ? keys.at(-1)! : null }
  }
  return {
    get: async (key: string) => read(key),
    getMany: async (keys: string[]) => keys.map(read),
    set: async (...args: Parameters<typeof put>) => put(...args),
    add: async (...args: Parameters<typeof put>) => {
      if (read(args[0]) !== null) return false
      put(...args)
      return true
    },
    replace: async (...args: Parameters<typeof put>) => {
      if (read(args[0]) === null) return false
      put(...args)
      return true
    },
    delete: async (key: string) => read(key) !== null && rows.delete(key),
    incr: async (key: string, delta = 1, opts?: { ttl?: number; create?: boolean }) =>
      increment(key, delta, opts),
    decr: async (key: string, delta = 1) => increment(key, -delta, { create: false }),
    compareAndSwap: async (
      key: string,
      expected: unknown,
      value: unknown,
      opts?: { ttl?: number },
    ) => {
      const ok = isDeepStrictEqual(read(key), structuredClone(expected))
      if (ok) put(key, value, opts)
      return { ok, value: read(key) }
    },
    list: async (opts?: Page) => list(opts),
    entries: async (opts?: Page) => {
      const { keys, cursor } = list(opts)
      return { entries: keys.map((k) => [k, read(k)] as [string, unknown]), cursor }
    },
  }
}
