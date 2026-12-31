# Milestones and design decisions

- [x] M0. Reproduce the five [research runs](research.md) and turn all 23 Effect probes into assertions.
- [x] M1. Compile a real playground, link generated modules in a restricted VM, test invocation boundaries and run read-only Telegram probes.
- [x] M2. Add typed SDK access, storage fixtures, RPC contracts and routing.
- [x] M3. Add a [reviewed deployment path](deployment.md), stage checks, static files, migration preview and an experimental Alchemy provider.
- [x] M4 prototype. Add [Vue hooks](vue.md), spans, opt-in measurements and [recoverable background work](workflow.md).
- [x] Verify deployment on an empty bot, delayed queue delivery, a KV compare-and-swap, key deletion and removal of temporary modules.
- [x] Compile and link server modules with Rolldown. Run the platform probes with the generated modules.
- [x] Verify React queries and mutations, Next.js static export and the Nuxt module with a simulated transport.
- [ ] Verify real Mini App authentication, recurring schedules, database mutations, storage contention, platform limits and the Alchemy integration against a real target.

## Runtime boundaries

The runtime exposes Effect services per invocation. Import the native wrappers only from server modules. A scoped finalizer runs when the invocation completes. No detached work should outlive it. Use `measure(name, record)` from @teleffect/runtime/telemetry for opt-in timing and outcome events with a synchronous observer. Keep names free of personal data.

Use `bot(method, ...args)` for typed Bot API calls, `query(db => ...)` for asynchronous DB terminals and `http(url, options)` with `bytes(response)` for SDK response streams. The raw Sdk service exposes native APIs, including KV pagination. The typed SDK facade supplements the grammY declaration package. No database transaction guarantee is assumed.

Use `store("kv", namespace, codec)` for persistent JSON data and `store("cache", namespace, codec)` for evictable values. Use atomic add, compareAndSwap or counter operations when invocations compete. KV reads may lag. Request a consistent single-key read with `get(key, true)` where needed. Key validation includes the namespace. The fixture models TTL and atomic writes, without service rate limits, replication delay or cache eviction.

RPC validates wire values on both ends. Encode Dates, BigInts and other rich types with explicit codecs. Use `refuse(code, description)` for public failures. User identity comes exclusively from the endpoint context. Reject unauthorized actions separately. The bot router runs middleware around the first matching route.

Native task times are integer seconds up to 24 hours ahead. No queue id, cancellation, ordering or automatic retry is assumed. Deployed code must understand outstanding payload versions. Scheduled ticks can be skipped. Leases and checkpoints cannot make external side effects exactly once.
