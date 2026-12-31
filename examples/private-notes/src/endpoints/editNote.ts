import * as Effect from "effect/Effect"
import { refuse } from "@teleffect/runtime"
import { endpoint } from "@teleffect/runtime/native"
import { EditNote } from "../contracts.js"
import { notes, ownedNote, retention } from "../notes.js"

export default endpoint(EditNote, ({ id, text, revision }) =>
  Effect.gen(function* () {
    const current = yield* ownedNote(id)
    const conflict = refuse("CONFLICT", "Reload the note before editing.")
    if (current.revision !== revision) return yield* conflict
    // A concurrent edit can still win after the read. Compare the entire record atomically.
    const next = { owner: current.owner, text, revision: revision + 1 }
    const result = yield* notes.compareAndSwap(id, current, next, retention)
    if (!result.ok) return yield* conflict
    return { id, text, revision: next.revision }
  }),
)
