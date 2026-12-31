# Deployment and recovery

Use a separate Serverless-enabled bot per stage. An app id is public. Its token must stay in the control plane. Start with an empty bot.

## Commands

```text
teleffect status [--production]
teleffect check [root]
teleffect build [root]
teleffect run [root] <module> [input] [context]
teleffect plan [root] <stage> [--production]
teleffect deploy [root] <stage> <review> [--allow-removals] [--production]
teleffect recover [root] <stage> [--production]
teleffect migrate-preview [root] [--production]
```

The root defaults to the current directory. Use `teleffect --help`, `teleffect <command> --help` or `teleffect --version` for details. Results go to stdout and errors to stderr with exit status 1. Plan, deploy and recover print JSON.

`run tasks/health` treats a leading module name as the module. Write a project root with such a name as `./tasks/health`.

## Inspect delivery

Run `teleffect status [--production]` to inspect the bot. This works outside a project and uses the same target checks as other remote commands. The JSON result reports webhook synchronization, pending updates, expected and actual update names, queue counts, and schedule state. It omits webhook URLs, raw errors and job payloads.

Check both `webhook.inSync` and `queue.inSync` when automating diagnostics. The CLI can read a healthy response that reports a routing mismatch. The two services are read independently, so counts represent nearby observations. The command makes no changes to delivery settings.

## Choose the target

Every command that contacts Telegram needs TGCLOUD_TOKEN and one matching opt-in:

- By default TELEFFECT_TEST_APP must equal the token's app id.
- With `--production`, TELEFFECT_PRODUCTION_APP must equal it instead. The flag alone or the variable alone is refused.

The two variables must name different apps. `run` always refuses production because it executes real side effects. The stage name does not select a target. It labels which project stage owns the bot.

Inject the token from a secret manager. Never pass it as an argument. Before writing a build, the CLI refuses artifacts that contain the token in TGCLOUD_TOKEN. It cannot recognize other secrets, so review the output. Both the token and its secret part are redacted from CLI output.

## Review and deploy

1. Run `teleffect build` and your tests. Review the generated modules and schedule inputs. The static source, when configured, must already be built.
2. Run `teleffect plan dev`. Inspect the revision, artifact hash, code, static and schedule changes, and removals. Plan reads remote state without publishing anything.
3. To publish the reviewed plan, run `teleffect deploy dev "$REVIEW"`, substituting its exact review digest. If the plan removes any modules, static files or schedules, inspect every removal before deliberately adding `--allow-removals`. This includes obsolete hashed chunks.
4. Review schema changes separately with `teleffect migrate-preview`. This runs the official CLI with `migrate --local --dry-run`. Teleffect never applies migrations. For an approved additive migration use the official interactive `tgcloud migrate` from the reviewed build directory with the same bot token. Review the deployed schema and pending changes before confirming. Destructive changes need their own explicit approval and recovery plan.

The top-level keys in `teleffect.json` are `schedules` and `static`. Omitting a block preserves its deployed counterpart. An empty `schedules` object clears all schedules. Scheduling uses five-field UTC cron. The compiler validates task references and cron syntax. A worker checks its input when invoked. An existing schedule cannot refer to a removed task.

## Static Mini App hosting

Build the front end before running Teleffect. For a simple static site, set `"static": { "source": "web/dist", "spa": true }` in `teleffect.json`. The directory must be inside the project and contain `index.html`. For Nuxt or Next.js use a static export. With `spa` enabled, Telegram serves the entry page for missing extensionless routes.

To customize how Telegram serves the site, configure `immutable`, `headers` and `redirects`. Use this example only when the assets directory contains exclusively content-hashed files.

```json
{
  "static": {
    "source": "web/dist",
    "spa": true,
    "immutable": ["/assets/*"],
    "headers": [
      { "path": "/*", "set": { "Referrer-Policy": "no-referrer" } },
      { "path": "/index.html", "set": { "X-Robots-Tag": null } }
    ],
    "redirects": [{ "from": "/settings", "to": "/account", "status": 302 }]
  }
}
```

Use at most 50 rules per array. Match an exact path or a directory prefix ending in `/*`. Write paths directly, without percent encoding, whitespace, query strings or fragments.

- **Immutable assets.** Browsers can retain a matching file for a year. Change its name whenever the content changes. The compiler rejects immutable rules that cover HTML, including nested pages.
- **Response headers.** Later matching rules override earlier values. A null value removes a header. A rule can set up to 20 names with values up to 1,024 characters each. Telegram reserves transport headers and several other names. Check that your headers allow Telegram Web to embed your Mini App.
- **Redirects.** Existing files take priority. The first matching rule sends visitors to one fixed absolute path or HTTPS URL. The default status is 301. Choose 302, 307 or 308 when appropriate. Review the destination before publishing.

The compiler skips dot entries, rejects symlinks, private key extensions and reserved `api/` paths, and reads the remaining files into memory. Inspect the full output for secrets. Review the serving settings even when no file contents changed. Telegram performs the final [hosting validation](https://core.telegram.org/bots/serverless/#mini-app-front-end). To remove the hosted site, set `"static": false` and review the removal plan.

## Concurrency and ownership

The deployment planner follows the management protocol observed in [@tgcloud/cli 0.3.0](https://www.npmjs.com/package/@tgcloud/cli/v/0.3.0). This protocol can change independently. Run and migration preview use the CLI subprocess. Plan and deploy use HTTPS to access structured data and supply an explicit expected revision.

The review digest binds stage, app, observed revision, module contents, schedules and static manifest. Apply recompiles, reads the bot again and checks the digest. It prepares missing static blobs before the revision-guarded batch. A failed batch can leave unreferenced uploads. There is no force or automatic conflict retry.

After verifying the remote result the CLI atomically writes app, stage, revision and hashes under `.teleffect/ownership/`. Preserve this directory privately across runs and keep it out of version control. On ephemeral CI runners, restore it before plan and save it after every deploy or recover, including failed ones. Malformed state is an error and is never treated as an unowned bot.

Losing ownership or an unexpected normalization can require manual review. The adapter rejects unmanaged bots and drift. Inspect with official tools in a separate folder and recover the last verified metadata from backup. Do not clear ownership or edit a CLI snapshot to bypass conflicts. Redeploying an earlier commit requires a fresh review and does not undo database changes or queued work.

## Recover an interrupted deploy

Just before the deploy request the CLI writes `<app>.pending.json` beside the ownership file. It contains digests of the previous and reviewed states. A deploy request is never repeated. If its response is lost, the CLI reads the bot and accepts the deploy only if the exact reviewed result is live. A refused request (HTTP 4xx except 408) removes the record.

If the outcome stays unknown, plan and deploy stop until you run `teleffect recover <stage>` with the same root and target. It changes local state only:

- `applied`: the reviewed result is live and its ownership is saved.
- `not-applied`: the bot is unchanged and the record is cleared. Plan again. After a timeout, wait a minute before recovering, because a late request could still be applied.
- `nothing-pending`: there was nothing to do.
- An error means the bot matches neither state. The record is kept. Inspect the bot manually.

## Alchemy integration

The optional [provider](../packages/alchemy/src/index.ts) targets Alchemy 2.0.0-beta.88. Register `providers(manager, artifact)` in the stack with the Alchemy Stage service. Use one `Deployment("Bot", { appId, artifact: artifact.hash, review })` per existing bot. Obtain the digest from `plan(manager, stage, artifact, ownership)` using the last verified Alchemy output. The initial ownership is undefined. Keep the manager and compiled artifact in the provider closure. Only metadata enters state. Choose one owner per bot, either the CLI or Alchemy.

The provider retains resources on removal and rejects direct deletion. Retention can orphan a deployment if Alchemy forgets the state. No bot creation, enumeration, secrets binding, database rollback or automatic adoption is implemented. The Layer and lifecycle have offline tests against a fake manager. Diff rejects a plan with removals unless `allowRemovals` is true. A lost deploy response is checked as described above, but the provider writes no pending record. If the process stops between a deploy and the Alchemy state write, the next run reports drift or an unmanaged bot and needs manual state repair. A full Alchemy stack deployment and Telegram writes have not been exercised.
