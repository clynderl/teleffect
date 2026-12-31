import * as Schema from "effect/Schema"
import { contract } from "@teleffect/rpc"

const Id = Schema.String.check(Schema.isUUID(4))
export const Text = Schema.NonEmptyString.check(Schema.isMaxLength(2000))
export const Revision = Schema.Int.check(Schema.isGreaterThan(0))
const Note = Schema.Struct({ id: Id, text: Text, revision: Revision })

export const CreateNote = contract("createNote", Schema.Struct({ text: Text }), Note)
export const ReadNote = contract("readNote", Schema.Struct({ id: Id }), Note)
export const EditNote = contract("editNote", Note, Note)
