import assert from "node:assert/strict"
import test from "node:test"
import { compile } from "../packages/compiler/dist/index.js"
import { sandbox } from "../packages/testing/dist/index.js"
import { memoryStore } from "../packages/testing/dist/storage.js"

const [poll, notes] = await Promise.all([
  compile("examples/button-poll"),
  compile("examples/private-notes"),
])

function pollBot(kv) {
  const messages = []
  const answers = []
  const api = {
    sendMessage: async (value) => messages.push(structuredClone(value)),
    answerCallbackQuery: async (value) => answers.push(structuredClone(value)),
  }
  const { invoke } = sandbox(poll.sources, { sdk: { kv, api } })
  const message = { chat: { id: -100 }, message_id: 10 }
  const send = (text) => invoke("handlers/message", { chat: message.chat, text })
  const click = (id, user, data, origin = message) =>
    invoke("handlers/callback_query", {
      id,
      from: { id: user },
      data,
      ...(origin ? { message: origin } : {}),
    })
  return { send, click, messages, answers }
}

test("button-poll records one vote per user per message across isolates", async () => {
  const kv = memoryStore()
  const { send, click, messages, answers } = pollBot(kv)
  await send("/help")
  await send("/poll")
  assert.equal(messages.length, 1)
  assert.equal(messages[0].chat_id, -100)
  const [tea, coffee, totals] = messages[0].reply_markup.inline_keyboard
    .flat()
    .map((b) => b.callback_data)
  const other = pollBot(kv)
  await Promise.all([click("a", 1, tea), other.click("b", 1, tea)])
  assert.deepEqual([answers[0].text, other.answers[0].text].sort(), [
    "Vote recorded.",
    "You already voted.",
  ])
  await click("c", 1, coffee)
  assert.deepEqual(answers.at(-1), { callback_query_id: "c", text: "You already voted." })
  await click("d", 2, coffee)
  await click("e", 1, coffee, { chat: { id: -100 }, message_id: 11 })
  await click("f", 1, tea, { chat: { id: -200 }, message_id: 10 })
  await click("g", 2, totals)
  assert.deepEqual(answers.at(-1), { callback_query_id: "g", text: "Tea: 1 · Coffee: 1" })
  assert.equal((await kv.list()).keys.length, 4)
})

test("button-poll acknowledges invalid buttons, marks partial tallies and expires ballots", async () => {
  let now = 0
  const kv = memoryStore(() => now)
  const { click, answers } = pollBot(kv)
  await click("inline", 1, "break:v1:tea", null)
  await click("unknown", 1, "break:v1:coffee:42")
  assert.deepEqual(
    answers.map((a) => a.text),
    ["Open the original poll.", "Unknown button."],
  )
  assert.deepEqual((await kv.list()).keys, [])
  for (let voter = 1; voter <= 101; voter++)
    await kv.add("break:v1:-100:10:" + voter, "tea", { ttl: 86400 })
  await click("stats", 1, "break:v1:totals")
  assert.equal(answers.at(-1).text, "Tea: 100 · Coffee: 0 (partial results)")
  await click("new", 102, "break:v1:coffee")
  now += 86400
  await click("expired", 102, "break:v1:totals")
  assert.equal(answers.at(-1).text, "Tea: 0 · Coffee: 0")
})

class EndpointError extends Error {
  constructor(message, parameters) {
    super(message)
    this.parameters = parameters
  }
}
const refused = (code) => (error) =>
  error instanceof EndpointError && error.parameters.code === code
function noteClient(kv, user) {
  const { invoke } = sandbox(notes.sources, { sdk: { kv, EndpointError } })
  const ctx = user ? { initData: { user: { id: user, first_name: "Lin" } } } : {}
  return async (name, data) => structuredClone(await invoke("endpoints/" + name, data, ctx))
}

test("private-notes trusts only the caller and conceals other users' records", async () => {
  const kv = memoryStore()
  const owner = noteClient(kv, 20)
  const guest = noteClient(kv, 21)
  await assert.rejects(
    noteClient(kv)("createNote", { text: "test", owner: 20 }),
    refused("UNAUTHORIZED"),
  )
  for (const text of ["", "x".repeat(2001)])
    await assert.rejects(owner("createNote", { text }), refused("BAD_INPUT"))
  const note = await owner("createNote", { text: "Plan a walk", owner: 21 })
  assert.deepEqual(note, { id: note.id, text: "Plan a walk", revision: 1 })
  await assert.rejects(owner("readNote", { id: "invalid" }), refused("BAD_INPUT"))
  const unavailable = (e) => refused("NOT_FOUND")(e) && e.message === "Note unavailable."
  await Promise.all([
    assert.rejects(guest("readNote", { id: note.id, owner: 20 }), unavailable),
    assert.rejects(guest("editNote", { ...note, text: "Changed", owner: 20 }), unavailable),
    assert.rejects(owner("readNote", { id: crypto.randomUUID() }), unavailable),
  ])
  assert.deepEqual(await owner("readNote", { id: note.id }), note)
})

test("private-notes resolves racing edits with CAS and renews a seven-day TTL", async () => {
  let now = 0
  const kv = memoryStore(() => now)
  const owner = noteClient(kv, 20)
  const note = await owner("createNote", { text: "Before" })
  now += 86400
  // Make both isolates read the original revision before either writes.
  const barrier = Promise.withResolvers()
  let reads = 0
  const racingStore = {
    ...kv,
    get: async (...args) => {
      const row = await kv.get(...args)
      if (++reads === 2) barrier.resolve()
      await barrier.promise
      return row
    },
  }
  const results = await Promise.allSettled(
    ["First", "Second"].map((text) => noteClient(racingStore, 20)("editNote", { ...note, text })),
  )
  const winners = results.filter((r) => r.status === "fulfilled")
  assert.equal(winners.length, 1)
  assert.equal(winners[0].value.revision, 2)
  assert.ok(refused("CONFLICT")(results.find((r) => r.status === "rejected").reason))
  await assert.rejects(owner("editNote", note), refused("CONFLICT"))
  now = 7 * 86400
  assert.deepEqual(await owner("readNote", { id: note.id }), winners[0].value)
  now += 86400
  await assert.rejects(owner("readNote", { id: note.id }), refused("NOT_FOUND"))
})
