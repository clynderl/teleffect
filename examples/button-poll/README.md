# Button poll

Send `/poll` to ask a group to choose tea or coffee. Each person gets one vote per poll message while their ballot exists. **Show totals** returns a private callback notification with the current tally.

## Run offline

After [building the workspace](../README.md#run-locally), run this from the repository root. It submits two different choices from the same user and prints the callback answers.

```sh
node --experimental-vm-modules --input-type=module <<'JS'
import { compile } from "./packages/compiler/dist/index.js"
import { sandbox } from "./packages/testing/dist/index.js"
import { memoryStore } from "./packages/testing/dist/storage.js"

const { sources } = await compile("examples/button-poll")
const api = {
  sendMessage: async ({ text }) => console.log(text),
  answerCallbackQuery: async ({ text }) => console.log(text),
}
const { invoke } = sandbox(sources, { sdk: { api, kv: memoryStore() } })
const chat = { id: -100 }
await invoke("handlers/message", { chat, text: "/poll" })
for (const choice of ["tea", "coffee", "totals"]) {
  await invoke("handlers/callback_query", {
    id: choice,
    from: { id: 1 },
    message: { chat, message_id: 10 },
    data: "break:v1:" + choice,
  })
}
JS
```

Expect `Vote recorded.`, `You already voted.` and `Tea: 1 · Coffee: 0`. Rebuild after edits with `pnpm --filter @teleffect/button-poll build`.

## What happens on a tap

[The message handler](./src/handlers/message.ts) sends an inline keyboard. [The callback handler](./src/handlers/callback_query.ts) accepts only known button values and derives the key from Telegram’s chat, message and sender IDs. Atomic KV `add` keeps the first choice when two taps race. A failed acknowledgement can leave a recorded ballot. Another tap will see the existing vote.

Use this for small, informal polls. The bot stores each user ID in a key with their choice as the value. Each ballot expires independently after 24 hours, so voters can vote again after expiry. The tally reads a single page of up to 100 ballots, marks partial results when a cursor remains and may lag behind writes. There is no common closing time or registry of active polls.
