import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { bot } from "@teleffect/runtime"
import { handler } from "@teleffect/runtime/native"
import { store } from "@teleffect/runtime/sdk"

const Callback = Schema.Struct({
  id: Schema.String,
  from: Schema.Struct({ id: Schema.Int }),
  message: Schema.optionalKey(
    Schema.Struct({
      chat: Schema.Struct({ id: Schema.Int }),
      message_id: Schema.Int,
    }),
  ),
  data: Schema.optionalKey(Schema.String),
})
const ballots = store("kv", "break:v1", Schema.Literals(["tea", "coffee"]))

export default handler(Callback, ({ id, from, message, data }) =>
  Effect.gen(function* () {
    const answer = (text: string) => bot("answerCallbackQuery", { callback_query_id: id, text })
    if (!message) return yield* answer("Open the original poll.")

    // Only Telegram's update determines the chat, poll and voter.
    const prefix = `${message.chat.id}:${message.message_id}:`
    if (data === "break:v1:totals") {
      const { entries, cursor } = yield* ballots.entries({ prefix, limit: 100 })
      const tea = entries.filter(([, vote]) => vote === "tea").length
      return yield* answer(
        `Tea: ${tea} · Coffee: ${entries.length - tea}` +
          (cursor === null ? "" : " (partial results)"),
      )
    }

    const choice = data === "break:v1:tea" ? "tea" : data === "break:v1:coffee" ? "coffee" : null
    if (!choice) return yield* answer("Unknown button.")
    const recorded = yield* ballots.add(prefix + from.id, choice, 86400)
    return yield* answer(recorded ? "Vote recorded." : "You already voted.")
  }),
)
