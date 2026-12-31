import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { contract } from "@teleffect/rpc"
import { bot } from "@teleffect/runtime"
import { task } from "@teleffect/runtime/native"
import { Sdk, request, store } from "@teleffect/runtime/sdk"

const Inspect = contract(
  "inspectSdk",
  Schema.Struct({ version: Schema.Literal(1) }),
  Schema.Struct({ bot: Schema.Boolean, storage: Schema.Boolean, queue: Schema.Boolean }),
)
export default task(Inspect, () =>
  Effect.gen(function* () {
    const sdk = yield* Sdk
    const me = yield* bot("getMe")
    yield* request("kv.get", (s) => s.kv.get("teleffect:probe"))
    yield* request("cache.get", (s) => s.cache.get("teleffect:probe"))
    const rows = store("kv", "teleffect:diagnostics", Schema.Json)
    yield* rows.list({ limit: 1 })
    yield* rows.entries({ limit: 1 })
    return { bot: me.is_bot, storage: true, queue: typeof sdk.tasks.enqueue === "function" }
  }),
)
