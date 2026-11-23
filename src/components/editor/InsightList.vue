<script setup lang="ts">
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-vue-next'
import type { Insight } from '@shared/sim/insights'
import { useEditor } from '@/composables/editor'

defineProps<{ insights: Insight[]; compact?: boolean }>()
const editor = useEditor()

const ICON = { critical: CircleAlert, warning: TriangleAlert, info: Info, good: CircleCheck }
const COLOR = { critical: 'var(--s-bad)', warning: 'var(--s-warn)', info: '#5b8cff', good: 'var(--s-ok)' }

function focus(i: Insight) {
  if (!i.nodeId) return
  const n = editor.nodeById(i.nodeId)
  if (!n) return
  editor.clearSelection()
  n.selected = true
  editor.flow.fitView({ nodes: [i.nodeId], duration: 400, maxZoom: 1.1, padding: 0.6 })
}
</script>

<template>
  <ul class="grid gap-2">
    <li v-for="i in insights" :key="i.id">
      <button
        class="flex w-full items-start gap-3 rounded-2xl border border-line bg-surface-2 px-3.5 py-3 text-left transition hover:border-line-strong"
        :class="{ 'cursor-default': !i.nodeId }"
        @click="focus(i)"
      >
        <component :is="ICON[i.severity]" class="mt-0.5 size-4 shrink-0" :style="{ color: COLOR[i.severity] }" />
        <span class="min-w-0">
          <span class="block text-[0.8125rem] font-semibold leading-snug text-fg">{{ i.title }}</span>
          <span v-if="!compact" class="mt-0.5 block text-[0.75rem] leading-relaxed text-muted">{{ i.detail }}</span>
        </span>
      </button>
    </li>
  </ul>
</template>
