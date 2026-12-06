<script setup lang="ts">
import { computed } from 'vue'
import { Pause, Play, RotateCcw, StepForward } from 'lucide-vue-next'
import { PATTERNS, trafficMultiplier } from '@shared/sim/traffic'
import { fmtNum } from '@shared/format'
import { useEditor } from '@/composables/editor'
import { SPEEDS, useSim } from '@/composables/sim'

const props = withDefaults(defineProps<{ compact?: boolean; lockTraffic?: boolean }>(), { compact: false, lockTraffic: false })
const emit = defineEmits<{ outage: [] }>()
const editor = useEditor()
const sim = useSim()

const rpsText = computed({
  get: () => String(Math.round(editor.totalRps.value)),
  set: (v: string) => {
    const s = v.trim().toLowerCase()
    let n = parseFloat(s)
    if (s.endsWith('k')) n *= 1000
    if (s.endsWith('m')) n *= 1e6
    if (Number.isFinite(n) && n >= 0) editor.totalRps.value = Math.min(5e6, n)
  },
})
const hasClients = computed(() => editor.flow.nodes.value.some((n) => (n.data as { kind: string }).kind === 'client'))
const hasComponents = computed(() => editor.flow.nodes.value.some((n) => (n.data as { kind: string }).kind !== 'client'))
const phase = computed(() => {
  const d = editor.meta.traffic.durationSec
  return ((sim.simTime.value % d) / d) * 100
})
const currentMult = computed(() => trafficMultiplier(editor.meta.traffic, sim.simTime.value))
</script>

<template>
  <div class="panel flex flex-wrap items-center gap-x-2 gap-y-2 !rounded-[22px] p-1.5 pr-3">
    <button
      class="grid size-10 place-items-center rounded-full text-white shadow-[0_10px_30px_-10px_rgb(91_140_255/0.8)] transition active:scale-95"
      :class="sim.playing.value ? 'bg-raised !text-fg shadow-none' : 'bg-signal'"
      :title="sim.playing.value ? 'Pause (Space)' : 'Play (Space)'"
      :aria-label="sim.playing.value ? 'Pause simulation' : 'Play simulation'"
      :disabled="!hasClients"
      @click="sim.toggle()"
    >
      <Pause v-if="sim.playing.value" class="size-4" fill="currentColor" />
      <Play v-else class="ml-0.5 size-4" fill="currentColor" />
    </button>
    <button class="icon-btn" title="Step one second (.)" aria-label="Step" :disabled="!hasClients" @click="sim.step()"><StepForward class="size-4" /></button>
    <button class="icon-btn" title="Reset run (R)" aria-label="Reset" :disabled="!sim.running.value" @click="sim.reset()"><RotateCcw class="size-4" /></button>
    <button type="button" class="btn btn-ghost btn-sm" :disabled="!hasClients || !hasComponents" @click="emit('outage')">Compare outage</button>

    <div class="mx-1 hidden h-6 w-px bg-line sm:block" />

    <div class="seg !p-0.5" role="group" aria-label="Traffic pattern">
      <button
        v-for="p in PATTERNS"
        :key="p.value"
        :class="{ on: editor.meta.traffic.pattern === p.value }"
        class="!px-2.5 !py-1.5 !text-xs"
        :title="p.value === 'spike' ? `${p.hint} Multiplier: ×${editor.meta.traffic.spikeMultiplier} (edit it in the Design panel).` : p.hint"
        :disabled="props.lockTraffic"
        @click="editor.meta.traffic.pattern = p.value"
      >
        {{ p.label }}
      </button>
    </div>

    <label class="flex items-center gap-1.5" title="Baseline requests per second over all clients (accepts 2k, 1.5m)">
      <input v-model.lazy="rpsText" class="field field-sm num !w-[5.5rem] !px-2.5 !py-1.5 text-right text-xs" :disabled="!hasClients || props.lockTraffic" aria-label="Requests per second" @keydown.enter="($event.target as HTMLInputElement).blur()" />
      <span class="hidden font-mono text-[0.625rem] uppercase tracking-[0.12em] text-faint xl:inline">rps</span>
    </label>

    <div class="mx-1 hidden h-6 w-px bg-line sm:block" />

    <div class="seg !p-0.5" role="group" aria-label="Playback speed">
      <button v-for="s in SPEEDS" :key="s" :class="{ on: sim.speed.value === s }" :aria-pressed="sim.speed.value === s" class="num !px-2 !py-1.5 !text-xs" :title="`${s} simulated second${s > 1 ? 's' : ''} per second`" @click="sim.speed.value = s">{{ s }}×</button>
    </div>

    <div class="flex min-w-[6.5rem] flex-col gap-1 pl-1" :title="`Traffic now: ${currentMult.toFixed(2)}× baseline`">
      <div class="flex items-baseline justify-between gap-2">
        <span class="num text-xs text-fg">t={{ fmtNum(sim.simTime.value) }}s</span>
        <span class="num text-[0.625rem] text-faint">{{ currentMult.toFixed(1) }}×</span>
      </div>
      <div class="h-1 overflow-hidden rounded-full bg-raised">
        <div class="h-full rounded-full bg-signal transition-[width] duration-200" :style="{ width: `${phase}%` }" />
      </div>
    </div>
  </div>
</template>
