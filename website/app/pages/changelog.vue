<script setup lang="ts">
useSeoMeta({ title: "Changelog", description: "Changes to the Teleffect framework and CLI." })
</script>
<template>
  <article class="wrap subpage changelog">
    <div class="eyebrow">PROJECT</div>
    <h1>Changelog</h1>
    <div class="prose">
      <h2>In development</h2>
      <p>
        The <NuxtLink to="/docs/installation#build-from-source">source build</NuxtLink> includes a
        <NuxtLink to="/docs/compiler">Rolldown compiler</NuxtLink>, read-only delivery diagnostics,
        typed KV pagination and new Mini App hosting rules. Try
        <NuxtLink to="/docs/react">React and Next.js</NuxtLink> or the separate
        <NuxtLink to="/docs/nuxt">Nuxt module</NuxtLink>.
      </p>
      <h2>v0.1.0</h2>
      <p>
        <a href="https://github.com/clynderl/teleffect/releases/tag/v0.1.0">GitHub Release</a> ·
        December 31, 2026
      </p>
      <p>
        The first installable build brings the runtime, compiler and CLI into one
        <a href="https://www.npmjs.com/package/teleffect/v/0.1.0">npm package</a>. Follow the
        <NuxtLink to="/docs/installation">installation guide</NuxtLink> to start a project.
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
        On an isolated bot, a deployed worker received a delayed task and updated a KV record
        atomically. The test removed the record and restored the empty module set. Verify real Mini
        App authentication, migrations and recurring schedules on your own staging bot.
      </p>
      <NuxtLink to="/docs/testing">Read the testing guide →</NuxtLink>
    </div>
  </article>
</template>
