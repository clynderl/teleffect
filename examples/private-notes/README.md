# Private notes

Create, read and edit a short note from a Telegram Mini App. Only its creator can read or change it through these endpoints. The client keeps the returned note ID and sends the revision it last read with each edit.

## Run offline

After [building the workspace](../README.md#run-locally), run this from the repository root. The sandbox supplies a synthetic Telegram user and an in-memory store.

```sh
node --experimental-vm-modules --input-type=module <<'JS'
import { compile } from "./packages/compiler/dist/index.js"
import { sandbox } from "./packages/testing/dist/index.js"
import { memoryStore } from "./packages/testing/dist/storage.js"

const { sources } = await compile("examples/private-notes")
const { invoke } = sandbox(sources, { sdk: { kv: memoryStore(), EndpointError: Error } })
const ctx = { initData: { user: { id: 42, first_name: "Ada" } } }
const note = await invoke("endpoints/createNote", { text: "Buy tea" }, ctx)
await invoke("endpoints/editNote", { ...note, text: "Buy green tea" }, ctx)
console.log(await invoke("endpoints/readNote", { id: note.id }, ctx))
JS
```

Expect `Buy green tea` at revision 2. Rebuild after edits with `pnpm --filter @teleffect/private-notes build`.

## Call from a Mini App

The server example ships without a UI. A browser entrypoint next to [the shared contracts](./src/contracts.ts) could use the following code. Build it separately from the server. Run it inside a Mini App hosted on Telegram Serverless with the Telegram Web App script loaded and the matching endpoints deployed.

```ts
import * as Effect from "effect/Effect"
import { client, type Transport } from "@teleffect/rpc"
import { CreateNote, EditNote, ReadNote } from "./contracts.js"

export async function example(bridge: Transport) {
  const call = client(bridge)
  const note = await Effect.runPromise(call(CreateNote, { text: "Buy tea" }))
  await Effect.runPromise(call(EditNote, { ...note, text: "Buy green tea" }))
  return Effect.runPromise(call(ReadNote, { id: note.id }))
}

// In the Mini App, pass Telegram.WebApp.Serverless to example().
```

## Boundaries

- The server takes identity from `AuthUser`, supplied by Telegram through `ctx.initData.user`. A caller without an identity receives `UNAUTHORIZED`. Never forward user-supplied identity into the server context.
- [The ownership check](./src/notes.ts) uses a consistent read and returns the same `NOT_FOUND` for missing, expired and foreign notes. Text must be 1–2,000 UTF-16 code units.
- [Editing](./src/endpoints/editNote.ts) checks the revision and atomically compares the stored record before replacing it. On `CONFLICT`, reload the note and let the user reconcile their edits. Retrying creation after a lost response can create a second note.
- The bot stores plain text and the owner's Telegram ID in KV for seven days after creation or the latest successful edit. Keep secrets out of notes. The example provides no listing, recovery or deletion UI.
