import * as Effect from "effect/Effect"
import { endpoint } from "@teleffect/runtime/native"
import { ReadNote } from "../contracts.js"
import { ownedNote } from "../notes.js"

export default endpoint(ReadNote, ({ id }) =>
  Effect.gen(function* () {
    const { text, revision } = yield* ownedNote(id)
    return { id, text, revision }
  }),
)
