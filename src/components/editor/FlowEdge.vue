<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@vue-flow/core'
import { fmtNum } from '@shared/format'
import { useSim } from '@/composables/sim'
import type { EdgeData } from '@/composables/editor'

const props = defineProps<EdgeProps<EdgeData>>()
const sim = useSim()

const geo = computed(() =>
  getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
  }),
)
const path = computed(() => geo.value[0])
const stats = computed(() => sim.tick.value?.edges[props.id] ?? null)
const rps = computed(() => stats.value?.rps ?? 0)
const flowing = computed(() => rps.value > 0.5)
const isAsync = computed(() => !!stats.value?.async || (props.targetNode?.data as { kind?: string } | undefined)?.kind === 'queue')

const color = computed(() => {
  const e = stats.value?.errorRate ?? 0
  if (e > 0.01) return '#fb7185'
  if (e > 0.001) return '#f59e0b'
  return '#6d8bff'
})
const solidColor = computed(() => {
  const e = stats.value?.errorRate ?? 0
  if (e > 0.01) return '#fb7185'
  if (e > 0.001) return '#f59e0b'
  return '#22d3ee'
})
/** Thicker lines for more traffic (log scale). */
const width = computed(() => (flowing.value ? Math.min(5, 1.5 + Math.log10(Math.max(1, rps.value)) * 0.7) : 1.5))
/** Faster dashes for more traffic, quantised so the animation does not restart every tick. */
const duration = computed(() => {
  const lvl = Math.min(6, Math.max(0, Math.floor(Math.log10(Math.max(1, rps.value)) * 1.5)))
  return `${(1.6 - lvl * 0.2).toFixed(2)}s`
})
const dots = computed(() => (!flowing.value ? 0 : rps.value > 5000 ? 3 : rps.value > 200 ? 2 : 1))
const dotDur = computed(() => {
  const lvl = Math.min(6, Math.max(0, Math.floor(Math.log10(Math.max(1, rps.value)) * 1.5)))
  return 3.2 - lvl * 0.35
})

const tag = computed(() => {
  const parts: string[] = []
  if (props.data?.only === 'read') parts.push('reads')
  if (props.data?.only === 'write') parts.push('writes')
  if (props.data?.fanout && props.data.fanout !== 1) parts.push(`×${props.data.fanout}`)
  return parts.join(' · ')
})
const showLabel = computed(() => flowing.value || tag.value || props.selected)
</script>

<template>
  <BaseEdge
    :id="id"
    :path="path"
    class="edge-base"
    :style="{ stroke: selected ? '#5b8cff' : 'var(--edge)', strokeWidth: selected ? 2 : 1.5, strokeDasharray: isAsync ? '5 5' : undefined }"
    :interaction-width="22"
  />
  <path
    v-if="flowing"
    :d="path"
    fill="none"
    :stroke="color"
    :stroke-width="width"
    stroke-linecap="round"
    stroke-dasharray="6 8"
    class="flow-dash pointer-events-none"
    :style="{ animationDuration: duration, opacity: 0.95 }"
  />
  <template v-if="flowing">
    <circle v-for="i in dots" :key="i" r="3" :fill="solidColor" class="pointer-events-none" style="filter: drop-shadow(0 0 4px currentColor)">
      <animateMotion :dur="`${dotDur}s`" repeatCount="indefinite" :path="path" :begin="`${((i - 1) * dotDur) / dots}s`" />
    </circle>
  </template>
  <!-- arrow head -->
  <path
    :d="`M ${targetX - 9} ${targetY - 5} L ${targetX - 1} ${targetY} L ${targetX - 9} ${targetY + 5}`"
    fill="none"
    :stroke="flowing ? solidColor : selected ? '#5b8cff' : 'var(--edge)'"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="pointer-events-none"
  />
  <EdgeLabelRenderer v-if="showLabel">
    <div
      class="nodrag nopan pointer-events-none absolute rounded-full border border-line bg-surface/90 px-2 py-0.5 font-mono text-[0.625rem] tracking-[0.04em] text-muted shadow-sm backdrop-blur"
      :style="{ transform: `translate(-50%, -50%) translate(${geo[1]}px, ${geo[2]}px)` }"
    >
      <span v-if="flowing" class="text-fg">{{ fmtNum(rps) }}/s</span>
      <span v-if="flowing && tag"> · </span>
      <span v-if="tag">{{ tag }}</span>
      <span v-if="!flowing && !tag">{{ isAsync ? 'async' : 'sync' }}</span>
    </div>
  </EdgeLabelRenderer>
</template>
