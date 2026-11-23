<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Check, Copy, ExternalLink } from 'lucide-vue-next'
import Modal from '@/components/ui/Modal.vue'
import { shareDesign } from '@/lib/api'
import type { Design } from '@shared/sim/types'

const props = defineProps<{ design: Design }>()
const emit = defineEmits<{ close: [] }>()
const url = ref('')
const error = ref('')
const copied = ref(false)

onMounted(async () => {
  try {
    url.value = (await shareDesign(props.design)).url
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not create a link'
  }
})

async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1600)
  } catch {
    /* clipboard blocked: the field is selectable */
  }
}
</script>

<template>
  <Modal title="Share a read-only link" @close="emit('close')">
    <p class="mt-2 text-sm text-muted">Anyone with the link can view and run this design, and remix it into their own playground. They can't change yours.</p>
    <div v-if="error" class="mt-5 rounded-2xl border border-[rgb(251_113_133/0.3)] bg-[rgb(251_113_133/0.08)] px-4 py-3 text-sm text-s-bad">{{ error }}</div>
    <div v-else class="mt-5 flex gap-2">
      <input class="field field-sm num flex-1 text-xs" :value="url || 'Creating link…'" readonly aria-label="Share link" @focus="($event.target as HTMLInputElement).select()" />
      <button class="btn btn-primary btn-sm" :disabled="!url" @click="copy">
        <Check v-if="copied" class="size-3.5" /><Copy v-else class="size-3.5" />{{ copied ? 'Copied' : 'Copy' }}
      </button>
    </div>
    <div class="mt-4 flex items-center justify-between gap-2 text-xs text-faint">
      <span>Links are permanent snapshots (kept for a year). Share again after edits.</span>
      <a v-if="url" :href="url" target="_blank" rel="noopener" class="inline-flex shrink-0 items-center gap-1 text-muted hover:text-fg">Open <ExternalLink class="size-3" /></a>
    </div>
  </Modal>
</template>
