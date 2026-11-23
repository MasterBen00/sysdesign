<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, CircleCheck, Star } from 'lucide-vue-next'
import { CHALLENGES, goalLabel, type ChallengeDef } from '@shared/challenges'
import SiteHeader from '@/components/ui/SiteHeader.vue'
import SiteFooter from '@/components/ui/SiteFooter.vue'
import { loadProgress } from '@/lib/storage'

const progress = loadProgress()
const passed = computed(() => CHALLENGES.filter((c) => progress[c.id]?.passed).length)
const stars = computed(() => CHALLENGES.reduce((a, c) => a + (progress[c.id]?.stars ?? 0), 0))
const DIFF: Record<ChallengeDef['difficulty'], string> = { 'Warm-up': 'var(--s-ok)', Medium: 'var(--s-warn)', Hard: 'var(--s-bad)' }
</script>

<template>
  <div class="min-h-dvh">
    <SiteHeader />
    <section class="relative z-[1] mx-auto max-w-6xl px-5 pb-8 pt-6 sm:pt-10">
      <div class="eyebrow">Challenges</div>
      <h1 class="mt-3 max-w-3xl font-display text-4xl font-semibold tracking-tight sm:text-5xl">Design it, then let the simulator grade it</h1>
      <p class="mt-4 max-w-2xl text-muted">Each challenge has a brief, a starting design that doesn't cope, goals the simulator checks, and hints when you're stuck. Progress is saved in this browser.</p>
      <div class="mt-6 flex flex-wrap gap-3">
        <span class="chip"><CircleCheck class="size-3.5 text-s-ok" />{{ passed }}/{{ CHALLENGES.length }} passed</span>
        <span class="chip"><Star class="size-3.5 fill-[#fbbf24] text-[#fbbf24]" />{{ stars }}/{{ CHALLENGES.length * 3 }} stars</span>
      </div>
    </section>

    <section class="relative z-[1] mx-auto grid max-w-6xl gap-4 px-5 pb-24 md:grid-cols-2">
      <RouterLink
        v-for="c in CHALLENGES"
        :key="c.id"
        :to="`/challenges/${c.id}`"
        class="card group flex flex-col p-6 transition hover:-translate-y-0.5"
      >
        <div class="flex items-center gap-2">
          <span class="num text-sm font-semibold text-gradient">0{{ c.number }}</span>
          <span class="chip !py-0.5 !text-[0.5625rem]" :style="{ color: DIFF[c.difficulty] }">{{ c.difficulty }}</span>
          <span class="ml-auto flex">
            <Star v-for="i in 3" :key="i" class="size-4" :class="i <= (progress[c.id]?.stars ?? 0) ? 'fill-[#fbbf24] text-[#fbbf24]' : 'text-faint/60'" />
          </span>
        </div>
        <h2 class="mt-3 font-display text-2xl font-semibold">{{ c.title }}</h2>
        <p class="mt-1 text-sm text-muted">{{ c.tagline }}</p>
        <p class="mt-3 text-sm leading-relaxed text-muted">{{ c.brief[0] }}</p>
        <div class="mt-4 flex flex-wrap gap-1.5">
          <span v-for="g in c.goals" :key="goalLabel(g)" class="chip !normal-case !tracking-normal !text-[0.6875rem]">{{ goalLabel(g) }}</span>
        </div>
        <div class="mt-auto flex items-center justify-between pt-5 text-sm">
          <span class="text-faint">{{ progress[c.id] ? `Best ${progress[c.id].best}/100` : 'Not attempted' }}</span>
          <span class="inline-flex items-center gap-1 font-semibold text-fg">{{ progress[c.id]?.passed ? 'Improve' : progress[c.id] ? 'Continue' : 'Start' }}<ArrowRight class="size-4 transition group-hover:translate-x-0.5" /></span>
        </div>
      </RouterLink>
    </section>
    <SiteFooter />
  </div>
</template>
