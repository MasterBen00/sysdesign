<script setup lang="ts">
import { shallowRef } from 'vue'
import { RouterLink } from 'vue-router'
import { Activity, ArrowRight, DollarSign, GitFork, Gauge, Lightbulb, Shuffle, Target, Trophy } from 'lucide-vue-next'
import SiteHeader from '@/components/ui/SiteHeader.vue'
import SiteFooter from '@/components/ui/SiteFooter.vue'
import LiveDemo from '@/components/LiveDemo.vue'
import OutageDialog from '@/components/editor/OutageDialog.vue'
import { CHALLENGES } from '@shared/challenges'
import { CATALOG, KINDS } from '@shared/sim/catalog'
import { KIND_ICON, KIND_TINT } from '@/lib/icons'
import { templateById } from '@shared/templates'
import type { Design } from '@shared/sim/types'

const outageExample = shallowRef<Design>()
function openOutageExample() {
  outageExample.value = templateById('web-app')!.build()
}

const features = [
  { icon: Gauge, title: 'A real queueing model', text: 'Every component is an M/M/c queue with capacity. Delay climbs as utilisation nears 100%, backlogs build, and requests time out.' },
  { icon: Activity, title: 'Live percentiles', text: 'Hundreds of sampled requests per simulated second give honest p50, p95 and p99, including the tail a slow dependency drags in.' },
  { icon: Lightbulb, title: 'Bottleneck insights', text: 'Plain English on what broke: saturated write paths, low hit rates, single points of failure, what drives your p99.' },
  { icon: DollarSign, title: 'Cost as a constraint', text: 'An editable price table turns every design into a monthly estimate, so you trade latency against money like you would at work.' },
  { icon: Shuffle, title: 'Traffic you can shape', text: 'Steady, spike, daily curve or ramp. Autoscalers react after a boot delay, queues absorb bursts, caches fall over.' },
  { icon: GitFork, title: 'Share and remix', text: 'Send a read-only link anyone can run, export PNG, SVG or JSON. Deterministic: same design and seed, same run.' },
]
</script>

<template>
  <div class="min-h-dvh">
    <SiteHeader />

    <section class="relative z-[1] mx-auto max-w-6xl px-5 pb-10 pt-8 text-center sm:pt-14">
      <span class="chip"><span class="pulse-dot size-1.5 rounded-full bg-s-ok text-s-ok" />Interactive · runs in your browser</span>
      <h1 class="mx-auto mt-6 max-w-4xl font-display text-[2.6rem] font-semibold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
        Draw the architecture.<br /><span class="text-gradient">Then break it.</span>
      </h1>
      <p class="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
        Drag in load balancers, caches, databases and queues, press play, and watch requests flow. A queueing simulation shows where latency explodes, what fails first and what it all costs.
      </p>
      <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
        <RouterLink to="/play" class="btn btn-primary">Open the playground<ArrowRight class="size-4" /></RouterLink>
        <RouterLink to="/challenges" class="btn btn-ghost"><Trophy class="size-4" />Try a challenge</RouterLink>
      </div>
    </section>

    <section class="relative z-[1] mx-auto max-w-6xl px-5">
      <div class="card card-glow h-[420px] overflow-hidden sm:h-[480px]">
        <LiveDemo />
      </div>
      <p class="mt-3 text-center text-xs text-faint">Live: a 3× spike hits. Watch autoscaling lag behind and the database write path go red.</p>
      <div class="mt-4 text-center">
        <button type="button" class="btn btn-ghost btn-sm" @click="openOutageExample">Try a database outage</button>
      </div>
    </section>

    <OutageDialog v-if="outageExample" :design="outageExample" :initial-node-id="outageExample.nodes.find(node => node.kind === 'database')?.id" @close="outageExample = undefined" />

    <section class="relative z-[1] mx-auto max-w-6xl px-5 py-20">
      <div class="eyebrow text-center">How it works</div>
      <div class="mt-8 grid gap-4 md:grid-cols-3">
        <div v-for="(s, i) in [
          ['Design', 'Drop thirteen kinds of components on an infinite canvas and wire the request flow left to right. Every property is editable.'],
          ['Stress', 'Pick a traffic shape and a rate, press play. Edges animate with flow, nodes glow green, amber, red as they fill up.'],
          ['Learn', 'Charts track throughput, latency percentiles, errors and cost; insights explain the bottleneck and what to try next.'],
        ]" :key="i" class="card p-6">
          <div class="num text-sm text-gradient font-semibold">0{{ i + 1 }}</div>
          <h3 class="mt-2 font-display text-xl font-semibold">{{ s[0] }}</h3>
          <p class="mt-2 text-sm leading-relaxed text-muted">{{ s[1] }}</p>
        </div>
      </div>
    </section>

    <section class="relative z-[1] mx-auto max-w-6xl px-5 pb-20">
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div v-for="f in features" :key="f.title" class="rounded-[24px] border border-line bg-surface/60 p-6">
          <div class="grid size-10 place-items-center rounded-2xl bg-raised text-cyan"><component :is="f.icon" class="size-5" /></div>
          <h3 class="mt-4 font-display text-lg font-semibold">{{ f.title }}</h3>
          <p class="mt-1.5 text-sm leading-relaxed text-muted">{{ f.text }}</p>
        </div>
      </div>
    </section>

    <section class="relative z-[1] mx-auto max-w-6xl px-5 pb-20">
      <div class="card grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div>
          <div class="eyebrow">The model, briefly</div>
          <h2 class="mt-3 font-display text-3xl font-semibold tracking-tight">Credible, not decorative</h2>
          <p class="mt-3 text-sm leading-relaxed text-muted">
            Each second of simulated time, request rates flow through the graph. Every component has servers and a capacity; its mean queueing delay follows Sakasegawa's approximation of the M/M/c model. Past capacity a backlog builds; once waiting exceeds the client timeout, requests fail. Caches and CDNs short-circuit reads, replicas split them, queues decouple writers from consumers, autoscalers add instances after a boot delay.
          </p>
          <p class="mt-3 text-sm leading-relaxed text-muted">Latency percentiles come from a seeded Monte Carlo pass of synthetic requests over the same graph, so runs are reproducible.</p>
        </div>
        <div class="rounded-[20px] border border-line bg-surface-2 p-5 font-mono text-[0.8125rem] leading-7 text-muted">
          <div><span class="text-faint">utilisation</span> ρ = λ / (c · μ)</div>
          <div><span class="text-faint">mean wait</span> W<sub>q</sub> ≈ S · ρ<sup>√(2(c+1)) − 1</sup> / (c(1 − ρ))</div>
          <div><span class="text-faint">overload</span> backlog += (λ − cμ) · dt</div>
          <div><span class="text-faint">timeouts</span> backlog / cμ &gt; timeout → fail</div>
          <div><span class="text-faint">latency</span> Σ lognormal(p50, p99) + wait</div>
        </div>
      </div>
    </section>

    <section class="relative z-[1] mx-auto max-w-6xl px-5 pb-20">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div class="eyebrow">Challenges</div>
          <h2 class="mt-3 font-display text-3xl font-semibold tracking-tight">Six interview classics, graded by the simulator</h2>
        </div>
        <RouterLink to="/challenges" class="btn btn-ghost btn-sm">See all<ArrowRight class="size-3.5" /></RouterLink>
      </div>
      <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <RouterLink v-for="c in CHALLENGES" :key="c.id" :to="`/challenges/${c.id}`" class="group rounded-[22px] border border-line bg-surface/60 p-5 transition hover:-translate-y-0.5 hover:border-line-strong">
          <div class="flex items-center justify-between">
            <span class="num text-xs text-faint">0{{ c.number }}</span>
            <Target class="size-4 text-faint transition group-hover:text-cyan" />
          </div>
          <h3 class="mt-3 font-display text-lg font-semibold">{{ c.title }}</h3>
          <p class="mt-1 text-sm text-muted">{{ c.tagline }}</p>
        </RouterLink>
      </div>
    </section>

    <section class="relative z-[1] mx-auto max-w-6xl px-5 pb-24">
      <div class="eyebrow text-center">Building blocks</div>
      <div class="mx-auto mt-6 flex max-w-4xl flex-wrap justify-center gap-2">
        <span v-for="k in KINDS" :key="k" class="inline-flex items-center gap-2 rounded-full border border-line bg-surface/60 py-1.5 pl-1.5 pr-3.5 text-sm">
          <span class="grid size-7 place-items-center rounded-full" :style="{ color: KIND_TINT[k], background: `color-mix(in oklab, ${KIND_TINT[k]} 14%, var(--c-surface-2))` }"><component :is="KIND_ICON[k]" class="size-3.5" /></span>
          {{ CATALOG[k].name }}
        </span>
      </div>
      <div class="mt-12 text-center">
        <RouterLink to="/play" class="btn btn-primary">Start designing<ArrowRight class="size-4" /></RouterLink>
      </div>
    </section>

    <SiteFooter />
  </div>
</template>
