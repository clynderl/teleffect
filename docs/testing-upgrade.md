# Clocks, counters and failures in local tests

Teleffect 0.3 supports a shared test clock and exact integer counters.

## Share one clock

`sandbox` accepts a third argument with `nowMs`, a function that returns Unix milliseconds. `memoryStore` accepts the same object, so handlers and TTL expiry advance together.

```js
import { sandbox } from "teleffect/testing"
import { memoryStore } from "teleffect/testing/storage"

let ms = Date.parse("2027-01-10T08:00:00Z")
const clock = { nowMs: () => ms }
const kv = memoryStore(clock)
const app = sandbox(sources, { sdk: { kv } }, clock)

ms += 60_000 // one minute later, for the handlers and the store
```

- Pass the same `clock` to several sandboxes to test concurrent isolates.
- `nowMs` controls `Date.now()`, `new Date()` and `Date()`, including at module load. Dates with arguments, static methods, `instanceof` and subclasses behave as usual. The host `Date` is unchanged.
- Other time sources, such as `Temporal.Now` and `Intl.DateTimeFormat().format()` without an argument, still use the host clock.
- Advancing the clock does not run delayed tasks. Invoke the recorded job yourself.
- `memoryStore(() => seconds)` still takes a function in **seconds**. The `nowMs` option is in milliseconds. With no argument, the store uses the host clock.

## Count past 2^53 − 1

`memoryStore` keeps counters as exact signed 64-bit integers. Reads follow the platform: a value outside the safe number range comes back rounded unless you pass `{ bigint: true }`. Values inside the safe range are always numbers.

```js
const kv = memoryStore()
await kv.set("total", Number.MAX_SAFE_INTEGER)
await kv.incr("total", 2, { bigint: true }) // 9007199254740993n
await kv.get("total") // 9007199254740992, rounded
await kv.decr("total", 2, { bigint: true }) // 9007199254740991
```

- The option works with `get`, `getMany`, `incr`, `decr`, `compareAndSwap` and `entries`. The `counter` helper from `teleffect/sdk` already sets it.
- You can write a `bigint` as a top-level value or use one as `expected`. Comparison is exact, so a rounded number does not match the stored counter.
- `delta` must be a safe integer number. Fractions, larger numbers and `bigint` deltas are rejected. Earlier versions of the fixture accepted fractions.
- `incr` applies `ttl` only when it creates the key. With `create: false`, a missing key stays missing and the result is `null`. `decr` never creates a key.
- A result outside −2^63 to 2^63 − 1 throws `RangeError` and leaves the value and TTL unchanged.

The [Telegram SDK documentation](https://core.telegram.org/bots/serverless/) describes 64-bit counters, negative values and the `bigint` option. It does not say what happens on overflow. The `RangeError` is a choice made by this fixture, so do not rely on it in production.

The fixture also accepts `ttl` together with `create: false`. The SDK reference says the platform rejects that combination with a `TypeError`.

## Inject failures

Wrap a store or API method to reproduce a failure. The [tests](../tests/testing-upgrade.test.mjs) contain runnable versions of these three cases.

**Slow 429.** Advance the clock before throwing. The handler should measure `retry_after` from the time it receives the refusal.

```js
const api = {
  sendMessage: async () => {
    ms += 5000
    throw Object.assign(Error("Too Many Requests"), {
      code: 429,
      parameters: { retry_after: 90 },
    })
  },
}
```

**Empty page with a cursor.** Only `cursor: null` ends a listing. Return an empty first page to check that the caller continues and passes the cursor back unchanged.

```js
const paged = {
  ...kv,
  entries: async (page) =>
    page.cursor === "opaque/1"
      ? kv.entries({ ...page, cursor: null })
      : { entries: [], cursor: "opaque/1" },
}
```

**Lost response.** Commit the write, then throw. The caller cannot tell whether it succeeded and should read the current value before repeating the operation.

```js
const flaky = {
  ...kv,
  compareAndSwap: async (...args) => {
    await kv.compareAndSwap(...args)
    throw Error("response lost")
  },
}
```
