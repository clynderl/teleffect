import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { AuthUser, refuse } from "@teleffect/runtime"
import { store } from "@teleffect/runtime/sdk"
import { Revision, Text } from "./contracts.js"

export const notes = store(
  "kv",
  "notes:v1",
  Schema.Struct({ owner: Schema.Int, text: Text, revision: Revision }),
)
export const retention = 7 * 24 * 60 * 60

export const ownedNote = (id: string) =>
  Effect.gen(function* () {
    const user = yield* AuthUser
    const row = yield* notes.get(id, true)
    // The same refusal prevents callers from discovering other users' note ids.
    if (!row || row.owner !== user.id) return yield* refuse("NOT_FOUND", "Note unavailable.")
    return row
  })
