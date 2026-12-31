export const examples = [
  {
    title: "Bot handler",
    file: "handlers/message.ts",
    slug: "handlers",
    description: "Respond to a message with a typed Bot API call.",
    input: "/start",
    output: "Hello from Teleffect! 👋",
    code: `import { bot } from "teleffect"
import { handler } from "teleffect/native"
import * as Schema from "effect/Schema"

const Message = Schema.Struct({
  chat: Schema.Struct({ id: Schema.Int }),
})

export default handler(Message, ({ chat }) =>
  bot("sendMessage", {
    chat_id: chat.id,
    text: "Hello from Teleffect! 👋",
  }),
)`,
  },
  {
    title: "Mini App RPC",
    file: "endpoints/getProfile.ts",
    slug: "rpc",
    description: "Use the verified Mini App identity inside an endpoint.",
    input: "getProfile({})",
    output: '{ "name": "Alex" }',
    code: `import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { AuthUser } from "teleffect"
import { endpoint } from "teleffect/native"
import { contract } from "teleffect/rpc"

const Profile = contract("getProfile", Schema.Struct({}),
  Schema.Struct({ name: Schema.String }))

export default endpoint(Profile, () =>
  Effect.map(AuthUser, user => ({ name: user.first_name })),
)`,
  },
  {
    title: "Background task",
    file: "tasks/reminder.ts",
    slug: "tasks",
    description: "Process a versioned reminder payload in a fresh invocation.",
    input: "{ version: 1, chatId: 42 }",
    output: "Time for a break ☕",
    code: `import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { bot } from "teleffect"
import { task } from "teleffect/native"
import { contract } from "teleffect/rpc"

const Reminder = contract("reminder", Schema.Struct({
  version: Schema.Literal(1), chatId: Schema.Int,
}), Schema.Boolean)

export default task(Reminder, ({ chatId }) =>
  bot("sendMessage", { chat_id: chatId,
    text: "Time for a break ☕" }).pipe(Effect.as(true)),
)`,
  },
]
