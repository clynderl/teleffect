import { addImports, addPluginTemplate, defineNuxtModule } from "@nuxt/kit"
import type { NuxtModule } from "nuxt/schema"

export interface ModuleOptions {
  /** Auto-import the composables exported by teleffect/vue. Defaults to true. */
  autoImports?: boolean
  /** Include Telegram's official Mini App SDK in the document head. Defaults to false. */
  sdk?: boolean
  /** Default RPC response timeout in milliseconds. Composables may override it. */
  timeoutMs?: number
}

// Keep the import in the app graph so the provider and composables share the
// consumer's teleffect/vue instance, including under pnpm's strict resolution.
const plugin = (timeoutMs?: number) => `
import { defineNuxtPlugin } from "#app/nuxt"
import { telegramTransportKey, telegramTimeoutKey } from "teleffect/vue"

export default defineNuxtPlugin({
  name: "teleffect",
  setup({ vueApp }) {
    ${timeoutMs === undefined ? "" : `vueApp.provide(telegramTimeoutKey, ${timeoutMs})`}
    vueApp.provide(telegramTransportKey, () => {
      const transport = globalThis.Telegram?.WebApp?.Serverless
      return typeof transport?.call === "function" ? transport : undefined
    })
  }
})
`

const sdkUrl = "https://telegram.org/js/telegram-web-app.js"
const teleffect: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: { name: "teleffect-nuxt", configKey: "teleffect", compatibility: { nuxt: "^4.0.0" } },
  defaults: { autoImports: true, sdk: false },
  setup(options, nuxt) {
    if (typeof options.autoImports !== "boolean" || typeof options.sdk !== "boolean")
      throw new TypeError("teleffect.autoImports and teleffect.sdk must be booleans")
    const { timeoutMs } = options
    if (
      timeoutMs !== undefined &&
      (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
    )
      throw new RangeError("teleffect.timeoutMs must be an integer from 1 to 2147483647")
    if (options.autoImports) {
      addImports(
        ["useTelegramQuery", "useTelegramMutation", "provideTelegramTransport"].map((name) => ({
          name,
          from: "teleffect/vue",
        })),
      )
    }
    addPluginTemplate({
      filename: "teleffect.client.mjs",
      mode: "client",
      getContents: () => plugin(timeoutMs),
    })
    if (options.sdk) {
      const scripts = (nuxt.options.app.head.script ??= [])
      if (
        !scripts.some(
          (tag) => typeof tag?.src === "string" && tag.src.split(/[?#]/, 1)[0] === sdkUrl,
        )
      )
        scripts.unshift({ src: sdkUrl + "?65", key: "teleffect-sdk", tagPriority: "critical" })
    }
  },
})

export default teleffect
