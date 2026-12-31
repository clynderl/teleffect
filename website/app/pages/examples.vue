<script setup lang="ts">
import demos from "../../.data/demos.json"
import { ArrowUpRight } from "@lucide/vue"
useSeoMeta({
  title: "Examples",
  description:
    "Explore runnable TypeScript examples for a bot handler, Mini App profile endpoint and reminder task.",
})
const projects = [
  {
    id: "playground",
    name: "Playground",
    detail: "Combine message routing, a Mini App profile and a queued reminder in one bot.",
  },
  {
    id: "button-poll",
    name: "Button poll",
    detail: "Handle inline buttons and record one ballot per user with atomic KV writes.",
  },
  {
    id: "private-notes",
    name: "Private notes",
    detail:
      "Check ownership and protect edits against conflicting revisions in Mini App endpoints.",
  },
]
const route = useRoute()
const current = computed(() =>
  Math.max(
    0,
    demos.findIndex((d) => d.slug === route.query.demo),
  ),
)
</script>
<template>
  <section class="wrap subpage">
    <div class="eyebrow">PLAYGROUND</div>
    <h1>Examples</h1>
    <p>
      Run a handler, call an endpoint, or invoke a task. Each example uses a local SDK mock in your
      browser. No message leaves this page.
    </p>
    <Demo :initial="current" />
    <div class="guides">
      <NuxtLink v-for="d in demos" :key="d.file" :to="'/docs/' + d.slug"
        ><strong>{{ d.title }} <ArrowUpRight :size="16" /></strong
        ><span>{{ d.description }}</span></NuxtLink
      >
    </div>
    <section aria-labelledby="projects" class="projects">
      <div class="eyebrow">IN THE REPOSITORY</div>
      <h2 id="projects">Run a project locally</h2>
      <div class="guides">
        <a
          v-for="project in projects"
          :key="project.id"
          :href="'https://github.com/clynderl/teleffect/tree/main/examples/' + project.id"
        >
          <strong>{{ project.name }} <ArrowUpRight :size="16" /></strong>
          <span>{{ project.detail }}</span>
        </a>
      </div>
    </section>
  </section>
</template>
