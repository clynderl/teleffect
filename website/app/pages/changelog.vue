<script setup lang="ts">
useSeoMeta({ title: "Changelog", description: "Changes to the Teleffect framework and CLI." })
</script>
<template>
  <article class="wrap subpage changelog">
    <div class="eyebrow">PROJECT</div>
    <h1>Changelog</h1>
    <div class="prose">
      <h2>v0.1.0</h2>
      <p>Source preview · December 31, 2026</p>
      <p>
        The first installable build brings the runtime, compiler and CLI into one local package. The
        <NuxtLink to="/docs/installation">installation guide</NuxtLink> walks through creating the
        archive from the repository.
      </p>
      <h3>Application development</h3>
      <ul>
        <li>Use typed Bot API calls and schema-validated Mini App contracts.</li>
        <li>
          Run versioned background jobs, access KV and cache, and handle SDK failures in Effect.
        </li>
        <li>Try Vue composables and the experimental workflow and Alchemy integrations.</li>
      </ul>
      <h3>Deployment</h3>
      <p>
        Review the exact revision, assets and schedule changes. The CLI records interrupted
        deployments and can reconcile their results without replaying the write.
      </p>
      <h3>What’s verified</h3>
      <p>
        Local tests exercise the compiler, mock runtime, deployment manager and integrations.
        Read-only checks on Telegram cover the SDK, a health task and a synthetic profile request.
        Live writes and delivery still need staging verification.
      </p>
      <NuxtLink to="/docs/testing">Read the testing guide →</NuxtLink>
    </div>
  </article>
</template>
