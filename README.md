# Teleffect

Build TypeScript bots, Mini App endpoints and background tasks with Effect 4 on [Telegram Serverless](https://core.telegram.org/bots/serverless/).

[Documentation](https://clynderl.github.io/teleffect/docs/) · [Installation](https://clynderl.github.io/teleffect/docs/installation/) · [Interactive examples](https://clynderl.github.io/teleffect/examples/) · [API reference](https://clynderl.github.io/teleffect/docs/api/)

## Install

Use Node.js 24.12+ and an ESM project. The [npm package](https://www.npmjs.com/package/teleffect) includes the runtime, CLI and TypeScript declarations.

```sh
npm install teleffect@0.1.0 effect@4.2.3
```

With pnpm 12 use `pnpm add --allow-build=esbuild teleffect@0.1.0 effect@4.2.3`. Follow the [installation guide](https://clynderl.github.io/teleffect/docs/installation/) for TypeScript configuration. Local development requires no Telegram credentials.

## Build from source

Use pnpm 12.29.0 in the repository.

```sh
git clone https://github.com/clynderl/teleffect.git
cd teleffect
pnpm install --frozen-lockfile
pnpm verify
pnpm test:package
```

Copy `dist/teleffect-0.1.0.tgz` to your project. Verify its SHA-256 against the adjacent checksum file from the build. Install with `pnpm add --allow-build=esbuild ./teleffect-0.1.0.tgz effect@4.2.3`. Set the server project's TypeScript types to `["teleffect/sdk-types"]` and use NodeNext modules, ES2025 and strict type checking. Vue and Alchemy are optional peers.

## First handler

Create `src/schema.ts` with `export {}` if you have no tables. In `src/handlers/message.ts`, describe only the fields you use.

```ts
import * as Schema from "effect/Schema"
import { bot } from "teleffect"
import { handler } from "teleffect/native"

const Message = Schema.Struct({ chat: Schema.Struct({ id: Schema.Int }) })

export default handler(Message, ({ chat }) =>
  bot("sendMessage", { chat_id: chat.id, text: "Hello!" }),
)
```

Run `pnpm exec teleffect check` and `pnpm exec teleffect build`. The installed CLI uses the current directory unless you specify another root. It reads flat handlers, endpoints and tasks from src, and writes native modules, configuration and a manifest under `.teleffect/<sha256>/`. Keep .teleffect, .tgcloud and environment files out of version control.

## Try the workspace

```sh
pnpm playground check
pnpm playground build
pnpm site:dev
```

The repository's playground wrapper targets [examples/playground](examples/playground). Its bot echoes messages, greets /start and queues a versioned task on /remind. Its daily UTC health schedule is disabled. The workspace uses internal @teleffect names. Consumers use the corresponding teleffect subpaths.

## Safety and operations

Use a separate test bot with Serverless enabled in BotFather. Inject its CLI access token via TGCLOUD_TOKEN and set TELEFFECT_TEST_APP to the matching public app identifier. Never pass a token as a CLI argument or embed it in code.

```sh
pnpm test:cloud
pnpm playground plan examples/playground dev
pnpm playground migrate-preview
```

These checks call getMe, read diagnostic keys, exercise a health task and a synthetic profile request, and preview changes. A cloud run can access real data and cause real side effects. Production commands require a matching TELEFFECT_PRODUCTION_APP and explicit --production. The CLI always rejects production runs. Inspect the exact plan before publishing and preserve ownership metadata across deployments.

Review [deployment and recovery](docs/deployment.md), [runtime limits](docs/research.md), [workflow guarantees](docs/workflow.md) and the [release checklist](docs/release.md). Validate your own staging bot before enabling production traffic. The workflow and Alchemy integrations are experimental.

## Contributing

Read [AGENTS.md](AGENTS.md). Use `pnpm format` for Oxfmt, `pnpm lint` for Oxlint and `pnpm typecheck` for package declarations. `pnpm verify` runs formatting checks, lint, strict builds and the offline tests. The frozen research fixtures are excluded from formatting and lint. `pnpm verify:release` also tests the installed archive, Nuxt type checking, static generation and browser scenarios. Install Playwright Chromium first or set CHROMIUM_PATH to a local executable.

## License

[MIT](https://github.com/clynderl/teleffect/blob/main/LICENSE) © Teleffect contributors.
