<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, Pause, Play } from 'lucide-vue-next'
import { build } from '@shared/templates'
import { fmtMs, fmtNum, fmtPct, fmtUsd } from '@shared/format'
import { trafficMultiplier } from '@shared/sim/traffic'
import { createEditor, provideEditor } from '@/composables/editor'
import { createSimRunner, provideSim } from '@/composables/sim'
import Canvas from './editor/Canvas.vue'

// A small design that survives normal traffic and breaks during the spike: the API autoscales
// too late, and the single Postgres primary saturates on writes.
const demo = build(
  'Live demo',
  [
    ['users', 'client', 0, 1, 'Users', { rps: 1400, readRatio: 0.75 }],
    ['lb', 'loadBalancer', 1, 1, 'Load balancer', { instances: 2 }],
    ['api', 'service', 2, 1, 'API', { instances: 3, capacityRps: 600, p50Ms: 18, p99Ms: 80, autoscale: true, minInstances: 3, maxInstances: 12, scaleDelaySec: 12 }],
    ['redis', 'cache', 3, 0, 'Redis', { hitRate: 0.85 }],
    ['pg', 'database', 3, 2, 'Postgres', { replicas: 1, writeCapacity: 900 }],
  ],
  [
    ['users', 'lb'],
    ['lb', 'api'],
    ['api', 'redis'],
    ['api', 'pg'],
  ],
  { pattern: 'spike', spikeMultiplier: 3, durationSec: 90 },
)

const editor = createEditor({ initial: demo, storageKey: null, readOnly: true })
provideEditor(editor)
const sim = createSimRunner(editor)
provideSim(sim)
sim.speed.value = 4

const root = ref<HTMLElement | null>(null)
const userPaused = ref(false)
let io: IntersectionObserver | null = null
onMounted(() => {
  io = new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !userPaused.value) sim.play()
    else sim.pause()
  })
  if (root.value) io.observe(root.value)
  setTimeout(() => editor.flow.fitView({ padding: 0.12 }), 60)
})
onBeforeUnmount(() => io?.disconnect())

function toggle() {
  userPaused.value = sim.playing.value
  sim.toggle()
}

const t = computed(() => sim.tick.value)
const phaseLabel = computed(() => {
  const m = trafficMultiplier(demo.traffic, sim.simTime.value)
  return m > 1.5 ? `Spike · ${m.toFixed(1)}× traffic` : 'Normal traffic'
})
</script>

<template>
  <div ref="root" class="relative h-full w-full">
    <Canvas demo :show-empty="false" />
    <div class="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2">
      <div class="panel pointer-events-auto flex items-center gap-2 !rounded-full py-1 pl-1 pr-3">
        <button class="grid size-8 place-items-center rounded-full bg-signal text-white" :aria-label="sim.playing.value ? 'Pause demo' : 'Play demo'" @click="toggle">
          <Pause v-if="sim.playing.value" class="size-3.5" fill="currentColor" />
          <Play v-else class="ml-0.5 size-3.5" fill="currentColor" />
        </button>
        <span class="text-xs font-semibold" :class="phaseLabel.startsWith('Spike') ? 'text-s-warn' : 'text-muted'">{{ phaseLabel }}</span>
      </div>
      <div class="panel hidden items-center gap-4 !rounded-full px-4 py-2 text-xs text-muted sm:flex">
        <span>served <b class="num text-fg">{{ fmtNum(t?.throughput ?? 0) }}/s</b></span>
        <span>p99 <b class="num" :class="(t?.p99 ?? 0) > 1000 ? 'text-s-bad' : 'text-fg'">{{ fmtMs(t?.p99 ?? 0) }}</b></span>
        <span>errors <b class="num" :class="(t?.errorRate ?? 0) > 0.01 ? 'text-s-bad' : 'text-fg'">{{ fmtPct(t?.errorRate ?? 0) }}</b></span>
        <span>cost <b class="num text-fg">{{ fmtUsd(t?.costMonthly ?? 0) }}</b>/mo</span>
      </div>
    </div>
    <div class="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex items-end justify-between gap-3">
      <div v-if="sim.insights.value[0] && sim.insights.value[0].severity !== 'good'" class="panel pointer-events-auto max-w-md px-4 py-2.5 text-xs">
        <span class="font-semibold text-fg">{{ sim.insights.value[0].title }}</span>
        <span class="hidden text-muted md:inline"> · {{ sim.insights.value[0].detail.split('. ')[0] }}.</span>
      </div>
      <span v-else />
      <RouterLink to="/play" class="btn btn-ghost btn-sm pointer-events-auto shrink-0">Fix it yourself<ArrowRight class="size-3.5" /></RouterLink>
    </div>
  </div>
</template>
