<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

export interface Series {
  label: string
  color: string
  values: number[]
  /** Fill the area under this series. */
  area?: boolean
  dashed?: boolean
}

const props = withDefaults(defineProps<{ series: Series[]; times: number[]; format: (v: number) => string; height?: number; minMax?: number; capacity?: number }>(), {
  height: 120,
  minMax: 0,
  capacity: 240,
})

const el = ref<HTMLElement | null>(null)
const width = ref(300)
let ro: ResizeObserver | null = null
onMounted(() => {
  if (!el.value) return
  ro = new ResizeObserver(([e]) => (width.value = Math.max(80, e.contentRect.width)))
  ro.observe(el.value)
})
onBeforeUnmount(() => ro?.disconnect())

const PAD_T = 8
const PAD_B = 4
const n = computed(() => Math.max(...props.series.map((s) => s.values.length), 0))

function niceMax(v: number) {
  if (v <= 0) return 1
  const exp = Math.pow(10, Math.floor(Math.log10(v)))
  const f = v / exp
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10
  return nice * exp
}
const yMax = computed(() => {
  let m = props.minMax
  for (const s of props.series) for (const v of s.values) if (Number.isFinite(v) && v > m) m = v
  return niceMax(m * 1.08)
})
/** Points spread over a fixed capacity so the chart scrolls from the right once full. */
const step = computed(() => width.value / Math.max(1, props.capacity - 1))
const offset = computed(() => Math.max(0, props.capacity - n.value))
function x(i: number) {
  return (i + offset.value) * step.value
}
function y(v: number) {
  const h = props.height - PAD_T - PAD_B
  const c = Math.min(yMax.value, Math.max(0, Number.isFinite(v) ? v : yMax.value))
  return PAD_T + h - (c / yMax.value) * h
}
const paths = computed(() =>
  props.series.map((s) => {
    if (!s.values.length) return { line: '', area: '' }
    let d = ''
    s.values.forEach((v, i) => (d += `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`))
    const area = s.area ? `${d}L${x(s.values.length - 1).toFixed(1)},${props.height - PAD_B}L${x(0).toFixed(1)},${props.height - PAD_B}Z` : ''
    return { line: d, area }
  }),
)
const grid = computed(() => [0.25, 0.5, 0.75, 1].map((f) => ({ y: y(yMax.value * f), label: props.format(yMax.value * f) })))

const hover = ref<number | null>(null)
function onMove(e: PointerEvent) {
  if (!el.value || !n.value) return
  const r = el.value.getBoundingClientRect()
  const i = Math.round((e.clientX - r.left) / step.value - offset.value)
  hover.value = i >= 0 && i < n.value ? i : null
}
const uid = Math.random().toString(36).slice(2, 8)
</script>

<template>
  <div ref="el" class="relative w-full select-none" :style="{ height: `${height}px` }" @pointermove="onMove" @pointerleave="hover = null">
    <svg :width="width" :height="height" class="absolute inset-0 overflow-visible">
      <defs>
        <linearGradient v-for="(s, i) in series" :id="`g-${uid}-${i}`" :key="i" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" :stop-color="s.color" stop-opacity="0.28" />
          <stop offset="1" :stop-color="s.color" stop-opacity="0" />
        </linearGradient>
      </defs>
      <line v-for="g in grid" :key="g.y" x1="0" :x2="width" :y1="g.y" :y2="g.y" stroke="var(--chart-grid)" />
      <line x1="0" :x2="width" :y1="height - PAD_B" :y2="height - PAD_B" stroke="var(--c-line-strong)" />
      <template v-for="(s, i) in series" :key="s.label">
        <path v-if="paths[i].area" :d="paths[i].area" :fill="`url(#g-${uid}-${i})`" />
        <path :d="paths[i].line" fill="none" :stroke="s.color" stroke-width="1.75" stroke-linejoin="round" :stroke-dasharray="s.dashed ? '4 4' : undefined" />
      </template>
      <template v-if="hover !== null">
        <line :x1="x(hover)" :x2="x(hover)" :y1="PAD_T" :y2="height - PAD_B" stroke="var(--c-line-strong)" />
        <circle v-for="s in series" :key="s.label" :cx="x(hover)" :cy="y(s.values[hover] ?? 0)" r="3" :fill="s.color" />
      </template>
    </svg>
    <div v-for="g in grid.slice(1)" :key="g.label" class="num pointer-events-none absolute right-0 -translate-y-1/2 text-[0.5625rem] text-faint" :style="{ top: `${g.y}px` }">{{ g.label }}</div>
    <div
      v-if="hover !== null"
      class="pointer-events-none absolute top-0 z-10 rounded-xl border border-line-strong bg-surface px-2.5 py-1.5 text-[0.6875rem] shadow-lg"
      :style="{ left: `${Math.min(width - 130, Math.max(0, x(hover) + 10))}px` }"
    >
      <div class="num mb-0.5 text-faint">t={{ times[hover] }}s</div>
      <div v-for="s in series" :key="s.label" class="flex items-center gap-1.5 whitespace-nowrap">
        <span class="size-2 rounded-full" :style="{ background: s.color }" />
        <span class="text-muted">{{ s.label }}</span>
        <span class="num ml-auto pl-2 text-fg">{{ format(s.values[hover] ?? 0) }}</span>
      </div>
    </div>
  </div>
</template>
