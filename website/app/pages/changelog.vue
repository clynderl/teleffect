<script setup lang="ts">
useSeoMeta({ title: "Changelog", description: "Changes to the Teleffect framework and CLI." })
</script>
<template>
  <article class="wrap subpage changelog">
    <div class="eyebrow">PROJECT</div>
    <h1>Changelog</h1>
    <div class="prose">
      <h2>v0.3.0</h2>
      <p>
        <a href="https://github.com/clynderl/teleffect/releases/tag/v0.3.0">GitHub Release</a> ·
        December 31, 2026
      </p>
      <p>
        Install <a href="https://www.npmjs.com/package/teleffect/v/0.3.0">teleffect@0.3.0</a> and,
        for Nuxt,
        <a href="https://www.npmjs.com/package/teleffect-nuxt/v/0.3.0">teleffect-nuxt@0.3.0</a>.
      </p>
      <ul>
        <li>
          Check for fields a codec would discard with
          <NuxtLink to="/docs/storage">getForUpdate</NuxtLink>. A conflicting row that cannot
          round-trip now fails with <code>StorageSchemaMismatch</code>.
        </li>
        <li>
          Share public validation codes across a
          <NuxtLink to="/docs/rpc">Mini App and its endpoint</NuxtLink>. Bound the wait for a bridge
          callback in Vue, React and Nuxt.
        </li>
        <li>
          Move the <NuxtLink to="/docs/testing">sandbox clock</NuxtLink> and KV expiry together.
          Exercise exact 64-bit counters in local tests.
        </li>
      </ul>
      <h2>v0.2.0</h2>
      <p>
        <a href="https://github.com/clynderl/teleffect/releases/tag/v0.2.0">GitHub Release</a> ·
        December 31, 2026
      </p>
      <p>
        Install <a href="https://www.npmjs.com/package/teleffect/v/0.2.0">teleffect@0.2.0</a>
        for the runtime, CLI and client libraries. Nuxt projects can add
        <a href="https://www.npmjs.com/package/teleffect-nuxt/v/0.2.0">teleffect-nuxt@0.2.0</a>.
      </p>
      <h3>Build and deploy</h3>
      <ul>
        <li>
          The <NuxtLink to="/docs/compiler">Rolldown compiler</NuxtLink> emits shared ES modules and
          preserves a single schema.
        </li>
        <li>
          Inspect webhook routing, queue depth and schedules with <code>teleffect status</code>.
        </li>
        <li>
          Configure
          <NuxtLink to="/docs/deployment#static-mini-app-hosting"
            >headers, redirects and immutable assets</NuxtLink
          >
          for Mini Apps.
        </li>
      </ul>
      <h3>Application development</h3>
      <ul>
        <li>
          Use typed queries and mutations in
          <NuxtLink to="/docs/react">React and Next.js</NuxtLink> or enable the
          <NuxtLink to="/docs/nuxt">Nuxt module</NuxtLink> for Vue auto-imports.
        </li>
        <li>
          Page through KV keys and decoded records. Use
          <NuxtLink to="/docs/storage">SDK error metadata</NuxtLink> to handle rate limits.
        </li>
        <li>
          Explore an inline poll and a private notes Mini App in the
          <NuxtLink to="/examples">examples</NuxtLink>.
        </li>
      </ul>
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
