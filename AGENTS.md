# Working on Teleffect

Teleffect targets Telegram Serverless. Start with [README.md](README.md) and [compatibility notes](docs/research.md). Keep examples executable and document limitations alongside new behavior.

## Workflow

- Use Node 24.12+ and the pinned pnpm version. Install with `pnpm install --frozen-lockfile`. Run `pnpm verify` for Oxfmt, Oxlint, strict TypeScript, pnpm workspace builds and offline Node tests. Run `pnpm playground check` for the example compiler check.
- Write tests in tests/*.test.mjs. Use `node --experimental-vm-modules --test tests/mvp.test.mjs` after building for a focused sandbox run. Exercise validation failures and cleanup as well as successful calls.
- Work in TypeScript source. Build outputs, staged Telegram artifacts and local CLI state are ignored. Format edited files with `pnpm exec oxfmt --write` and check them with `pnpm lint`.
- When collaborating in parallel, agree on file ownership. Delegated contributors leave changes unstaged and report their checks. The primary agent reviews, commits and pushes.

## Boundaries

- Keep Node dependencies in the compiler, deployment, CLI and test harness. Only server entrypoints import the virtual sdk modules. Shared RPC contracts must remain safe to import in a Mini App.
- Use ESM, strict types and functional Effect APIs. Prefer direct Effect module imports, invocation-scoped Layers and explicit Schema codecs for wire values. Preserve typed platform errors. Expose only intentionally public errors to clients.
- V8 has no Node built-ins, browser APIs, dynamic import or timers. Use zero-argument SDK promise callbacks. A delayed job starts a new invocation. Version queued payloads and design for missed jobs and duplicate business operations.
- Keep one canonical schema module. Code deployment, static hosting and database migration have different effects. Preserve ownership and revision checks. Never silently remove unmanaged files or resources.

## Live checks

Local tests must work without credentials or Telegram access. Keep tokens out of files, artifacts, logs and commands visible to others. Use an explicitly authorized isolated test bot for opt-in checks. Cloud run uses real backing services even without deployment. A supplied context is synthetic. Report what actually ran. Obtain explicit approval for destructive changes and never target a production bot for tests.

## Distribution and documentation

- Run `pnpm test:package` to build both archives, check an isolated ESM consumer and execute the README and documentation examples. Rolldown compiles user modules and browser demo snippets. The stable npm package and the local development build can differ, so label preview-only features in the docs. Public imports use teleffect and its exported subpaths. Keep control-plane imports out of server and browser graphs.
- See [website/README.md](website/README.md) for the Nuxt documentation pipeline. Verify types, generation and Chromium tests with `pnpm verify:release` before release. Keep tests offline with respect to Telegram.
- Review public changes and deployment scope separately. The GitHub Pages branch contains only generated site files. Never include package archives, credentials, private project state or test output.
