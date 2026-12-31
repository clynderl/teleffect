<script setup lang="ts">
import { Menu, X, Sun, Moon, Search, ArrowUpRight } from "@lucide/vue"
const route = useRoute()
const menu = ref(false)
const search = ref(false)
const light = ref(false)
const links = [
  ["Docs", "/docs"],
  ["Examples", "/examples"],
  ["Changelog", "/changelog"],
] as const
const repo = "https://github.com/clynderl/teleffect"
const path = computed(() => route.path.replace(/\/$/, ""))
useHead(() => ({
  link: [{ rel: "canonical", href: "https://clynderl.github.io/teleffect" + path.value + "/" }],
}))
function toggle() {
  light.value = !light.value
  document.documentElement.dataset.theme = light.value ? "light" : "dark"
  try {
    localStorage.setItem("teleffect-theme", document.documentElement.dataset.theme)
  } catch {}
}
function key(e: KeyboardEvent) {
  if (
    (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) ||
    (e.key === "/" && !search.value && !(e.target instanceof HTMLInputElement))
  ) {
    e.preventDefault()
    menu.value = false
    search.value = true
  }
  if (e.key === "Escape") menu.value = false
}
onMounted(() => {
  light.value = document.documentElement.dataset.theme === "light"
  window.addEventListener("keydown", key)
})
onUnmounted(() => window.removeEventListener("keydown", key))
watch(
  () => route.fullPath,
  () => {
    menu.value = false
    search.value = false
  },
)
</script>
<template>
  <div>
    <a class="skip" href="#main">Skip to content</a>
    <header class="top">
      <div class="wrap nav">
        <Brand />
        <nav :class="{ open: menu }" aria-label="Site">
          <NuxtLink
            v-for="[name, href] in links"
            :key="href"
            :to="href"
            :class="{ active: path === href || path.startsWith(href + '/') }"
            @click="menu = false"
            >{{ name }}</NuxtLink
          >
        </nav>
        <div class="actions">
          <button
            class="search"
            aria-label="Search docs"
            @click="
              search = true;
              menu = false
            "
          >
            <Search :size="16" /><span>Search docs</span><kbd>⌘ K</kbd>
          </button>
          <a :href="repo" class="icon" aria-label="GitHub repository"><GithubIcon /></a>
          <button class="icon theme" aria-label="Toggle theme" @click="toggle">
            <Moon v-if="light" /><Sun v-else />
          </button>
          <button
            class="icon burger"
            :aria-expanded="menu"
            aria-label="Navigation"
            @click="menu = !menu"
          >
            <X v-if="menu" /><Menu v-else />
          </button>
        </div>
      </div>
    </header>
    <main id="main"><NuxtPage /></main>
    <footer class="wrap">
      <Brand /><span>Built for Telegram Serverless</span
      ><a :href="repo">GitHub <ArrowUpRight :size="15" /></a>
    </footer>
    <LazySearchDialog v-if="search" @close="search = false" />
  </div>
</template>
