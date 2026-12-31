import * as Effect from "effect/Effect"
import { AuthUser, refuse } from "@teleffect/runtime"
import { endpoint } from "@teleffect/runtime/native"
import { CreateNote } from "../contracts.js"
import { notes, retention } from "../notes.js"

export default endpoint(CreateNote, ({ text }) =>
  Effect.gen(function* () {
    const user = yield* AuthUser
    const id = crypto.randomUUID()
    if (!(yield* notes.add(id, { owner: user.id, text, revision: 1 }, retention)))
      return yield* refuse("CONFLICT", "Please create the note again.")
    return { id, text, revision: 1 }
  }),
)
