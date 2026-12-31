<script setup lang="ts">
defineProps<{ error: { statusCode: number } }>()
</script>
<template>
  <main class="wrap subpage">
    <Brand />
    <h1>{{ error.statusCode }}</h1>
    <p>This page is unavailable.</p>
    <NuxtLink class="button" to="/">Back home</NuxtLink>
  </main>
</template>
