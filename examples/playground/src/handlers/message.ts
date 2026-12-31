import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { bot, enqueue } from "@teleffect/runtime"
import { handler } from "@teleffect/runtime/native"
import { Reminder } from "../contracts.js"

const Message = Schema.Struct({
  chat: Schema.Struct({ id: Schema.Int }),
  text: Schema.optionalKey(Schema.String),
})
export default handler(Message, ({ chat, text }) =>
  Effect.gen(function* () {
    if (!text) return
    if (text === "/remind") {
      yield* enqueue(
        Reminder,
        { version: 1, chatId: chat.id, text: "Time to stretch!" },
        { delay: 60 },
      )
      return
    }
    yield* bot("sendMessage", {
      chat_id: chat.id,
      text: text === "/start" ? "Hello from Teleffect!" : text,
    })
  }),
)
