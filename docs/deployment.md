# Deployment and recovery

Use a separate Serverless-enabled test bot per stage. The CLI requires a matching TGCLOUD_TOKEN and TELEFFECT_TEST_APP. An app id is public. Its token must stay in the control plane. Start with an empty bot.

## Review and deploy

1. Run `pnpm verify`. Review the generated modules and schedule inputs. The static source, when configured, must already be built.
2. Run `pnpm playground plan examples/playground dev`. Inspect the revision, artifact hash, code, static and schedule changes, and removals. Plan reads remote state without publishing anything.
3. To publish the reviewed plan, run `pnpm playground deploy examples/playground dev "$REVIEW"`, substituting its exact review digest. If the plan removes any modules, static files or schedules, inspect every removal before deliberately adding `--allow-removals`. This includes obsolete hashed chunks.
4. Review schema changes separately with `pnpm playground migrate-preview`. This runs the official CLI with `migrate --local --dry-run`. Teleffect never applies migrations. For an approved additive migration use the official interactive `tgcloud migrate` from the reviewed build directory with the same bot token. Review the deployed schema and pending changes before confirming. Destructive changes need their own explicit approval and recovery plan.

The compiler uses file conventions. The only supported top-level keys in teleffect.json are schedules and static. For a Mini App set `"static": { "source": "web/dist", "spa": true }`. The directory must be inside the project and have index.html. Dot entries are skipped. Symlinks, private key files and reserved api/ paths are rejected. Review all remaining files before publishing. Static files are read into memory. Headers, redirects and custom cache rules are outside this adapter.

An omitted block leaves its deployed counterpart alone. An empty schedules object clears schedules. A false static value removes hosting. Scheduling uses five-field UTC cron. The compiler validates task references and cron syntax. The task schema checks its input when invoked. An existing schedule cannot refer to a removed task.

## Concurrency and ownership

The deployment planner follows the management protocol observed in [@tgcloud/cli 0.3.0](https://www.npmjs.com/package/@tgcloud/cli/v/0.3.0). This protocol can change independently. Run and migration preview use the CLI subprocess. Plan and deploy use HTTPS to access structured data and supply an explicit expected revision.

The review digest binds stage, app, observed revision, module contents, schedules and static manifest. Apply recompiles, reads the bot again and checks the digest. It prepares missing static blobs before the revision-guarded batch. A failed batch can leave unreferenced uploads. There is no force or automatic conflict retry.

After verifying the remote result the CLI atomically writes app, stage, revision and hashes under `.teleffect/ownership/`. Preserve this directory privately across runs. Losing state, an ambiguous network failure, an unexpected normalization or an interrupted deployment can require manual review. The adapter rejects unmanaged bots and drift. Inspect with official tools in a separate folder and recover the last verified metadata from backup. Do not clear ownership or edit a CLI snapshot to bypass conflicts. Redeploying an earlier commit requires a fresh review and does not undo database changes or queued work.

## Alchemy integration

The optional [provider](../packages/alchemy/src/index.ts) targets Alchemy 2.0.0-beta.88. Register `providers(manager, artifact)` in the stack with the Alchemy Stage service. Use one `Deployment("Bot", { appId, artifact: artifact.hash, review })` per existing bot. Obtain the digest from `plan(manager, stage, artifact, ownership)` using the last verified Alchemy output. The initial ownership is undefined. Keep the manager and compiled artifact in the provider closure. Only metadata enters state. Choose one owner per bot, either the CLI or Alchemy.

The provider retains resources on removal and rejects direct deletion. Retention can orphan a deployment if Alchemy forgets the state. No bot creation, enumeration, secrets binding, database rollback or automatic adoption is implemented. The Layer and lifecycle have offline tests against a fake manager. A full Alchemy stack deployment and Telegram writes have not been exercised.
