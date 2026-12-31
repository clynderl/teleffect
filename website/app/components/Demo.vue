<script setup lang="ts">
import {
  Bot,
  PanelsTopLeft,
  Clock3,
  RotateCcw,
  ArrowRight,
  SendHorizontal,
  CheckCheck,
} from "@lucide/vue"
import demos from "../../.data/demos.json"
const props = defineProps<{ initial?: number }>()
const current = ref(props.initial ?? 0)
const demo = computed(() => demos[current.value]!)
const draft = ref("")
const turns = ref<{ text: string; reply: string }[]>([])
const running = ref(false)
const status = ref("")
const thread = ref<HTMLElement>()
const icons = [Bot, PanelsTopLeft, Clock3]
let sequence = 0
function reset(index: number) {
  sequence++
  current.value = index
  turns.value = []
  draft.value = ""
  status.value = ""
  running.value = false
}
async function run() {
  if (running.value) return
  const text = draft.value.trim() || demo.value.input
  const id = ++sequence
  running.value = true
  status.value = ""
  try {
    const { execute } = await import("../../.data/play.js")
    const reply = await execute(current.value, text)
    if (id !== sequence) return
    turns.value = [...turns.value.slice(-7), { text, reply }]
    draft.value = ""
    await nextTick()
    if (thread.value) thread.value.scrollTop = thread.value.scrollHeight
  } catch {
    if (id === sequence) status.value = "Preview failed. Reset to try again."
  } finally {
    if (id === sequence) running.value = false
  }
}
watch(
  () => props.initial,
  (i) => reset(i ?? 0),
)
</script>
<template>
  <div class="demo">
    <div class="source">
      <div class="bar">
        <div role="group" aria-label="Example type" class="tabs">
          <button
            v-for="(item, i) of demos"
            :key="item.file"
            :aria-pressed="i === current"
            @click="reset(i)"
          >
            <component :is="icons[i]" :size="17" />{{ item.title }}
          </button>
        </div>
        <CopyCode :value="demo.code" />
      </div>
      <div class="sample" v-html="demo.html"></div>
    </div>
    <div class="preview">
      <div class="bar">
        <span class="live"><i />Live preview</span
        ><button
          class="icon"
          title="Reset preview"
          aria-label="Reset preview"
          @click="reset(current)"
        >
          <RotateCcw />
        </button>
      </div>
      <div class="sim">
        <div ref="thread" class="thread" aria-live="polite">
          <template
            v-for="(item, i) in [{ text: demo.input, reply: demo.output }, ...turns]"
            :key="i"
          >
            <div class="outgoing">{{ item.text }}<CheckCheck :size="15" /></div>
            <div class="incoming">
              <span class="ava"
                ><img
                  :src="useRuntimeConfig().app.baseURL + 'mark.svg'"
                  width="25"
                  height="25"
                  alt=""
              /></span>
              <div>
                <b>{{ current === 1 ? "Profile endpoint" : "Teleffect Bot" }}</b>{{ item.reply }}
              </div>
            </div>
          </template>
          <p v-if="status">{{ status }}</p>
        </div>
        <form v-if="current === 0" @submit.prevent="run">
          <input
            v-model="draft"
            aria-label="Message"
            maxlength="200"
            placeholder="Type a message…"
          /><button aria-label="Send message" :disabled="running">
            <SendHorizontal :size="18" />
          </button>
        </form>
        <button v-else class="button simulate" @click="run" :disabled="running">
          {{ current === 1 ? "Call endpoint" : "Run task" }} <ArrowRight :size="16" />
        </button>
      </div>
    </div>
  </div>
</template>
