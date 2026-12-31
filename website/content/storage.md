# Database and storage

Each bot owns its database, persistent KV and evictable cache. Choose storage based on consistency and retention needs.

## SQLite

Declare tables once in `src/schema.ts`. The compiler preserves a canonical module for table descriptors.

```ts
import { table, integer } from "sdk/db"

export const counters = table("counters", {
  id: integer("id").primaryKey(),
  seen: integer("seen").notNull().default(0),
})
```

Import tables from the relative schema.js path. Use `query(db => db.select().from(counters).all())` from teleffect/sdk to run the asynchronous query. Deploying code does not apply database changes. Preview migrations separately.

## KV and cache

```ts
import * as Schema from "effect/Schema"
import { store, counter } from "teleffect/sdk"

const names = store("kv", "names", Schema.String)
const hits = counter("cache", "hits")

// Inside an Effect generator
yield * names.add("42", "Alex")
const name = yield * names.get("42", true)
const count = yield * hits.incr("42", 1, 60)
```

The namespace and key together must fit 128 characters. Values must be non-null JSON up to 64 KiB. A TTL is between one second and 30 days. Cache entries may disappear earlier.

## Avoid lost writes

Ordinary KV reads can lag. Use consistent reads sparingly and prefer atomic add, incr or compareAndSwap for competing invocations. Do not assume transactions across services.
