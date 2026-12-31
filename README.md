<p align="center">
  <a href="https://clynderl.github.io/teleffect/">
    <img src="https://raw.githubusercontent.com/clynderl/teleffect/main/website/public/mark.svg" width="74" height="74" alt="Teleffect paper plane">
  </a>
</p>

# Teleffect

Build TypeScript bots, Mini App endpoints and background tasks with [Effect 4](https://effect.website/) on [Telegram Serverless](https://core.telegram.org/bots/serverless/).

[Documentation](https://clynderl.github.io/teleffect/docs/) · [Interactive examples](https://clynderl.github.io/teleffect/examples/) · [API reference](https://clynderl.github.io/teleffect/docs/api/) · [npm](https://www.npmjs.com/package/teleffect) · [Changelog](https://clynderl.github.io/teleffect/changelog/)

A bot can acknowledge a command now, schedule a reminder for later and show a profile in a Mini App. Teleffect lets those entry points share TypeScript contracts. The compiler produces native modules that Telegram runs in its V8 isolate. Node.js runs the build, tests and deployment tools.

| What you write      | What Teleffect handles                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| A message handler   | Decode the incoming update and provide typed Bot API calls in a per-invocation Effect scope.                      |
| A Mini App endpoint | Validate both sides of the RPC contract, supply the authenticated user and control which errors reach the client. |
| A background task   | Encode the payload at enqueue time and decode it again when the worker runs.                                      |
| A deployment        | Compare modules, schedules and static assets against the target bot. Bind approval to the reviewed revision.      |

**Start here** · [Build a reminder bot](#build-a-reminder-bot) · [Test it locally](#test-it-locally) · [Add a Mini App](#add-a-mini-app) · [Deploy](#deploy-to-a-test-bot) · [Runtime limits](#runtime-limits) · [Contribute](#develop-teleffect)

## Teleffect 0.3.0

[GitHub Release v0.3.0](https://github.com/clynderl/teleffect/releases/tag/v0.3.0) contains the [core package](https://www.npmjs.com/package/teleffect), the [Nuxt module](https://www.npmjs.com/package/teleffect-nuxt) and SHA-256 checksums. Both packages use the MIT license.

Version 0.3.0 checks stored JSON before conditional updates, supports public validation codes on shared contracts and adds optional RPC deadlines for Mini Apps. Tests can share one clock between sandboxed workers and KV. Large counters retain exact 64-bit values in memory.

- Use [getForUpdate](https://clynderl.github.io/teleffect/docs/storage/) to catch incompatible records before starting an edit. Handle `StorageSchemaMismatch` separately from concurrent edits.
- Configure [timeoutMs and inputErrors](https://clynderl.github.io/teleffect/docs/rpc/) on the client and contract. A timeout leaves the server outcome unknown.
- Advance [a shared test clock](https://clynderl.github.io/teleffect/docs/testing/) without waiting for a real deadline.

| Mini App                                                                 | Integration                                                                                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Vue 3.5](https://clynderl.github.io/teleffect/docs/vue/)                | Use the composables in `teleffect/vue`.                                                                                                                       |
| [Nuxt 4](https://clynderl.github.io/teleffect/docs/nuxt/)                | Use the separate module for auto-imports and a client-only Telegram bridge. Generate static files with Nuxt.                                                  |
| [React 19 and Next.js](https://clynderl.github.io/teleffect/docs/react/) | Import `TelegramProvider`, `useTelegramQuery` and `useTelegramMutation` from `teleffect/react`. For the App Router, use a Client Component and static export. |

## Build a reminder bot

Use Node.js 24.12+ and an ESM project. This example replies to `/start`, queues a one-minute reminder on `/remind` and ignores other messages. You can build and test it without a Telegram account or token.

```sh
mkdir reminder-bot
cd reminder-bot
npm init -y
npm pkg set type=module
npm install teleffect@0.3.0 effect@4.2.3
npm install -D typescript@7.1.2
mkdir -p src/handlers src/tasks
```

With pnpm 12, use `pnpm add teleffect@0.3.0 effect@4.2.3`, then `pnpm add -D typescript@7.1.2`. The [installation guide](https://clynderl.github.io/teleffect/docs/installation/) also covers building a local archive from source.

### Configure the server project

Save this as `tsconfig.json`. The SDK declarations describe Telegram’s runtime. Give a browser app or Node tooling its own TypeScript configuration.

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "target": "ES2025",
    "lib": ["ES2025"],
    "types": ["teleffect/sdk-types"],
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src/**/*.ts"]
}
```

A project has one schema module. This bot needs no database tables. Create the empty module and keep generated output and local credentials out of Git.

```sh
printf 'export {}\n' > src/schema.ts
printf '.teleffect/\n.tgcloud/\n.env*\nnode_modules/\n' >> .gitignore
```

### Define the task contract

The name matches the worker filename. Include a payload version so a new deployment can recognize tasks queued by earlier code.

```ts
// src/contracts.ts
import * as Schema from "effect/Schema"
import { contract } from "teleffect/rpc"

export const Reminder = contract(
  "remind",
  Schema.Struct({ version: Schema.Literal(1), chatId: Schema.Int }),
  Schema.Boolean,
)
```

### Handle incoming messages

Telegram supplies the message itself as the first argument. The schema selects just the fields this handler needs. A photo without text passes validation and produces no reply.

```ts
// src/handlers/message.ts
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { bot, enqueue } from "teleffect"
import { handler } from "teleffect/native"
import { Reminder } from "../contracts.js"

const Message = Schema.Struct({
  chat: Schema.Struct({ id: Schema.Int }),
  text: Schema.optionalKey(Schema.String),
})

export default handler(Message, ({ chat, text }) =>
  Effect.gen(function* () {
    if (text === "/start") {
      yield* bot("sendMessage", { chat_id: chat.id, text: "Send /remind for a break." })
    } else if (text === "/remind") {
      yield* enqueue(Reminder, { version: 1, chatId: chat.id }, { delay: 60 })
    }
  }),
)
```

### Deliver the reminder

The worker runs in a separate invocation. It gets the validated payload and a fresh set of services. The original handler can finish immediately.

```ts
// src/tasks/remind.ts
import * as Effect from "effect/Effect"
import { bot } from "teleffect"
import { task } from "teleffect/native"
import { Reminder } from "../contracts.js"

export default task(Reminder, ({ chatId }) =>
  bot("sendMessage", { chat_id: chatId, text: "Time for a break!" }).pipe(Effect.as(true)),
)
```

### Check and compile

```sh
npx tsc
npx teleffect check
npx teleffect build
```

TypeScript checks your code. The compiler checks supported entry points, validates imports and links the emitted modules. The build prints a directory under `.teleffect/<hash>/` containing a manifest, `tgcloud.jsonc`, native modules and any configured static assets. Inspect these files before deploying.

## Test it locally

Save this as `check.mjs`. It compiles the project, records the queued job, then invokes the worker with that job. The whole test runs in memory without waiting a minute or sending a real message.

```js
import assert from "node:assert/strict"
import { compile } from "teleffect/compiler"
import { sandbox } from "teleffect/testing"

const { sources } = await compile(".")
const messages = []
const jobs = []
const sdk = {
  api: { sendMessage: async (message) => messages.push(message) },
  tasks: { enqueue: async (name, input, timing) => jobs.push({ name, input, timing }) },
  EndpointError: Error,
}
const app = sandbox(sources, { sdk })
const message = { chat: { id: 42 }, text: "/remind" }
await app.invoke("handlers/message", message, { update: { message } })
assert.equal(messages.length, 0)
assert.equal(jobs.length, 1)
const [job] = jobs
assert.equal(job.name, "remind")
assert.equal(job.timing.delay, 60)
assert.equal(await app.invoke("tasks/" + job.name, job.input), true)
assert.equal(messages[0].chat_id, 42)
assert.equal(messages[0].text, "Time for a break!")
```

```sh
node --experimental-vm-modules check.mjs
```

A successful run exits with code zero. Use the VM with trusted code only. See [testing](https://clynderl.github.io/teleffect/docs/testing/) for the boundary between a local mock and a real cloud invocation.

## Add a Mini App

Append a second contract to `src/contracts.ts`. This module can be shared with the browser because it imports only Schema and the RPC helpers.

```ts
// Append to src/contracts.ts
export const Profile = contract(
  "getProfile",
  Schema.Struct({}),
  Schema.Struct({ name: Schema.String }),
)
```

Create `src/endpoints/` and add the endpoint. Use the verified invocation context for identity. Enforce permissions for each resource in the endpoint itself.

```ts
// src/endpoints/getProfile.ts
import * as Effect from "effect/Effect"
import { AuthUser } from "teleffect"
import { endpoint } from "teleffect/native"
import { Profile } from "../contracts.js"

export default endpoint(Profile, () => Effect.map(AuthUser, (user) => ({ name: user.first_name })))
```

In your Mini App, load the Telegram Web App SDK and import the shared contract from its location in your client project.

```ts
// Mini App client
import * as Effect from "effect/Effect"
import { client } from "teleffect/rpc"
import { Profile } from "./contracts.js"

const call = client(Telegram.WebApp.Serverless)
const profile = await Effect.runPromise(call(Profile, {}))
```

Return intentional public failures with `refuse("FORBIDDEN", "Access denied")`. Keep service errors and private details on the server. [Mini App RPC](https://clynderl.github.io/teleffect/docs/rpc/) covers wire codecs and client failures.

## Deploy to a test bot

Start with an empty, Serverless-enabled bot in BotFather. Inject its **CLI access token** into the deployment process through a secret manager. Never put it in a Mini App, source file or CLI argument.

| Variable                   | Purpose                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------- |
| `TGCLOUD_TOKEN`            | Serverless CLI credential for the current target.                                   |
| `TELEFFECT_TEST_APP`       | Public app ID matching the test credential, for example `app123`.                   |
| `TELEFFECT_PRODUCTION_APP` | Different app ID required together with `--production` and its matching credential. |

A stage such as `dev` labels ownership. The credential and matching app ID select the bot.

1. Run `npx teleffect plan dev`. Review the target, revision, changed modules, schedules, static files and removals.
2. Save the exact 64-character `review` value from the plan as `REVIEW`. Run `npx teleffect deploy dev "$REVIEW"`. A changed plan requires a new review. Removals require a separate `--allow-removals` decision.
3. Preserve `.teleffect/ownership/` privately across runs, including failed CI jobs. It contains the confirmed revision and any pending deployment record.
4. Send `/start` and `/remind` to your own test bot. Confirm the response and the delayed message before enabling traffic.

**Interrupted deploy** — After a timeout, allow a minute for a late response, then run `npx teleffect recover dev`. It compares the live bot with the previous and reviewed states and repairs local metadata when the result is unambiguous. If neither state matches, inspect the bot and preserve the pending file.

**Database changes** — `npx teleffect migrate-preview` previews the local schema against the target. Applying a migration is a separate operation in the official Telegram CLI. Redeploying older code leaves data changes and queued jobs in place.

Read [deployment and recovery](https://clynderl.github.io/teleffect/docs/deployment/) for static hosting, UTC schedules, production flags, conflict handling and rollback.

## CLI reference

Run commands with `npx teleffect` or `pnpm exec teleffect`. The optional project root defaults to the current directory.

| Command                                 | Effect                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `check [root]`                          | Compile and validate in memory.                                                                  |
| `build [root]`                          | Write the verified build to disk.                                                                |
| `run [root] <module> [input] [context]` | Execute a module on a test bot with real backing services. This can send messages or write data. |
| `status [--production]`                 | Check webhook delivery, queue counts and schedule state without changing the bot.                |
| `plan [root] <stage>`                   | Read remote state and produce a review digest.                                                   |
| `deploy [root] <stage> <review>`        | Publish the reviewed changes after rechecking the revision.                                      |
| `recover [root] <stage>`                | Reconcile an interrupted deployment without replaying the write.                                 |
| `migrate-preview [root]`                | Inspect pending database changes without applying them.                                          |

## Package map

| Import                                           | Where to use it                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| `teleffect`, `teleffect/native`                  | Server services, Bot API, entry points and authenticated context.        |
| `teleffect/router`, `teleffect/telemetry`        | Command dispatch, middleware, spans and invocation measurements.         |
| `teleffect/sdk`, `teleffect/sdk-types`           | Typed KV, cache, database and HTTP operations, plus server declarations. |
| `teleffect/rpc`                                  | Contracts, payload validation and Mini App clients.                      |
| `teleffect/vue`                                  | Vue 3.5 query and mutation composables. Install Vue separately.          |
| `teleffect/react`                                | React 19 provider and hooks for queries and mutations.                   |
| `teleffect-nuxt`                                 | Separate Nuxt 4 module for the Vue composables.                          |
| `teleffect/compiler`, `teleffect/deploy`         | Node build and deployment tools.                                         |
| `teleffect/testing`, `teleffect/testing/storage` | Node VM harness and in-memory store with atomic operations and TTL.      |
| `teleffect/workflow`, `teleffect/alchemy`        | Experimental durable workflows and Alchemy 2.0.0-beta.88 integration.    |

## Runtime limits

- Telegram runs each invocation in a restricted V8 environment. Keep Node modules, browser globals, dynamic imports and timers out of server code. Use a zero-argument callback for SDK promises.
- Use delayed tasks for future work. Version the payload, handle duplicate business operations and reconcile missed work. A successful enqueue does not guarantee exactly-once delivery.
- KV reads can lag. Use consistent reads when required and atomic operations such as `compareAndSwap` for competing writers. Make external side effects idempotent where possible.
- Keep the SDK out of shared browser contracts. Encode rich values such as dates explicitly and send JSON objects as inputs.

**Verified on Telegram** — Health and SDK probes, a synthetic profile request, a reviewed deployment to an empty bot, delayed queue delivery, atomic KV updates and cleanup. The worker changed a record from `queued` to `done`. We verified key deletion and restoration of the empty module set.

**Validate on staging** — Real Mini App sign-in, authorization, database migrations, recurring schedules, rate limits, load and recovery under failure. One successful delivery does not establish throughput or reliability. See the [compatibility notes](docs/research.md) and [milestones](docs/status.md).

## Runnable projects

The [examples directory](examples/README.md) contains complete workspace projects. After installing the repository dependencies, run `pnpm build` to compile every example and `pnpm test` to exercise them using local SDK fixtures.

| Project                                 | What to inspect                                                                     |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| [Playground](examples/playground)       | Route messages, queue a reminder and expose an authenticated profile endpoint.      |
| [Button poll](examples/button-poll)     | Process callback queries and use atomic KV writes to accept one vote per user.      |
| [Private notes](examples/private-notes) | Check ownership, expire records and reject conflicting edits with compare-and-swap. |

## Develop Teleffect

The repository uses a pnpm workspace. Source packages live in `packages/`, a working bot in [examples/playground](examples/playground), local tests in `tests/` and the Nuxt documentation in [website](website/README.md).

```sh
git clone https://github.com/clynderl/teleffect.git
cd teleffect
pnpm install --frozen-lockfile
pnpm verify
pnpm playground check
pnpm test:package
```

| Command                     | What it checks                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm format` / `pnpm lint` | Oxfmt formatting and Oxlint diagnostics.                                                        |
| `pnpm verify`               | Formatting, lint, workspace builds and offline tests.                                           |
| `pnpm test:package`         | Build the ESM archive, check an external npm consumer and run the documentation with pnpm.      |
| `pnpm site:dev`             | Start the Nuxt documentation site locally.                                                      |
| `pnpm verify:release`       | Add strict declaration checks, package installation, static site generation and Chromium tests. |
| `pnpm test:cloud`           | Opt-in read-only probes on an explicitly configured test bot.                                   |

Install Chromium with `pnpm --filter @teleffect/website exec playwright install chromium` or set `CHROMIUM_PATH` before the release checks. The archives and SHA-256 checksums are in `dist/`. After packing, run `pnpm test:nuxt` or `pnpm test:next` to check each static export and browser hydration independently. See [contributor guidance](AGENTS.md) and the [release checklist](docs/release.md).

## License

[MIT](LICENSE) © Teleffect contributors.
