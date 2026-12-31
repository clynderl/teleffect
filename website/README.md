# Teleffect documentation

Run `pnpm site:dev` from the repository root. Set up the workspace first with `pnpm install --frozen-lockfile`.

## Authoring

Edit Markdown in content/ and the section order in scripts/content.mjs. The workflow, Vue and deployment chapters share their source with the repository docs. Restart the dev command after changing Markdown or example sources. Page headings, previous and next links, and the local search index come from the same content. Shiki highlights the code at build time. The three browser demos compile the displayed TypeScript against the local runtime and a mock SDK. No Telegram credentials belong here.

The [Nuxt website](https://github.com/nuxt/nuxt.com) informed the navigation, page structure and search. Teleffect uses a separate visual system, a hand-drawn SVG paper plane, Geist fonts, Lucide icons and its own Markdown pipeline.

## Checks and publishing

Run `pnpm site:check`, `pnpm site:build` and `pnpm site:test` from the root. Tests use Playwright Chromium. Set CHROMIUM_PATH to use a system binary. Local tests intercept browser requests and serve the generated files under the real GitHub Pages subpath. Set LIVE_PAGES=1 only when verifying the published site.

GitHub Pages serves the root of the gh-pages branch. Publish only website/.output/public and a .nojekyll file, after checking the generated site. The source branch and the package archive are separate. The website build does not upload anything.
