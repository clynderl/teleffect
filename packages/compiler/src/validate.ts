import { parse, type Identifier, type Literal } from "acorn"
import { simple } from "acorn-walk"
import { analyze } from "eslint-scope"
import { posix } from "node:path"

const unsupported = new Set(
  "process require Buffer __dirname __filename fetch AbortController AbortSignal setTimeout clearTimeout setInterval clearInterval setImmediate clearImmediate queueMicrotask structuredClone window document URL URLSearchParams atob btoa Blob Headers ReadableStream XMLHttpRequest WebSocket EventSource Worker MessageChannel navigator localStorage sessionStorage".split(
    " ",
  ),
)
const unavailableEffects = new Set([
  "sleep",
  "delay",
  "timeout",
  "timeoutOption",
  "timeoutOrElse",
  "forkDetach",
])
const nameOf = (id: Identifier | Literal) => (id.type === "Identifier" ? id.name : String(id.value))
const parseModule = (code: string) =>
  parse(code, { ecmaVersion: 2025, sourceType: "module", ranges: true })

// Check user code separately. Dependencies such as Effect include feature probes and
// fallback branches for hosts that do have timers, AbortController, etc.
export function inspect(code: string, file: string) {
  const ast = parseModule(code)
  function fail(reason: string): never {
    throw Error(file + ": " + reason)
  }
  const scopes = analyze(ast as unknown as Parameters<typeof analyze>[0], {
    ecmaVersion: 2025,
    sourceType: "module",
  })
  const globals = new Set<unknown>()
  for (const { identifier } of scopes.globalScope?.through ?? []) {
    if (unsupported.has(identifier.name)) fail("unsupported global " + identifier.name)
    if (identifier.name === "globalThis") globals.add(identifier)
  }
  const moduleScope = scopes.scopes.find((s) => s.type === "module")
  const effects = new Set<unknown>()
  for (const stmt of ast.body) {
    if (stmt.type !== "ImportDeclaration") continue
    const source = stmt.source.value
    for (const binding of stmt.specifiers) {
      const imported = binding.type === "ImportSpecifier" ? nameOf(binding.imported) : "*"
      if (source === "effect/Effect" && unavailableEffects.has(imported))
        fail("unsupported Effect." + imported)
      if (
        (source === "effect/Effect" && imported === "*") ||
        (source === "effect" && imported === "Effect")
      ) {
        for (const ref of moduleScope?.set.get(binding.local.name)?.references ?? [])
          effects.add(ref.identifier)
      }
    }
  }
  simple(ast, {
    ImportExpression() {
      fail("dynamic import is unsupported")
    },
    MemberExpression(node) {
      const name =
        !node.computed && node.property.type === "Identifier"
          ? node.property.name
          : node.property.type === "Literal"
            ? String(node.property.value)
            : ""
      if (globals.has(node.object) && unsupported.has(name)) fail("unsupported global " + name)
      if (effects.has(node.object) && unavailableEffects.has(name))
        fail("unsupported Effect." + name)
    },
  })
}

// esbuild resolves .js → .ts and tsconfig aliases before applying the absolute
// external rule. Relocate only the resulting module specifiers, never user data.
export function linkModule(code: string, file: string, exportsByFile: Map<string, string[]>) {
  const ast = parseModule(code)
  simple(ast, {
    ImportExpression() {
      throw Error(file + ": dynamic import is unsupported")
    },
  })
  let output = code
  for (const stmt of ast.body.toReversed()) {
    if (
      stmt.type !== "ImportDeclaration" &&
      stmt.type !== "ExportNamedDeclaration" &&
      stmt.type !== "ExportAllDeclaration"
    )
      continue
    if (!stmt.source) continue
    const { start, end, value } = stmt.source
    const spec = String(value)
    if (/^sdk(?:\/(?:db|api|fetch|tasks))?$/.test(spec)) continue
    const dir = posix.dirname(file)
    let dep = posix.join(dir, spec)
    if (spec === "../src/schema.ts" || dep === "../src/schema.ts") {
      dep = "schema.js"
      const rel = posix.relative(dir, dep)
      output =
        output.slice(0, start) +
        JSON.stringify(rel.startsWith(".") ? rel : "./" + rel) +
        output.slice(end)
    }
    const available = exportsByFile.get(dep)
    if (!/^\.{1,2}\//.test(spec) || !available) throw Error(file + ": invalid import " + spec)
    if (stmt.type === "ExportAllDeclaration") continue
    for (const binding of stmt.specifiers) {
      if (binding.type === "ImportNamespaceSpecifier") continue
      const name =
        binding.type === "ImportDefaultSpecifier"
          ? "default"
          : nameOf(binding.type === "ImportSpecifier" ? binding.imported : binding.local)
      if (!available.includes(name)) throw Error(file + ": " + dep + " does not export " + name)
    }
  }
  return output
}
