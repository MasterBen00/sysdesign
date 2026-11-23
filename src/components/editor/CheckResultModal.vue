<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, CircleCheck, CircleX, Star } from 'lucide-vue-next'
import type { ChallengeDef, CheckResult } from '@shared/challenges'
import { fmtMs, fmtPct, fmtRps, fmtUsd } from '@shared/format'
import Modal from '@/components/ui/Modal.vue'
import InsightList from './InsightList.vue'

const props = defineProps<{ challenge: ChallengeDef; result: CheckResult; next: ChallengeDef | null }>()
const emit = defineEmits<{ close: [] }>()

const R = 44
const C = 2 * Math.PI * R
const offset = computed(() => C * (1 - props.result.score / 100))
const color = computed(() => (props.result.passed ? '#a3e635' : props.result.score >= 50 ? '#f59e0b' : '#fb7185'))
const extra = computed(() => props.result.insights.filter((i) => i.severity === 'critical' || i.severity === 'warning').slice(0, 3))
const s = computed(() => props.result.summary)
</script>

<template>
  <Modal :title="result.passed ? 'Challenge passed' : 'Not there yet'" wide @close="emit('close')">
    <div class="mt-4 flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div class="relative size-28 shrink-0">
        <svg viewBox="0 0 100 100" class="size-28 -rotate-90">
          <circle cx="50" cy="50" :r="R" fill="none" stroke="var(--c-line)" stroke-width="7" />
          <circle cx="50" cy="50" :r="R" fill="none" :stroke="color" stroke-width="7" stroke-linecap="round" :stroke-dasharray="C" :stroke-dashoffset="offset" style="transition: stroke-dashoffset 0.9s cubic-bezier(0.2, 0.7, 0.2, 1)" />
        </svg>
        <div class="absolute inset-0 grid place-items-center text-center">
          <div>
            <div class="num font-display text-3xl font-semibold">{{ result.score }}</div>
            <div class="font-mono text-[0.5625rem] uppercase tracking-[0.14em] text-faint">score</div>
          </div>
        </div>
      </div>
      <div class="text-center sm:text-left">
        <div class="flex justify-center gap-1 sm:justify-start">
          <Star v-for="i in 3" :key="i" class="size-5" :class="i <= result.stars ? 'fill-[#fbbf24] text-[#fbbf24]' : 'text-faint'" />
        </div>
        <p class="mt-2 text-sm text-muted">
          {{ result.passed ? (result.stars === 3 ? 'Every goal met with budget to spare. Textbook.' : 'Every goal met. Trim cost for more stars.') : `${result.goals.filter((g) => g.passed).length} of ${result.goals.length} goals met. Fix the red ones below.` }}
        </p>
        <p class="num mt-2 text-xs text-faint">{{ challenge.durationSec }} s simulated · p50 {{ fmtMs(s.p50) }} · p99 {{ fmtMs(s.p99) }} · errors {{ fmtPct(s.errorRate) }} · {{ fmtRps(s.avgThroughput) }} served · {{ fmtUsd(s.avgCost) }}/mo</p>
      </div>
    </div>

    <ul class="mt-6 grid gap-2">
      <li v-for="g in result.goals" :key="g.label" class="rounded-2xl border px-4 py-3" :class="g.passed ? 'border-line bg-surface-2' : 'border-[rgb(251_113_133/0.3)] bg-[rgb(251_113_133/0.06)]'">
        <div class="flex items-center gap-2">
          <CircleCheck v-if="g.passed" class="size-4 shrink-0 text-s-ok" />
          <CircleX v-else class="size-4 shrink-0 text-s-bad" />
          <span class="text-sm font-semibold">{{ g.label }}</span>
          <span class="num ml-auto text-xs" :class="g.passed ? 'text-muted' : 'text-s-bad'">{{ g.actual }}</span>
        </div>
        <p class="mt-1 pl-6 text-[0.8125rem] leading-relaxed text-muted">{{ g.feedback }}</p>
      </li>
    </ul>

    <div v-if="extra.length && !result.passed" class="mt-5">
      <div class="eyebrow mb-2 !text-[0.625rem]">What the simulator saw</div>
      <InsightList :insights="extra" />
    </div>

    <div class="mt-6 flex flex-wrap justify-end gap-2">
      <button class="btn btn-ghost btn-sm" @click="emit('close')">{{ result.passed ? 'Keep tinkering' : 'Back to the design' }}</button>
      <RouterLink v-if="result.passed && next" :to="`/challenges/${next.id}`" class="btn btn-primary btn-sm" @click="emit('close')">Next: {{ next.title }}<ArrowRight class="size-3.5" /></RouterLink>
      <RouterLink v-else-if="result.passed" to="/challenges" class="btn btn-primary btn-sm" @click="emit('close')">All challenges<ArrowRight class="size-3.5" /></RouterLink>
    </div>
  </Modal>
</template>
