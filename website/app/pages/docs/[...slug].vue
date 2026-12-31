<script setup lang="ts">
import { ChevronRight, ChevronLeft, Menu, Check, PenLine } from "@lucide/vue"
import pages from "../../../.data/pages.json"
import body from "../../../.data/articles.json"
const route = useRoute()
const index = computed(() => pages.findIndex((p) => p.path === route.path.replace(/\/$/, "")))
if (index.value < 0) throw createError({ statusCode: 404, statusMessage: "Page not found" })
const page = computed(() => pages[index.value] ?? pages[0]!)
const groups = [...new Set(pages.map((p) => p.group))]
const current = ref("")
const expanded = ref(false)
const content = ref<HTMLElement>()
const selected = ref(false)
const origin = (root: string) => "https://github.com/clynderl/teleffect/edit/main/" + root
const edit = computed(() =>
  origin(
    ["vue", "workflow", "deployment"].includes(page.value.id)
      ? "docs/" + page.value.id + ".md"
      : "website/content/" + page.value.id + ".md",
  ),
)
function scroll() {
  const headings = [...(content.value?.querySelectorAll("h2") ?? [])]
  current.value =
    (headings.filter((h) => h.getBoundingClientRect().top < 152).at(-1) ?? headings[0])?.id ?? ""
}
function enhance() {
  content.value?.querySelectorAll("pre").forEach((pre) => {
    if (pre.querySelector("button")) return
    const button = document.createElement("button")
    button.className = "copy-text"
    button.textContent = "Copy"
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(pre.querySelector("code")?.textContent ?? "")
        button.textContent = "Copied"
      } catch {
        button.textContent = "Unavailable"
      }
      setTimeout(() => (button.textContent = "Copy"), 1800)
    }
    pre.append(button)
  })
  scroll()
}
async function share() {
  try {
    await navigator.clipboard.writeText(window.location.href)
    selected.value = true
    setTimeout(() => (selected.value = false), 1800)
  } catch {
    selected.value = false
  }
}
onMounted(() => {
  enhance()
  window.addEventListener("scroll", scroll, { passive: true })
})
watch(index, async () => {
  expanded.value = false
  await nextTick()
  enhance()
})
onBeforeUnmount(() => window.removeEventListener("scroll", scroll))
useSeoMeta({ title: () => page.value.title, description: () => page.value.description })
</script>
<template>
  <div class="wrap doc-grid">
    <button class="doc-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      <Menu :size="18" />Documentation <ChevronRight :size="15" />
    </button>
    <aside :class="['left', { expanded }]">
      <nav aria-label="Documentation">
        <section v-for="group of groups" :key="group">
          <h3>{{ group }}</h3>
          <NuxtLink
            v-for="item in pages.filter((p) => p.group === group)"
            :key="item.path"
            :class="{ here: page.id === item.id }"
            :to="item.path"
            @click="expanded = false"
            >{{ item.title }}</NuxtLink
          >
        </section>
      </nav>
    </aside>
    <article class="doc">
      <div class="trail">
        <NuxtLink to="/docs">Docs</NuxtLink> <ChevronRight :size="14" /> {{ page.group
        }}<button @click="share">
          <Check v-if="selected" :size="15" />{{ selected ? "Copied" : "Copy link" }}
        </button>
      </div>
      <h1>{{ page.title }}</h1>
      <div ref="content" class="prose" v-html="body[page.id as keyof typeof body]"></div>
      <a class="edit" :href="edit"><PenLine :size="14" /> Edit on GitHub</a>
      <div class="surround">
        <NuxtLink v-if="index > 0" :to="pages[index - 1]!.path"
          ><ChevronLeft :size="16" />{{ pages[index - 1]!.title }}</NuxtLink
        >
        <NuxtLink v-if="index < pages.length - 1" :to="pages[index + 1]!.path"
          >{{ pages[index + 1]!.title }}<ChevronRight :size="16"
        /></NuxtLink>
      </div>
    </article>
    <aside class="right">
      <h3>On this page</h3>
      <a
        v-for="h in page.headings"
        :key="h.id"
        :class="{ active: current === h.id }"
        :href="'#' + h.id"
        >{{ h.title }}</a
      >
    </aside>
  </div>
</template>
