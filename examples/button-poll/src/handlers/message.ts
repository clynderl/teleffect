import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { bot } from "@teleffect/runtime"
import { handler } from "@teleffect/runtime/native"
import { command } from "@teleffect/runtime/router"

const Message = Schema.Struct({
  chat: Schema.Struct({ id: Schema.Int }),
  text: Schema.optionalKey(Schema.String),
})

export default handler(Message, (message) =>
  Effect.gen(function* () {
    if (!command("poll")(message)) return
    yield* bot("sendMessage", {
      chat_id: message.chat.id,
      text: "What should we bring to the break? Your first choice counts.",
      reply_markup: {
        inline_keyboard: [
          [
            { text: "Tea", callback_data: "break:v1:tea" },
            { text: "Coffee", callback_data: "break:v1:coffee" },
          ],
          [{ text: "Show totals", callback_data: "break:v1:totals" }],
        ],
      },
    })
  }),
)
