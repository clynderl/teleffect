import vm from "node:vm"
import { posix } from "node:path"

export function sandbox(
  sources: Record<string, string>,
  sdk: Record<string, Record<string, unknown>> = {},
) {
  const context = vm.createContext({ console, TextEncoder, TextDecoder, crypto })
  const modules = new Map<string, vm.Module>()
  for (const [id, values] of Object.entries(sdk)) {
    modules.set(
      id,
      new vm.SyntheticModule(
        Object.keys(values),
        function () {
          for (const [k, v] of Object.entries(values)) this.setExport(k, v)
        },
        { context, identifier: id },
      ),
    )
  }
  for (const [id, code] of Object.entries(sources)) {
    modules.set(id, new vm.SourceTextModule(code, { context, identifier: id }))
  }
  function get(id: string) {
    const mod = modules.get(id)
    if (!mod) throw Error("Unknown module " + id)
    return mod
  }
  async function evaluate(id: string) {
    const mod = get(id)
    if (mod.status === "unlinked")
      await mod.link((spec, ref) =>
        get(spec.startsWith(".") ? posix.join(posix.dirname(ref.identifier), spec) : spec),
      )
    if (mod.status === "linked") await mod.evaluate({ timeout: 2000 })
    if (mod.status === "errored") throw mod.error
    return mod.namespace as Record<string, unknown>
  }
  // Two entrypoints can import the same chunk before its first link finishes.
  // Serialize graph initialization only. Handlers themselves can run concurrently.
  let ready = Promise.resolve()
  function load(id: string) {
    const initialized = ready.then(() => evaluate(id))
    ready = initialized.then(
      () => {},
      () => {},
    )
    return initialized
  }
  return {
    load,
    async invoke(id: string, input: unknown, ctx: unknown = {}) {
      const fn = (await load(id + ".js")).default
      if (typeof fn !== "function") throw Error("Missing default function " + id)
      return fn(input, ctx)
    },
  }
}
