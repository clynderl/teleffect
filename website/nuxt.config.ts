export default defineNuxtConfig({
  compatibilityDate: "2026-09-01",
  devtools: { enabled: false },
  telemetry: false,
  ssr: true,
  css: ["@fontsource-variable/geist", "@fontsource-variable/geist-mono", "~/assets/site.css"],
  app: {
    baseURL: process.env.NUXT_APP_BASE_URL || "/",
    head: {
      htmlAttrs: { lang: "en" },
      titleTemplate: "%s · Teleffect",
      link: [
        {
          rel: "icon",
          type: "image/svg+xml",
          href: (process.env.NUXT_APP_BASE_URL || "/") + "mark.svg",
        },
      ],
      meta: [{ name: "theme-color", content: "#090a10" }],
      script: [
        {
          innerHTML:
            "try{if(localStorage.getItem('teleffect-theme')==='light')document.documentElement.dataset.theme='light'}catch{}",
        },
      ],
    },
  },
  nitro: {
    prerender: {
      crawlLinks: true,
      failOnError: true,
      routes: ["/", "/docs", "/examples", "/changelog"],
    },
  },
  typescript: { strict: true },
})
