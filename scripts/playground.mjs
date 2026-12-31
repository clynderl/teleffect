import { parse } from "../packages/cli/dist/args.js"
const argv = process.argv.slice(2)
try {
  const args = parse(argv)
  if ("root" in args && args.root === "." && !argv.includes("."))
    process.argv.splice(3, 0, "examples/playground")
} catch {
  // Delegate usage and exit codes to the CLI.
}
await import("../packages/cli/dist/index.js")
