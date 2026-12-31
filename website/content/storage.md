# Database and storage

Each bot owns a SQLite database, persistent KV and an evictable cache. Choose where to store a value based on how you will retrieve it and what happens if it disappears.

| Store  | Good fit                                                       | Important constraint                                       |
| ------ | -------------------------------------------------------------- | ---------------------------------------------------------- |
| SQLite | Search reminders by due time, join records or calculate totals | Schema changes need a separate migration.                  |
| KV     | Read one workflow by ID or claim a record atomically           | Ordinary reads can lag writes.                             |
| Cache  | Avoid recalculating a report or count recent requests          | Entries can disappear early. Keep durable state elsewhere. |

## SQLite

Declare named table exports in `src/schema.ts`. Teleffect compiles one canonical module so the platform and your queries use the same descriptors.

```ts
import { table, integer } from "sdk/db"

export const counters = table("counters", {
  id: integer("id").primaryKey(),
  seen: integer("seen").notNull().default(0),
})
```

From a handler, import the descriptor by its relative `.js` path. Give `query` the promise from the terminal operation. This helper reads at most one matching row.

```ts
import { eq } from "sdk/db"
import { query } from "teleffect/sdk"
import { counters } from "../schema.js"

export const readCounter = (id: number) =>
  query((db) => db.select().from(counters).where(eq(counters.id, id)).get())
```

Telegram’s [query builder](https://core.telegram.org/bots/serverless/#querying) converts column modes for table-bound queries. Raw SQL can return a timestamp as a number or JSON as text. Bind input values through parameters or the SDK’s tagged SQL template. Keep untrusted input out of raw SQL fragments.

The platform [disallows foreign keys](https://core.telegram.org/bots/serverless/#no-foreign-keys). Use ordinary ID columns, enforce ownership in application code and plan how to clean up dependent rows. Preview changes with `teleffect migrate-preview` and apply reviewed [migrations](https://core.telegram.org/bots/serverless/#migrations) separately. During a rollout, keep code compatible with the old schema until the migration completes.

## KV and cache

A typed store prefixes every key with its namespace and a colon. It encodes writes and decodes reads with the supplied Schema. The example creates a record only if the key is missing and uses a consistent read to see the current value.

```ts
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { counter, store } from "teleffect/sdk"

const names = store("kv", "names", Schema.String)
const hits = counter("cache", "hits")

export const visit = (id: string, firstName: string) =>
  Effect.gen(function* () {
    const created = yield* names.add(id, firstName)
    const name = yield* names.get(id, true)
    const count = yield* hits.incr(id, 1, 60)
    return { created, name, count }
  })
```

Choose distinct namespaces and stable key components. For `names.get("42")`, the stored key is `names:42`. A colon inside an ID can create an ambiguous namespace boundary. Keep IDs in a fixed format.

- The complete key allows 1–128 ASCII letters, digits, underscores, hyphens, periods, colons or slashes.
- The typed store accepts non-null JSON values up to 64 KiB. A missing value reads as `null`. `getMany` preserves input order and accepts up to 100 keys.
- An explicit TTL ranges from 1 to 2,592,000 seconds. Replacing a value without a TTL removes its previous expiry. Without a TTL, KV retains the value until deletion and cache retains it for at most 30 days.
- `incr` applies its TTL only when creating a counter. `decr` leaves a missing key absent. A large counter can return a bigint. Encode it explicitly before returning it from a JSON endpoint.

## Avoid lost writes

Use [atomic operations](https://core.telegram.org/bots/serverless/#atomic-operations) for competing workers. `add` creates only a missing key. `compareAndSwap` checks the expected value and writes a replacement in one operation.

```ts
import * as Schema from "effect/Schema"
import { store } from "teleffect/sdk"

const jobs = store("kv", "jobs", Schema.String)

export const claim = (jobId: string) => jobs.compareAndSwap(jobId, "queued", "running")
```

Continue only when the returned `ok` is true. On a mismatch, `value` gives the observed state. The claim covers one key. If a worker dies after claiming a job, a plain `running` marker can strand it forever. For recovery, record a lease deadline and check ownership before completion. See [durable workflows](/docs/workflow).

## Check a record before editing

Use `yield* jobs.getForUpdate(jobId)` to read the latest KV value and check that encoding the decoded value reproduces the stored JSON. This costs one read. Missing keys return `null`. Object key order does not matter. Array order, unknown nested fields and normalized strings do matter. The same check is available for cache without a consistency guarantee.

For example, an old deployment may read a record with an extra field. Its schema accepts the record but drops that field. A checked read fails with `StorageSchemaMismatch` before the app can write a partial replacement. Use a compatible schema or an explicit migration. An actual decoding error remains a Schema error.

Use the unmodified read result as the expected value of `compareAndSwap`. The read does not lock the key. A competing write still returns `ok: false` when the observed record round-trips. If the competing record loses information during decoding and encoding, the conditional operation now fails with `StorageSchemaMismatch`. Handle that failure separately from retryable conflicts, including in workflow steps. Plain `get` keeps its original decoding behavior.

## Page through KV

Use `list` for keys or `entries` for keys with decoded values. The example reads one page of decoded values. A stored key such as `orders:open:7` appears as `open:7` in the result.

```ts
import * as Schema from "effect/Schema"
import { store } from "teleffect/sdk"

const orders = store("kv", "orders", Schema.Struct({ total: Schema.Int }))

export const openOrders = (cursor: string | null = null) =>
  orders.entries({ prefix: "open:", limit: 25, cursor })
```

To continue, pass the returned cursor back with the same prefix. A short page can still have a next page. Stop only at `cursor === null`. Limit each invocation’s work and save progress for the next run.

Telegram supports [listing](https://core.telegram.org/bots/serverless/#listing-keys) only for persistent KV. A page holds up to 1,000 keys with `list` or 100 key-value pairs with `entries`.

## Handle service failures

Consistent reads and listings are rate-limited. On `RATE_LIMITED`, respect the service’s suggested delay and resume in a later invocation. On `LIMIT_EXCEEDED`, check key length, encoded size, TTL, batch size and capacity before retrying. A full KV store still permits deletes and overwrites of existing keys. See [Telegram’s storage errors](https://core.telegram.org/bots/serverless/#errors).

The SDK adapter preserves the original rejection in `SdkError.cause` and exposes `type`, `parameters` and `retryAfter` when supplied by the service. Handle Schema decoding failures separately, especially when older records can coexist with newer application code.
