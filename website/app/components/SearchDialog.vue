<script setup lang="ts">
import { Search, CornerDownLeft, X } from "@lucide/vue"
import entries from "../../.data/search.json"
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
const term = ref("")
const selected = ref(0)
const results = computed(() => {
  const words = term.value.toLowerCase().trim().split(/\s+/)
  if (!term.value.trim()) return entries.filter((e) => !e.id).slice(0, 7)
  return entries
    .map((item) => {
      const title = (item.page + " " + item.title).toLowerCase()
      const body = item.text.toLowerCase()
      const scores = words.map((w) => (title.includes(w) ? 4 : body.includes(w) ? 1 : 0))
      return { item, score: scores.includes(0) ? 0 : scores.reduce<number>((a, b) => a + b, 0) }
    })
    .filter((s) => s.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((s) => s.item)
})
watch(term, () => (selected.value = 0))
function move(step: number) {
  const n = results.value.length
  if (!n) return
  selected.value = (selected.value + step + n) % n
  dialog.value?.querySelectorAll("a")[selected.value]?.scrollIntoView({ block: "nearest" })
}
function go() {
  const hit = results.value[selected.value]
  if (hit) {
    navigateTo(hit.path)
    emit("close")
  }
}
onMounted(() => {
  dialog.value?.showModal()
  input.value?.focus()
})
onBeforeUnmount(() => dialog.value?.close())
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="Search documentation"
    @cancel.prevent="emit('close')"
    @click.self="emit('close')"
    @keydown.down.prevent="move(1)"
    @keydown.up.prevent="move(-1)"
  >
    <div class="query">
      <Search /><input
        ref="input"
        v-model="term"
        aria-label="Search terms"
        placeholder="Search documentation…"
        @keydown.enter.prevent="go"
      /><button class="icon" aria-label="Close search" @click="emit('close')"><X /></button>
    </div>
    <div class="results">
      <p v-if="!results.length">No matches. Try “tasks” or “deploy”.</p>
      <NuxtLink
        v-for="(r, i) of results"
        :key="r.path"
        :to="r.path"
        :class="{ selected: i === selected }"
        @mouseenter="selected = i"
        @click="emit('close')"
        ><span>{{ r.title }}<small v-if="r.id"> · {{ r.page }}</small></span
        ><CornerDownLeft v-if="i === selected" :size="16"
      /></NuxtLink>
    </div>
  </dialog>
</template>
