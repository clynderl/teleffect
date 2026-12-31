<script setup lang="ts">
import { Copy, Check, AlertCircle } from "@lucide/vue"
const props = defineProps<{ value: string }>()
const state = ref("Copy code")
let timer: ReturnType<typeof setTimeout>
async function copy() {
  try {
    await navigator.clipboard.writeText(props.value)
    state.value = "Copied"
  } catch {
    state.value = "Copy unavailable"
  }
  clearTimeout(timer)
  timer = setTimeout(() => (state.value = "Copy code"), 2000)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>
<template>
  <button class="icon copy" :aria-label="state" :title="state" @click="copy">
    <Copy v-if="state === 'Copy code'" /><Check v-else-if="state === 'Copied'" /><AlertCircle
      v-else
    />
  </button>
</template>
