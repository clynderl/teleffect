import * as Effect from "effect/Effect"
import { bot } from "@teleffect/runtime"
import { task } from "@teleffect/runtime/native"
import { Reminder } from "../contracts.js"
export default task(Reminder, ({ chatId, text }) =>
  Effect.gen(function* () {
    yield* bot("sendMessage", { chat_id: chatId, text })
    return { sent: true }
  }),
)
