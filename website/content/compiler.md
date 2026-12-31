# Compiling for Telegram

The development build `0.2.0-dev.0` uses [Rolldown](https://rolldown.rs/) to compile a TypeScript project into native Telegram Serverless modules. The [published 0.1.0 release](https://github.com/clynderl/teleffect/releases/tag/v0.1.0) uses esbuild. Both accept the same entry point layout. To try Rolldown, [build the development archive](/docs/installation#build-from-source).

## Project layout

```text
my-bot/
  src/
    schema.ts
    contracts.ts
    handlers/message.ts
    endpoints/getProfile.ts
    tasks/remind.ts
  teleffect.json
  tsconfig.json
```

Include one `src/schema.ts` and at least one entry point. A bot with no tables can use `export {}` as its schema. The compiler preserves a valid module even when the bundler removes every declaration. Telegram rejects zero-byte module bodies.

The three entry directories are flat. Each file must be a TypeScript module with a default export. Handler filenames match Telegram update names. Endpoints and tasks use identifiers made of letters, digits and underscores, starting with a letter or underscore. Keep shared code outside those directories.

## Compile in memory

```ts
import { compile, emit } from "teleffect/compiler"

const artifact = await compile(".")
for (const name of artifact.entries) console.log(name)
console.log(artifact.hash)
const directory = await emit(".", artifact)
console.log(directory)
```

Run the example in a Node tooling project. In the CLI, `teleffect check` compiles without writing files and `teleffect build` also emits the artifact. Run `tsc` for type checking. A successful bundle alone cannot prove that an input or a Bot API call is correctly typed.

## Inspect the output

The generated directory is `.teleffect/<hash>/`. It contains the module tree under `tgcloud/`, a `tgcloud.jsonc` configuration and a `manifest.json` with checksums. A configured Mini App adds a `web/` directory.

- The schema compiles separately. An import such as `../schema.js` resolves to the same table definitions everywhere, including in shared chunks. Keep emitted JavaScript outside `src/`.
- The entry points compile together as ES modules. Rolldown extracts shared code into `lib/chunks/` and leaves Telegram SDK imports for the host. There is no dependency installation inside an invocation.
- The linker validates relative imports and named exports against the generated files. It rejects unsupported SDK paths, dynamic imports and duplicate Effect installations. See [runtime limits](/docs/runtime) for checks that need the real host.
- The artifact hash covers module hashes, configuration and the static file manifest. Rebuilding the same inputs can reuse a verified output directory. Manual edits to generated files cause verification to fail.

## Upgrade an existing bot

Keep an earlier verified build and back up `.teleffect/ownership/`. Rebuild with the new compiler, then run local tests against the new artifact. Inspect `teleffect plan dev` on the test bot. Changing compilers can replace every shared chunk even if your TypeScript stayed the same.

Review removed modules before using `--allow-removals`. Confirm that every task still accepts previously queued payloads. After deployment, use `teleffect status` to check the webhook and queue. Follow the [recovery guide](/docs/deployment#recover-an-interrupted-deploy) if a deployment was interrupted.
