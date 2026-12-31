import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { bot, enqueue } from "@teleffect/runtime"
import { handler } from "@teleffect/runtime/native"
import { command, router } from "@teleffect/runtime/router"
import { Reminder } from "../contracts.js"

const Message = Schema.Struct({
  chat: Schema.Struct({ id: Schema.Int }),
  text: Schema.optionalKey(Schema.String),
})
const route = router<typeof Message.Type>(
  [
    {
      when: command("remind"),
      run: ({ chat }) =>
        enqueue(Reminder, { version: 1, chatId: chat.id, text: "Time to stretch!" }, { delay: 60 }),
    },
    {
      when: command("start"),
      run: ({ chat }) => bot("sendMessage", { chat_id: chat.id, text: "Hello from Teleffect!" }),
    },
    {
      when: ({ text }) => !!text,
      run: ({ chat, text }) => bot("sendMessage", { chat_id: chat.id, text: text! }),
    },
  ],
  (_, next) => next.pipe(Effect.withSpan("bot.message")),
)
export default handler(Message, route)
