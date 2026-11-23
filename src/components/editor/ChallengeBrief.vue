<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleCheck, CircleDashed, CircleX, Lightbulb, RotateCcw, Star, Target } from 'lucide-vue-next'
import { goalLabel, type ChallengeDef, type CheckResult } from '@shared/challenges'
import type { ChallengeProgress } from '@/lib/storage'

const props = defineProps<{ challenge: ChallengeDef; result: CheckResult | null; progress: ChallengeProgress | null; checking?: boolean }>()
const emit = defineEmits<{ check: []; reset: []; showResult: [] }>()
const shown = ref(0)

const goals = computed(() =>
  props.challenge.goals.map((g, i) => ({ label: goalLabel(g), result: props.result?.goals[i] ?? null })),
)
const DIFF: Record<ChallengeDef['difficulty'], string> = { 'Warm-up': 'var(--s-ok)', Medium: 'var(--s-warn)', Hard: 'var(--s-bad)' }
</script>

<template>
  <div class="scroll-thin h-full overflow-y-auto p-4">
    <div class="flex items-center gap-2">
      <span class="eyebrow">Challenge {{ challenge.number }}</span>
      <span class="chip !py-0.5 !text-[0.5625rem]" :style="{ color: DIFF[challenge.difficulty] }">{{ challenge.difficulty }}</span>
    </div>
    <h2 class="mt-1.5 font-display text-xl font-semibold leading-tight">{{ challenge.title }}</h2>
    <div v-if="progress" class="mt-2 flex items-center gap-2 text-xs text-muted">
      <span class="flex">
        <Star v-for="i in 3" :key="i" class="size-3.5" :class="i <= progress.stars ? 'fill-[#fbbf24] text-[#fbbf24]' : 'text-faint'" />
      </span>
      Best {{ progress.best }}/100 · {{ progress.attempts }} {{ progress.attempts === 1 ? 'check' : 'checks' }}
    </div>
    <div class="mt-3 grid gap-2 text-[0.8125rem] leading-relaxed text-muted">
      <p v-for="(p, i) in challenge.brief" :key="i">{{ p }}</p>
    </div>

    <div class="mt-5">
      <div class="eyebrow mb-2 !text-[0.625rem]">Goals</div>
      <ul class="grid gap-1.5">
        <li v-for="g in goals" :key="g.label" class="flex items-start gap-2 text-[0.8125rem]">
          <CircleCheck v-if="g.result?.passed" class="mt-0.5 size-4 shrink-0 text-s-ok" />
          <CircleX v-else-if="g.result" class="mt-0.5 size-4 shrink-0 text-s-bad" />
          <CircleDashed v-else class="mt-0.5 size-4 shrink-0 text-faint" />
          <span>
            <span class="text-fg">{{ g.label }}</span>
            <span v-if="g.result" class="num ml-1 text-xs text-faint">({{ g.result.actual }})</span>
          </span>
        </li>
      </ul>
      <p class="mt-2 text-[0.6875rem] text-faint">Traffic: {{ challenge.requirements[0] }}. The checker runs {{ challenge.durationSec }} simulated seconds with this traffic, whatever your canvas says.</p>
    </div>

    <div class="mt-5 flex gap-2">
      <button class="btn btn-primary btn-sm flex-1" :disabled="checking" @click="emit('check')"><Target class="size-3.5" />{{ checking ? 'Checking…' : 'Check my design' }}</button>
      <button v-if="result" class="btn btn-ghost btn-sm" @click="emit('showResult')">Last result</button>
    </div>

    <div class="mt-6">
      <div class="eyebrow mb-2 flex items-center gap-1.5 !text-[0.625rem]"><Lightbulb class="size-3.5" />Hints</div>
      <ol class="grid gap-2">
        <li v-for="(h, i) in challenge.hints.slice(0, shown)" :key="i" class="rise rounded-2xl border border-line bg-surface-2 px-3 py-2.5 text-[0.8125rem] leading-relaxed text-muted">
          <span class="num mr-1 text-faint">{{ i + 1 }}.</span>{{ h }}
        </li>
      </ol>
      <button v-if="shown < challenge.hints.length" class="btn btn-ghost btn-sm mt-2 w-full" @click="shown++">{{ shown === 0 ? 'Show a hint' : 'Another hint' }} ({{ shown }}/{{ challenge.hints.length }})</button>
    </div>

    <button class="mt-6 inline-flex items-center gap-1.5 text-xs text-faint hover:text-fg" @click="emit('reset')"><RotateCcw class="size-3" />Reset to the starting design</button>
  </div>
</template>
