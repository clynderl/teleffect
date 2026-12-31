import { parseArgs } from "node:util"

const commands = {
  status: [
    "[--production]",
    "Read webhook, queue and schedule diagnostics without changing the bot",
  ],
  check: ["[root]", "Compile and validate the project without writing files"],
  build: ["[root]", "Write the native modules to .teleffect/<hash> and print the path"],
  run: [
    "[root] <module> [input] [context]",
    "Run one module on Telegram without deploying it. Real services, test app only",
  ],
  plan: ["[root] <stage> [--production]", "Read the bot and print the changes and review digest"],
  deploy: [
    "[root] <stage> <review> [--allow-removals] [--production]",
    "Publish exactly the reviewed plan",
  ],
  recover: [
    "[root] <stage> [--production]",
    "Settle an interrupted deploy. Reads the bot and updates local ownership only",
  ],
  "migrate-preview": ["[root] [--production]", "Show pending schema changes without applying them"],
} as const
type Command = keyof typeof commands
const isCommand = (name: string): name is Command => Object.hasOwn(commands, name)

export function help(topic?: Command) {
  if (topic) return `Usage: teleffect ${topic} ${commands[topic][0]}\n\n${commands[topic][1]}.`
  return `Usage: teleffect <command> [root] [arguments]

Commands:
${Object.entries(commands)
  .map(([name, [usage, about]]) => `  ${name} ${usage}\n      ${about}`)
  .join("\n")}

Options:
  --allow-removals  Permit the removals listed in the reviewed plan
  --production      Target the production app instead of the test app
  -h, --help        Show help for teleffect or one command
  -v, --version     Show the version

The root defaults to the current directory. Write a root named like a module as ./tasks/name.

Environment:
  TGCLOUD_TOKEN             CLI access token from BotFather. Never pass it as an argument
  TELEFFECT_TEST_APP        App id (app123) that the token must match by default
  TELEFFECT_PRODUCTION_APP  App id that the token must match with --production`
}

interface Base {
  root: string
  production: boolean
}
export type Args =
  | { command: "help"; topic?: Command }
  | { command: "version" }
  | { command: "status"; production: boolean }
  | (Base & { command: "check" | "build" | "migrate-preview" })
  | (Base & { command: "plan" | "recover"; stage: string })
  | (Base & { command: "deploy"; stage: string; review: string; allowRemovals: boolean })
  | (Base & { command: "run"; module: string; input: string; context: string })

const entry = /^(?:handlers|endpoints|tasks)\/\w+$/

export function parse(argv: string[]): Args {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      production: { type: "boolean", default: false },
      "allow-removals": { type: "boolean", default: false },
    },
  })
  const [name, ...rest] = positionals
  if (values.version) return { command: "version" }
  if (values.help || name === "help") {
    const topic = name === "help" ? rest[0] : name
    if (topic !== undefined && !isCommand(topic)) throw Error("Unknown command " + topic)
    return { command: "help", topic }
  }
  if (name === undefined) throw Error("Expected a command\n\n" + help())
  if (!isCommand(name)) throw Error(`Unknown command ${name}. Run teleffect --help`)
  const { production, "allow-removals": allowRemovals } = values
  const fail = (reason: string) => Error(reason + "\n\n" + help(name))
  if (allowRemovals && name !== "deploy") throw fail("--allow-removals applies only to deploy")
  if (production && (name === "check" || name === "build"))
    throw fail("--production applies only to commands that contact Telegram")

  if (name === "status") {
    if (rest.length) throw fail("Unexpected arguments")
    return { command: name, production }
  }
  if (name === "run") {
    // A leading module means the root was omitted, unless a module follows it.
    const short = entry.test(rest[0] ?? "") && !entry.test(rest[1] ?? "")
    const [root, module, input = "{}", context = "{}", ...extra] = short ? [".", ...rest] : rest
    if (!root || !module || extra.length) throw fail("Expected a module")
    return { command: name, root, production, module, input, context }
  }
  const required = name === "deploy" ? 2 : name === "plan" || name === "recover" ? 1 : 0
  if (rest.length < required || rest.length > required + 1) throw fail("Unexpected arguments")
  const root = rest.length > required ? rest.shift()! : "."
  if (!root) throw fail("Expected a root")
  const base = { root, production }
  if (name === "check" || name === "build" || name === "migrate-preview")
    return { command: name, ...base }
  const stage = rest[0]!
  if (!/^\w[-\w]*$/.test(stage)) throw fail("Invalid stage")
  if (name !== "deploy") return { command: name, ...base, stage }
  const review = rest[1]!
  if (!/^[a-f0-9]{64}$/.test(review)) throw fail("Expected the 64-character review digest")
  return { command: name, ...base, stage, review, allowRemovals }
}

/** Require the token to match the app that was explicitly opted in for this kind of command. */
export function target(command: string, production: boolean, env: NodeJS.ProcessEnv) {
  const token = env.TGCLOUD_TOKEN ?? ""
  if (!/^app\d+:[\w-]+$/.test(token))
    throw Error("Set TGCLOUD_TOKEN to a CLI access token (app<id>:<secret>)")
  const app = token.split(":")[0]
  const { TELEFFECT_TEST_APP: test, TELEFFECT_PRODUCTION_APP: live } = env
  if (test && test === live)
    throw Error("TELEFFECT_TEST_APP and TELEFFECT_PRODUCTION_APP must be different apps")
  if (production) {
    if (command === "run") throw Error("run executes real side effects. Use an isolated test app")
    if (app !== live)
      throw Error("--production requires TELEFFECT_PRODUCTION_APP matching TGCLOUD_TOKEN")
  } else if (app === live) throw Error("TGCLOUD_TOKEN is for the production app. Use --production")
  else if (app !== test)
    throw Error("Set TELEFFECT_TEST_APP matching TGCLOUD_TOKEN for an isolated bot")
}
