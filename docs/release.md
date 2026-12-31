# Release checklist

1. Start from a clean tree with the pinned pnpm version and a supported Node version. Run `pnpm install --frozen-lockfile` and `pnpm audit`. Review changes to the lockfile and transitive dependency overrides.
2. Install Chromium via `pnpm --filter @teleffect/website exec playwright install chromium`, or point CHROMIUM_PATH at your own Chromium. Run `pnpm verify:release`. This has no Telegram calls. Package installation uses the npm registry.
3. Confirm the version, imports, CLI help and changelog match. Keep the exact source revision, package and checksum together. Archive verification runs from the output folder with `sha256sum -c teleffect-0.1.0.tgz.sha256`. The checksum detects changes only if the checksum source is trusted.
4. Verify the real integration separately on an authorized, isolated test bot with `pnpm test:cloud`. This smoke test does not publish the bot or prove real user identity. Rehearse any writes and destructive operations only after reviewing their scope.
5. Before routing real traffic, validate Mini App auth and access controls, staged DB expansion, queue compatibility, alerting, failure handling and backups on the actual target setup. Preserve ownership and pending records. Test recovery from timeout and a rollback using previously reviewed code.

The build never publishes an npm package, creates a GitHub release or deploys a bot. The static Nuxt site is generated for /teleffect/ with `pnpm site:build`. The [website notes](../website/README.md) explain its independent publication path.
