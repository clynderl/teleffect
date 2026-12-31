import * as Schema from "effect/Schema"
import { contract } from "@teleffect/rpc"
export const Profile = contract(
  "getProfile",
  Schema.Struct({}),
  Schema.Struct({ id: Schema.Int, firstName: Schema.String }),
)
export const Reminder = contract(
  "sendReminder",
  Schema.Struct({ version: Schema.Literal(1), chatId: Schema.Int, text: Schema.String }),
  Schema.Struct({ sent: Schema.Boolean }),
)
export const Health = contract(
  "health",
  Schema.Struct({ version: Schema.Literal(1) }),
  Schema.Struct({ ok: Schema.Boolean, answer: Schema.Int }),
)
