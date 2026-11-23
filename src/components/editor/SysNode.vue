<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position, type NodeProps } from '@vue-flow/core'
import { ArrowUp } from 'lucide-vue-next'
import { CATALOG, sizeSummary } from '@shared/sim/catalog'
import { fmtMs, fmtNum, fmtPct, fmtSec } from '@shared/format'
import { KIND_ICON, KIND_TINT } from '@/lib/icons'
import { useSim } from '@/composables/sim'
import type { NodeData } from '@/composables/editor'

const props = defineProps<NodeProps<NodeData>>()
const sim = useSim()

const def = computed(() => CATALOG[props.data.kind])
const stats = computed(() => sim.tick.value?.nodes[props.id] ?? null)
const active = computed(() => !!stats.value && stats.value.status !== 'idle')
const status = computed(() => stats.value?.status ?? 'idle')
const tint = computed(() => KIND_TINT[props.data.kind])

const R = 21
const C = 2 * Math.PI * R
const ringOffset = computed(() => C * (1 - (stats.value?.utilisation ?? 0)))
const ringColor = computed(() => {
  switch (status.value) {
    case 'ok':
      return 'var(--s-ok)'
    case 'warn':
      return 'var(--s-warn)'
    case 'hot':
      return 'var(--s-hot)'
    case 'overload':
      return 'var(--s-bad)'
    default:
      return 'transparent'
  }
})
const hasRing = computed(() => !['client', 'dns', 'cdn'].includes(props.data.kind))

/** The third live metric depends on the component. */
const third = computed(() => {
  const s = stats.value
  if (!s) return null
  switch (props.data.kind) {
    case 'cache':
    case 'cdn':
      return { k: 'hit', v: fmtPct(s.hitRate ?? 0, 0) }
    case 'queue':
      return { k: 'lag', v: fmtSec(s.lagSec ?? 0) }
    case 'service':
    case 'worker':
    case 'loadBalancer':
    case 'apiGateway':
      return { k: 'inst', v: `${s.instances}`, up: s.pendingInstances }
    case 'database':
      return { k: 'w/r', v: `${Math.round((s.writeLoad ?? 0) * 100)}/${Math.round((s.readLoad ?? 0) * 100)}` }
    case 'externalApi':
      return { k: 'err', v: fmtPct(s.errorRate, 1) }
    case 'client':
      return { k: 'ok', v: fmtPct(1 - (sim.tick.value?.errorRate ?? 0) - (sim.tick.value?.throttledRate ?? 0), 1) }
    default:
      return { k: 'wait', v: fmtMs(s.queueMs) }
  }
})
const loadText = computed(() => {
  const s = stats.value
  if (!s) return '—'
  if (props.data.kind === 'client' || props.data.kind === 'dns' || props.data.kind === 'cdn') return '—'
  return s.load > 9.99 ? '>999%' : `${Math.round(s.load * 100)}%`
})
const overloaded = computed(() => status.value === 'overload')
</script>

<template>
  <div
    class="sys-node group relative w-[214px] rounded-[20px] border bg-node px-3 py-2.5 transition-[box-shadow,border-color] duration-200"
    :class="[selected ? 'is-selected' : '', `st-${status}`]"
    :style="{ '--tint': tint }"
  >
    <Handle type="target" :position="Position.Left" class="sys-handle" />
    <div class="flex items-center gap-3">
      <div class="relative size-12 shrink-0">
        <svg viewBox="0 0 48 48" class="absolute inset-0 size-12 -rotate-90">
          <circle cx="24" cy="24" :r="R" fill="none" stroke="var(--c-line)" stroke-width="3" />
          <circle
            v-if="hasRing"
            cx="24"
            cy="24"
            :r="R"
            fill="none"
            :stroke="ringColor"
            stroke-width="3"
            stroke-linecap="round"
            :stroke-dasharray="C"
            :stroke-dashoffset="ringOffset"
            class="ring-progress"
          />
        </svg>
        <div class="tile absolute inset-[6px] grid place-items-center rounded-full">
          <component :is="KIND_ICON[data.kind]" class="size-[18px]" :stroke-width="2" />
        </div>
      </div>
      <div class="min-w-0 flex-1">
        <div class="truncate text-[0.875rem] font-semibold leading-tight text-fg">{{ data.label }}</div>
        <div class="mt-1 truncate font-mono text-[0.625rem] uppercase tracking-[0.1em] text-faint">{{ def.short }} · {{ sizeSummary(data.kind, data.props) }}</div>
      </div>
    </div>

    <div v-if="active" class="mt-2.5 grid grid-cols-3 gap-1 border-t border-line pt-2 text-center">
      <div>
        <div class="num text-[0.75rem] font-semibold text-fg">{{ fmtNum(stats!.arrivalRps) }}</div>
        <div class="font-mono text-[0.5625rem] uppercase tracking-[0.12em] text-faint">rps</div>
      </div>
      <div>
        <div class="num text-[0.75rem] font-semibold" :style="{ color: ringColor === 'transparent' ? 'var(--c-text)' : ringColor }">{{ loadText }}</div>
        <div class="font-mono text-[0.5625rem] uppercase tracking-[0.12em] text-faint">load</div>
      </div>
      <div v-if="third">
        <div class="num flex items-center justify-center gap-0.5 text-[0.75rem] font-semibold text-fg">
          {{ third.v }}
          <span v-if="third.up" class="inline-flex items-center text-cyan" :title="`${third.up} booting`"><ArrowUp class="size-3" />{{ third.up }}</span>
        </div>
        <div class="font-mono text-[0.5625rem] uppercase tracking-[0.12em] text-faint">{{ third.k }}</div>
      </div>
    </div>

    <div
      v-if="overloaded"
      class="badge-pulse absolute -top-2.5 right-3 rounded-full bg-[#fb7185] px-2 py-0.5 font-mono text-[0.5625rem] font-bold uppercase tracking-[0.14em] text-white"
    >
      Overload
    </div>
    <Handle type="source" :position="Position.Right" class="sys-handle" />
  </div>
</template>

<style scoped>
.sys-node {
  border-color: var(--c-line-strong);
  box-shadow:
    0 1px 0 rgb(255 255 255 / 0.04) inset,
    0 14px 34px -18px rgb(0 0 0 / 0.55);
}
.sys-node:hover {
  border-color: color-mix(in oklab, var(--tint) 45%, var(--c-line-strong));
}
.sys-node.is-selected {
  border-color: #5b8cff;
  box-shadow:
    0 0 0 3px rgb(91 140 255 / 0.25),
    0 18px 40px -18px rgb(91 140 255 / 0.5);
}
.sys-node.st-overload {
  border-color: rgb(251 113 133 / 0.65);
  box-shadow:
    0 0 0 3px rgb(251 113 133 / 0.14),
    0 18px 44px -16px rgb(251 113 133 / 0.45);
}
.sys-node.st-hot {
  border-color: rgb(251 146 60 / 0.5);
}
.tile {
  color: var(--tint);
  background: color-mix(in oklab, var(--tint) 14%, var(--node-bg-2));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--tint) 26%, transparent);
}
.ring-progress {
  transition:
    stroke-dashoffset 0.45s cubic-bezier(0.2, 0.7, 0.2, 1),
    stroke 0.3s ease;
}
:deep(.sys-handle) {
  width: 12px;
  height: 12px;
  border-radius: 9999px;
  background: var(--node-bg);
  border: 2px solid var(--c-faint);
  transition:
    transform 0.15s ease,
    border-color 0.15s ease,
    background 0.15s ease;
}
:deep(.sys-handle.vue-flow__handle-left) {
  left: -7px;
}
:deep(.sys-handle.vue-flow__handle-right) {
  right: -7px;
}
.sys-node:hover :deep(.sys-handle),
:deep(.sys-handle.connecting) {
  border-color: #5b8cff;
}
:deep(.sys-handle:hover) {
  transform: translateY(-50%) scale(1.35);
  background: #5b8cff;
  border-color: #5b8cff;
}
</style>
