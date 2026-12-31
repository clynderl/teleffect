# Teleffect examples

These standalone projects use the workspace packages from `0.2.0-dev.0`. The public `teleffect@0.1.0` release predates the Rolldown compiler and typed KV pagination.

| Example                           | Try it                                      | What to inspect                                                          |
| --------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------ |
| [Button poll](./button-poll/)     | Send `/poll`, pick a drink and check totals | Callback queries, atomic KV insertion and expiry                         |
| [Private notes](./private-notes/) | Create a note, then race two edits          | Shared Mini App contracts, authenticated ownership and compare-and-swap  |
| [Playground](./playground/src/)   | Run `pnpm playground check`                 | Message routing, a scheduled reminder, a profile endpoint and SQL schema |

## Run locally

Use Node.js 24.12+ and the pnpm version pinned in the root package. From the repository root, install dependencies, build the workspace and run the two example suites.

```sh
pnpm install --frozen-lockfile
pnpm build
node --experimental-vm-modules --test tests/examples.test.mjs
```

Each guide includes an offline invocation. The tests compile the actual entrypoints with Rolldown, load the resulting modules in Node’s V8 sandbox and supply an in-memory SDK. No token or network connection to Telegram is required.

Each project is a separate bot revision. If you later deploy an example, use an isolated test bot and review the deployment plan. Deploying one project can replace handlers from another.
