# Telegram Serverless

[Telegram Serverless](https://core.telegram.org/bots/serverless/) hosts your bot’s JavaScript, runs it when work arrives and provides the Bot API, database, storage and task queue. Teleffect compiles TypeScript into those modules and supplies each invocation with an Effect scope.

## Follow a request

Consider a reminder bot with a Mini App. A user sends a command, opens a screen to see upcoming reminders and receives a message later. Those are three independent invocations.

| Trigger                     | Source file                      | Available context                                                                         |
| --------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------- |
| User sends a message        | `src/handlers/message.ts`        | The message is the input. `Invocation` includes the full update and its ID.               |
| Mini App requests reminders | `src/endpoints/listReminders.ts` | The client supplies a JSON object. `AuthUser` comes from Telegram’s verified launch data. |
| A reminder becomes due      | `src/tasks/remind.ts`            | The worker receives a saved payload and task timing metadata. It has no signed-in user.   |

Resolve permissions before accepting a reminder. Save its owner, destination and delivery state in [persistent storage](/docs/storage). Pass a stable reminder ID to the [worker](/docs/tasks) so it can check whether the reminder is still active. A restart, deployment or different invocation can discard in-memory variables.

## Understand the project layout

Node.js runs the compiler on your machine. `teleffect build` writes a directory named after the artifact hash under `.teleffect/`. Telegram runs the JavaScript inside its own V8 environment.

| Project input                                   | Build output                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| `src/schema.ts`                                 | One `tgcloud/schema.js` module, even when there are no tables                |
| `src/handlers/`, `src/endpoints/`, `src/tasks/` | Flat sets of JavaScript entry points in the corresponding `tgcloud/` folders |
| Shared source and npm imports                   | Bundled code, with shared modules under `tgcloud/lib/chunks/` when needed    |
| `teleffect.json`                                | Generated `tgcloud.jsonc` with deployment settings                           |
| Configured static build folder                  | A copy of the front end under `web/`                                         |

Keep shared files outside the three entry folders. A handler filename must match a supported [update type](https://core.telegram.org/bots/api#update). Keep the task or endpoint filename aligned with its contract name. Edit TypeScript and rebuild to make changes. Manual edits to a generated artifact fail the integrity check.

## Separate the three environments

- **Bot runtime.** Server entry points import `teleffect/native`. Telegram supplies virtual modules such as `sdk` and `sdk/db` when it executes the code. The platform authenticates Bot API calls for you. See [runtime limits](/docs/runtime) before adding a dependency.
- **Mini App.** Import shared contracts and `teleffect/rpc`. Keep the native SDK, deployment modules and secrets out of the browser bundle. Use a mock transport during local development.
- **Build and deployment.** Use the CLI or the Node APIs in `teleffect/compiler` and `teleffect/deploy`. Only commands that contact Telegram need the Serverless CLI credential. Keep it in the deployment environment.

## Connect the Mini App

Generate static files before compiling the bot. For example, a Vite app under `web/` can use this `teleffect.json` at the bot project root.

```json
{
  "static": {
    "source": "web/dist",
    "spa": true
  }
}
```

The folder needs an `index.html`. For Nuxt or Next.js, generate a static export first. Telegram serves the files at the root of the app’s own host. Reserve `/api/` for endpoints. Check that your response headers allow Telegram Web to embed the app in a frame.

After a [reviewed deployment](/docs/deployment), configure the hosted URL in [BotFather](https://t.me/BotFather). Launch the Mini App through Telegram. Its [Serverless client](https://core.telegram.org/bots/webapps#serverless) sends launch data with the call. Telegram validates that data before invoking your [endpoint](/docs/rpc). Opening the static URL in an ordinary browser or supplying a synthetic context in a test cannot demonstrate live sign-in.

## Diagnose a deployment

A verified module deployment confirms the code on the bot. Check the delivery route and the queue separately.

| Symptom                                           | First check                                                                                                                                                                        |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A new handler sees no traffic                     | Inspect the [managed webhook](https://core.telegram.org/bots/serverless/#webhook), its delivery errors, pending updates and `allowed_updates`. This list can lag a handler change. |
| An endpoint returns `UNAUTHORIZED` before it runs | Confirm the app opened in Telegram on the correct hosted origin. Check the Web App SDK and launch context.                                                                         |
| A call returns `ENDPOINT_ERROR`                   | The endpoint refused the request. Check the public error code and contract.                                                                                                        |
| A reminder has not arrived                        | Inspect the [queue and schedules](https://core.telegram.org/bots/serverless/#tasks) and your own delivery record. The platform exposes aggregate counts.                           |
| A new table is missing                            | Review `teleffect migrate-preview`. Deploying a schema and applying a migration are separate steps.                                                                                |

With the official Telegram CLI installed and pointed at the intended bot, `tgcloud webhook` and `tgcloud tasks` inspect delivery state. If a webhook is out of sync, confirm which service should receive updates before authorizing `tgcloud webhook sync`. Adding `--drop-pending` discards queued updates.

**Preview** — The local `teleffect-0.2.0-dev.0.tgz` build adds `teleffect status` for read-only webhook, queue and schedule checks. Use the same target selection as [deployment](/docs/deployment). With npm release `0.1.0`, run the two official CLI commands directly.

## Choose a test

1. Use the [local harness](/docs/testing) to assert business behavior with controlled SDK responses.
2. Run a safe probe on an isolated test bot to check host compatibility. A cloud run executes local modules with live services. It can change data, send messages or enqueue deployed tasks.
3. Deploy to staging to check actual update delivery, Mini App authentication and worker execution. Exercise a failure path and verify cleanup before routing production traffic.
