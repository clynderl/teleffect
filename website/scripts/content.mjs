import { mkdir, readFile, writeFile } from "node:fs/promises"
import MarkdownIt from "markdown-it"
import { createHighlighter } from "shiki"
import { examples } from "./examples.mjs"

const sections = [
  ["Start here", "index", "Introduction"],
  ["Start here", "platform", "Telegram Serverless"],
  ["Start here", "installation", "Installation"],
  ["Start here", "first-bot", "Your first bot"],
  ["Build", "compiler", "Compiling for Telegram"],
  ["Build", "handlers", "Bot handlers"],
  ["Build", "rpc", "Mini App RPC"],
  ["Build", "tasks", "Tasks and schedules"],
  ["Build", "storage", "Database and storage"],
  ["Build", "workflow", "Durable workflows", "../docs/workflow.md"],
  ["Integrations", "vue", "Vue and Nuxt", "../docs/vue.md"],
  ["Integrations", "nuxt", "Nuxt module"],
  ["Integrations", "react", "React and Next.js"],
  ["Ship", "testing", "Testing"],
  ["Ship", "deployment", "Deployment and recovery", "../docs/deployment.md"],
  ["Ship", "runtime", "Runtime limits"],
  ["Reference", "api", "API reference"],
]
const shiki = await createHighlighter({
  themes: ["github-dark", "github-light"],
  langs: ["typescript", "tsx", "jsx", "json", "bash", "vue", "javascript"],
})
const highlight = (code, lang) =>
  shiki.codeToHtml(code.trimEnd(), {
    lang: lang || "text",
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: false,
  })
const md = new MarkdownIt({
  html: false,
  typographer: false,
  highlight: (code, lang) => highlight(code, lang),
})
const pathOf = (id) => (id === "index" ? "/docs" : "/docs/" + id)
const articles = []
const base = process.env.NUXT_APP_BASE_URL || "/"
for (const [group, id, title, file] of sections) {
  const path = pathOf(id)
  const source = (await readFile(file || "content/" + id + ".md", "utf8"))
    .replace(/^# .*\n+/, "")
    .replaceAll("@teleffect/runtime", "teleffect")
    .replaceAll("@teleffect/", "teleffect/")
    .replaceAll(
      "../packages/alchemy/src/index.ts",
      "https://github.com/clynderl/teleffect/blob/main/packages/alchemy/src/index.ts",
    )
  const tokens = md.parse(
    source.replace(/ In this repository, the equivalent workspace packages are .*$/m, ""),
    {},
  )
  const headings = [],
    search = [{ title, id: "", text: "" }]
  for (const [i, token] of tokens.entries()) {
    if (token.tag === "h2" && token.nesting === 1) {
      const label = tokens[i + 1].content
      const slug = label
        .toLowerCase()
        .replace(/[^a-z\d]+/g, "-")
        .replace(/^-|-$/g, "")
      if (headings.some((h) => h.id === slug)) throw Error("Duplicate heading " + label)
      token.attrSet("id", slug)
      headings.push({ title: label, id: slug })
      search.push({ title: label, id: slug, text: "" })
    }
    if (token.type === "inline" || token.type === "fence") search.at(-1).text += " " + token.content
    for (const child of token.children ?? []) {
      const href = child.attrGet("href")
      if (href?.startsWith("/")) {
        if (
          !sections.some(([, id]) => pathOf(id) === href.split("#")[0]) &&
          !["/examples", "/changelog"].includes(href)
        )
          throw Error("Unknown link " + href)
        child.attrSet("href", base + href.slice(1))
      }
    }
  }
  const html = md.renderer.render(tokens, md.options, {})
  const description = search[0].text
    .trim()
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*]/g, "")
    .slice(0, 165)
  articles.push({ id, group, path, title, description, html, headings, search })
}
await mkdir(".data", { recursive: true })
await writeFile(
  ".data/pages.json",
  JSON.stringify(articles.map(({ html: _html, search: _search, ...meta }) => meta)),
)
await writeFile(
  ".data/search.json",
  JSON.stringify(
    articles.flatMap((page) =>
      page.search.map((item) => ({
        ...item,
        page: page.title,
        path: page.path + (item.id ? "#" + item.id : ""),
      })),
    ),
  ),
)
await writeFile(
  ".data/articles.json",
  JSON.stringify(Object.fromEntries(articles.map((a) => [a.id, a.html]))),
)
await writeFile(
  ".data/demos.json",
  JSON.stringify(
    examples.map((example) => ({ ...example, html: highlight(example.code, "typescript") })),
  ),
)
shiki.dispose()

// Compile the very snippets displayed on the site against an in-memory SDK.
// The real Telegram SDK and all Node-only control plane code stay out of the browser.
const { rolldown } = await import("rolldown")
const preview = `
    import handler from "demo:0"
    import endpoint from "demo:1"
    import task from "demo:2"
    import {sent} from "sdk"
    export async function execute(index, text) {
      if(index===1)return JSON.stringify(await endpoint({}, {initData:{user:{id:1,first_name:"Alex"}}}))
      const message={chat:{id:42},text}
      if(index===0)await handler(message,{update:{message}})
      else await task({version:1,chatId:42},{task:{name:"reminder"}})
      return sent.pop()
    }`
const bundle = await rolldown({
  input: "demo:main",
  platform: "browser",
  resolve: {
    alias: {
      "teleffect/native": "@teleffect/runtime/native",
      "teleffect/rpc": "@teleffect/rpc",
      teleffect: "@teleffect/runtime",
    },
  },
  plugins: [
    {
      name: "preview",
      resolveId(id) {
        if (/^(sdk|demo:(main|[0-9]+))$/.test(id)) return "\0" + id
      },
      load(id) {
        if (id === "\0demo:main") return preview
        if (id === "\0sdk")
          return "export const sent=[];export const api={sendMessage:async({text})=>sent.push(text)};export const EndpointError=Error;export const tasks={}"
        if (id.startsWith("\0demo:"))
          return { code: examples[Number(id.slice(6))].code, moduleType: "ts" }
      },
    },
  ],
  onLog(level, log, handler) {
    if (log.code === "UNRESOLVED_IMPORT") throw Error(log.message)
    if (log.code !== "CIRCULAR_DEPENDENCY") handler(level, log)
  },
})
try {
  await bundle.write({ file: ".data/play.js", format: "esm", minify: true, comments: false })
} finally {
  await bundle.close()
}
await writeFile(
  ".data/play.d.ts",
  "export declare function execute(index:number, text:string):Promise<string>",
)
