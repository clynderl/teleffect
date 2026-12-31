# Teleffect

An experimental Effect 4 toolkit for [Telegram Serverless](https://core.telegram.org/bots/serverless/). Write TypeScript handlers, Mini App endpoints and background tasks. Compile them into the native Telegram module layout with no Node runtime.

## Local development

Use Node 24.12+ and pnpm 12.29.0. Workspace packages are private and consumed from source via local builds.

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm playground check
pnpm playground build
```

The CLI defaults to [examples/playground](examples/playground). It reads src/schema.ts and flat src/handlers, src/endpoints and src/tasks directories. It emits .teleffect/&lt;sha256&gt;/{tgcloud/,tgcloud.jsonc,manifest.json}. Each build is isolated. Keep this directory out of version control. Rebuilding refuses modified files. Never put credentials in project source or configuration.

```ts
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { handler } from "@teleffect/runtime/native"
import { bot } from "@teleffect/runtime"

const Message = Schema.Struct({ chat: Schema.Struct({ id: Schema.Int }) })
export default handler(Message, ({ chat }) =>
  Effect.gen(function* () {
    yield* bot("sendMessage", { chat_id: chat.id, text: "Hello!" })
  }),
)
```

The playground echoes messages, greets /start and queues a versioned task on /remind. Its daily UTC health schedule is disabled by default. See [contracts](examples/playground/src/contracts.ts) and [getProfile](examples/playground/src/endpoints/getProfile.ts).

```ts
import { client } from "@teleffect/rpc"
import { Profile } from "./contracts.js"
const getProfile = client(Telegram.WebApp.Serverless)(Profile, {})
// Run the Effect in the Mini App. The server obtains the user from ctx.initData.
```

## Isolated cloud checks

Use a separate test bot. Enable Serverless in BotFather, select CLI Access and inject the CLI token through a secret manager as TGCLOUD_TOKEN. Set TELEFFECT_TEST_APP to the matching public app identifier (app followed by digits). The wrapper runs the pinned official CLI in a temporary folder. For manual CLI use, tgcloud login stores credentials in its own .tgcloud directory.

```sh
pnpm playground run examples/playground tasks/health '{"version":1}'
pnpm playground run examples/playground endpoints/getProfile '{}' '{"initData":{"user":{"id":17,"first_name":"Test"}}}'
pnpm playground migrate-preview
```

Run uploads all local modules for one invocation. It can cause real side effects. The sample calls above are read-only. Supplied context is synthetic and proves nothing about user authentication. Real Mini App calls use Telegram-verified init data. Check ownership and permissions separately. Preview only uses migrate --local --dry-run. Code deployment and database changes are separate operations.

See [research and compatibility](docs/research.md).

## Workspace

Use `pnpm format` for Oxfmt, `pnpm lint` for Oxlint and `pnpm typecheck` for TypeScript declarations. `pnpm verify` checks formatting and lint, builds all packages in dependency order with strict type checking, and runs the offline tests. The frozen research fixtures are excluded from formatting and lint.

- [Runtime](packages/runtime/src) provides invocation services, typed SDK operations, routing and instrumentation.
- [RPC](packages/rpc/src/index.ts) and [Vue](docs/vue.md) connect schema contracts to the Mini App transport.
- [Compiler](packages/compiler/src) and [CLI](packages/cli/src) generate native modules and isolate cloud commands.
- [Deployment and Alchemy](docs/deployment.md) cover plan review, static hosting, stage ownership and database safety.
- [Testing](packages/testing/src) provides the VM and an in-memory store. The [workflow prototype](docs/workflow.md) demonstrates recovery after lost work.

With the isolated credentials configured above, `pnpm test:cloud` checks the playground on Telegram without publishing it. It calls getMe and reads a diagnostic key in each store. Run `pnpm playground plan examples/playground dev` for a read-only deployment preview. Review [milestones and limitations](docs/status.md) before using this experimental toolkit.
