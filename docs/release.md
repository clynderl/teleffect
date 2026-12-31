# Release checklist

1. Start from a clean tree with the pinned pnpm version and a supported Node version. Run `pnpm install --frozen-lockfile` and `pnpm audit`. Review changes to the lockfile and transitive dependency overrides.
2. Install Chromium via `pnpm --filter @teleffect/website exec playwright install chromium`, or point CHROMIUM_PATH at your own Chromium. Run `pnpm verify:release`. This has no Telegram calls. Package installation uses the npm registry.
3. Confirm the version, imports, CLI help and changelog match. Keep the exact source revision, package and checksum together. In the output folder run `sha256sum -c` on each corresponding `.tgz.sha256` file. Verify the core and Nuxt archives separately. Run `pnpm test:nuxt` and `pnpm test:next` against a freshly built archive for SSR, static export and hydration checks. The checksum detects changes only if the checksum source is trusted.
4. Verify the real integration separately on an authorized, isolated test bot with `pnpm test:cloud`. This smoke test does not publish the bot or prove real user identity. Rehearse any writes and destructive operations only after reviewing their scope.
5. Before routing real traffic, validate Mini App auth and access controls, staged DB expansion, queue compatibility, alerting, failure handling and backups on the actual target setup. Preserve ownership and pending records. Test recovery from timeout and a rollback using previously reviewed code.

The build never publishes an npm package, creates a GitHub release or deploys a bot. The static Nuxt site is generated for /teleffect/ with `pnpm site:build`. The [website notes](../website/README.md) explain its independent publication path.

## Verify a public release

Publish the reviewed archives with the core package first. Keep the original archives and their checksums for GitHub Releases. After the public registry advertises both versions, run `pnpm test:published`. This checks the latest tags, peer range, registry integrity and downloaded bytes against the local archives, then runs the installation guide using public npm packages. Allow for propagation if a successful publication is still pending in the registry. Avoid resubmitting an accepted publication.

Check that the Git tag resolves to the source commit and download both assets and their checksums from the release. After deploying the documentation, run `LIVE_PAGES=1 pnpm site:test` to verify the release links and installation commands against GitHub Pages.
