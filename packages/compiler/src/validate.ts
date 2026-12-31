import { parse } from "acorn"
import { simple } from "acorn-walk"
import { analyze } from "eslint-scope"
import { posix } from "node:path"

const unsupported = new Set(
  "process require Buffer __dirname __filename fetch AbortController AbortSignal setTimeout clearTimeout setInterval clearInterval setImmediate queueMicrotask structuredClone window document URL URLSearchParams atob btoa Blob Headers ReadableStream XMLHttpRequest WebSocket".split(
    " ",
  ),
)
export function inspect(code: string, file: string, modules?: Set<string>) {
  const ast = parse(code, { ecmaVersion: 2025, sourceType: "module", ranges: true })
  function fail(reason: string): never {
    throw Error(file + ": " + reason)
  }
  function check(spec: unknown) {
    if (!modules || typeof spec !== "string") return
    if (/^sdk(?:\/(?:db|api|fetch|tasks))?$/.test(spec)) return
    if (!/^\.{1,2}\/.*\.js$/.test(spec) || !modules.has(posix.join(posix.dirname(file), spec)))
      fail("invalid import " + spec)
  }
  simple(ast, {
    ImportExpression() {
      fail("dynamic import is unsupported")
    },
    ImportDeclaration(node) {
      check(node.source.value)
    },
    ExportAllDeclaration(node) {
      check(node.source.value)
    },
    ExportNamedDeclaration(node) {
      check(node.source?.value)
    },
    MemberExpression(node) {
      if (modules || node.object.type !== "Identifier") return
      const name =
        node.property.type === "Identifier"
          ? node.property.name
          : node.property.type === "Literal"
            ? String(node.property.value)
            : ""
      if (node.object.name === "globalThis" && unsupported.has(name))
        fail("unsupported global " + name)
      if (node.object.name === "Effect" && ["sleep", "timeout", "forkDetach"].includes(name))
        fail("unsupported Effect." + name)
    },
  })
  // Effect itself has feature probes and uncalled fallback branches for other hosts.
  if (!modules) {
    const scope = analyze(ast as unknown as Parameters<typeof analyze>[0], {
      ecmaVersion: 2025,
      sourceType: "module",
    })
    for (const ref of scope.globalScope?.through ?? [])
      if (unsupported.has(ref.identifier.name)) fail("unsupported global " + ref.identifier.name)
  }
}
