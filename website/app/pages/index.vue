<script setup lang="ts">
import {
  ArrowRight,
  ChevronRight,
  CodeXml,
  Layers3,
  ShieldCheck,
  Blocks,
  ArrowUpRight,
} from "@lucide/vue"
useSeoMeta({
  title: "Type-safe Telegram bots with Effect",
  description:
    "Build Telegram bots, Mini App endpoints and background tasks with TypeScript and Effect. Deploy to Telegram Serverless.",
})
const features = [
  {
    icon: Layers3,
    title: "One runtime",
    text: "Share Effect services across handlers, endpoints and jobs. Give each invocation its own scope.",
    path: "/docs/runtime",
  },
  {
    icon: Blocks,
    title: "Shared contracts",
    text: "Define a schema once. Validate inputs and responses in both the Mini App and its endpoint.",
    path: "/docs/rpc",
  },
  {
    icon: ShieldCheck,
    title: "Review before deploy",
    text: "See what will change, check the remote revision and approve removals explicitly.",
    path: "/docs/deployment",
  },
]
</script>
<template>
  <div class="home">
    <section class="wrap hero">
      <div class="intro">
        <NuxtLink to="/changelog" class="release"
          ><span class="beacon"></span>v0.2.0 <i /> What’s new <ChevronRight :size="14"
        /></NuxtLink>
        <h1>Telegram bots,<br />built with <em>Effect.</em></h1>
        <p>
          A type-safe TypeScript framework for Telegram Serverless. Build bots, Mini Apps, and
          background tasks with Effect.
        </p>
        <div class="buttons">
          <NuxtLink class="button primary" to="/docs/installation"
            >Get started <ArrowRight /></NuxtLink
          ><NuxtLink class="button" to="/examples"><CodeXml />View examples</NuxtLink>
        </div>
      </div>
      <Flight />
    </section>
    <section class="wrap" aria-label="Interactive examples"><Demo /></section>
    <section class="wrap features">
      <NuxtLink v-for="f in features" :key="f.path" :to="f.path"
        ><component :is="f.icon" />
        <h2>{{ f.title }} <ArrowUpRight :size="17" /></h2>
        <p>{{ f.text }}</p></NuxtLink
      >
    </section>
  </div>
</template>
