<script setup lang="ts">
import demos from "../../.data/demos.json"
import { ArrowUpRight } from "@lucide/vue"
useSeoMeta({
  title: "Examples",
  description:
    "Explore runnable TypeScript examples for a bot handler, Mini App profile endpoint and reminder task.",
})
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
  </section>
</template>
