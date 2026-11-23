<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, RotateCcw } from 'lucide-vue-next'
import { CATALOG, KINDS } from '@shared/sim/catalog'
import { DEFAULT_PRICES, PRICE_UNIT_LABEL, priceTable } from '@shared/sim/cost'
import { fmtMs, fmtNum, fmtPct, fmtUsd } from '@shared/format'
import type { ComponentKind, NodeStatus } from '@shared/sim/types'
import { KIND_ICON, KIND_TINT } from '@/lib/icons'
import { useEditor, type NodeData } from '@/composables/editor'
import { HISTORY_TICKS, useSim } from '@/composables/sim'
import LineChart from './LineChart.vue'
import InsightList from './InsightList.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [boolean] }>()
const tab = defineModel<'metrics' | 'nodes' | 'insights' | 'cost'>('tab', { default: 'metrics' })

const editor = useEditor()
const sim = useSim()

const h = computed(() => sim.history.value)
const times = computed(() => h.value.map((r) => r.t))
const last = computed(() => sim.tick.value)

const throughputSeries = computed(() => [
  { label: 'Offered', color: '#6c718b', values: h.value.map((r) => r.offeredRps), dashed: true },
  { label: 'Served', color: '#22d3ee', values: h.value.map((r) => r.throughput), area: true },
])
const latencySeries = computed(() => [
  { label: 'p99', color: '#fb7185', values: h.value.map((r) => r.p99) },
  { label: 'p95', color: '#f59e0b', values: h.value.map((r) => r.p95) },
  { label: 'p50', color: '#7c6cff', values: h.value.map((r) => r.p50), area: true },
])
const errorSeries = computed(() => [
  { label: 'Errors', color: '#fb7185', values: h.value.map((r) => r.errorRate), area: true },
  { label: 'Throttled', color: '#f59e0b', values: h.value.map((r) => r.throttledRate), dashed: true },
])
const costSeries = computed(() => [{ label: 'Monthly', color: '#a3e635', values: h.value.map((r) => r.costMonthly), area: true }])

const pct = (v: number) => fmtPct(v, 1)
const usd = (v: number) => fmtUsd(v)
const rps = (v: number) => fmtNum(v)
const ms = (v: number) => fmtMs(v)

const insightCounts = computed(() => {
  const c = { critical: 0, warning: 0 }
  for (const i of sim.insights.value) if (i.severity === 'critical' || i.severity === 'warning') c[i.severity]++
  return c
})

const rows = computed(() => {
  const t = last.value
  return editor.flow.nodes.value
    .map((n) => {
      const d = n.data as NodeData
      return { id: n.id, label: d.label, kind: d.kind, s: t?.nodes[n.id] ?? null }
    })
    .sort((a, b) => (b.s?.load ?? 0) - (a.s?.load ?? 0))
})
function statusColor(s: NodeStatus | undefined) {
  return s === 'overload' ? 'var(--s-bad)' : s === 'hot' ? 'var(--s-hot)' : s === 'warn' ? 'var(--s-warn)' : s === 'ok' ? 'var(--s-ok)' : 'var(--s-idle)'
}
function select(id: string) {
  const n = editor.nodeById(id)
  if (!n) return
  editor.clearSelection()
  n.selected = true
}

const prices = computed(() => priceTable({ prices: editor.meta.prices }))
const usedKinds = computed(() => {
  const used = new Set(editor.flow.nodes.value.map((n) => (n.data as NodeData).kind))
  return KINDS.filter((k) => k !== 'client' && used.has(k))
})
const otherKinds = computed(() => KINDS.filter((k) => k !== 'client' && !usedKinds.value.includes(k)))
const showAllPrices = ref(false)
function onPrice(kind: ComponentKind, key: 'unit' | 'perMillion', e: Event) {
  const v = parseFloat((e.target as HTMLInputElement).value)
  if (!Number.isFinite(v) || v < 0) return
  editor.setPrice(kind, key, v === DEFAULT_PRICES[kind][key] ? null : v)
}
const customised = computed(() => Object.values(editor.meta.prices).some((v) => v && Object.keys(v).length))
function resetPrices() {
  editor.meta.prices = {}
}
const costByNode = computed(() => rows.value.filter((r) => r.s && r.s.costMonthly > 0).sort((a, b) => b.s!.costMonthly - a.s!.costMonthly))

const TABS = [
  { id: 'metrics', label: 'Metrics' },
  { id: 'nodes', label: 'Components' },
  { id: 'insights', label: 'Insights' },
  { id: 'cost', label: 'Cost' },
] as const
function pick(id: (typeof TABS)[number]['id']) {
  tab.value = id
  if (!props.open) emit('update:open', true)
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex items-center gap-4 border-b border-line px-4">
      <button v-for="t in TABS" :key="t.id" class="tab flex items-center gap-1.5" :class="{ on: tab === t.id && open }" @click="pick(t.id)">
        {{ t.label }}
        <template v-if="t.id === 'insights'">
          <span v-if="insightCounts.critical" class="num rounded-full bg-[rgb(251_113_133/0.15)] px-1.5 text-[0.625rem] text-s-bad">{{ insightCounts.critical }}</span>
          <span v-if="insightCounts.warning" class="num rounded-full bg-[rgb(245_158_11/0.15)] px-1.5 text-[0.625rem] text-s-warn">{{ insightCounts.warning }}</span>
        </template>
      </button>
      <div class="ml-auto hidden items-center gap-4 py-2 lg:flex" v-if="last">
        <span class="text-xs text-muted">Served <b class="num text-fg">{{ fmtNum(last.throughput) }}/s</b></span>
        <span class="text-xs text-muted">p99 <b class="num" :class="last.p99 > 1000 ? 'text-s-bad' : 'text-fg'">{{ fmtMs(last.p99) }}</b></span>
        <span class="text-xs text-muted">Errors <b class="num" :class="last.errorRate > 0.01 ? 'text-s-bad' : 'text-fg'">{{ fmtPct(last.errorRate) }}</b></span>
        <span class="text-xs text-muted">Cost <b class="num text-fg">{{ fmtUsd(last.costMonthly) }}</b><span class="text-faint">/mo est.</span></span>
      </div>
      <button class="icon-btn ml-auto !size-8 lg:ml-0" :class="{ 'lg:ml-0': !!last }" :title="open ? 'Collapse' : 'Expand'" :aria-label="open ? 'Collapse metrics' : 'Expand metrics'" @click="emit('update:open', !open)">
        <ChevronDown class="size-4 transition-transform" :class="{ 'rotate-180': !open }" />
      </button>
    </div>

    <div v-show="open" class="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
      <!-- metrics -->
      <div v-if="tab === 'metrics'">
        <div v-if="!h.length" class="grid h-full place-items-center py-8 text-center text-sm text-muted">
          <div>
            <p>Press <b class="text-fg">Play</b> to run the simulation. Charts fill in as simulated time passes.</p>
            <p class="mt-1 text-xs text-faint">Each tick is one simulated second. Latency comes from a few hundred sampled requests per tick.</p>
          </div>
        </div>
        <div v-else class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div class="rounded-[18px] border border-line bg-surface-2 p-3">
            <div class="flex items-baseline justify-between gap-2">
              <span class="eyebrow !text-[0.625rem]">Throughput</span>
              <span class="num text-sm font-semibold">{{ fmtNum(last?.throughput ?? 0) }}<span class="text-faint">/s</span></span>
            </div>
            <LineChart class="mt-2" :series="throughputSeries" :times="times" :format="rps" :capacity="HISTORY_TICKS" :height="110" />
          </div>
          <div class="rounded-[18px] border border-line bg-surface-2 p-3">
            <div class="flex items-baseline justify-between gap-2">
              <span class="eyebrow !text-[0.625rem]">Latency</span>
              <span class="num text-[0.6875rem] text-muted">p50 <b class="text-fg">{{ fmtMs(last?.p50 ?? 0) }}</b> · p95 <b class="text-fg">{{ fmtMs(last?.p95 ?? 0) }}</b> · p99 <b class="text-fg">{{ fmtMs(last?.p99 ?? 0) }}</b></span>
            </div>
            <LineChart class="mt-2" :series="latencySeries" :times="times" :format="ms" :capacity="HISTORY_TICKS" :height="110" />
          </div>
          <div class="rounded-[18px] border border-line bg-surface-2 p-3">
            <div class="flex items-baseline justify-between gap-2">
              <span class="eyebrow !text-[0.625rem]">Error rate</span>
              <span class="num text-sm font-semibold" :class="(last?.errorRate ?? 0) > 0.01 ? 'text-s-bad' : ''">{{ fmtPct(last?.errorRate ?? 0) }}</span>
            </div>
            <LineChart class="mt-2" :series="errorSeries" :times="times" :format="pct" :min-max="0.01" :capacity="HISTORY_TICKS" :height="110" />
          </div>
          <div class="rounded-[18px] border border-line bg-surface-2 p-3">
            <div class="flex items-baseline justify-between gap-2">
              <span class="eyebrow !text-[0.625rem]">Est. monthly cost</span>
              <span class="num text-sm font-semibold">{{ fmtUsd(last?.costMonthly ?? 0) }}</span>
            </div>
            <LineChart class="mt-2" :series="costSeries" :times="times" :format="usd" :capacity="HISTORY_TICKS" :height="110" />
          </div>
        </div>
      </div>

      <!-- per-node -->
      <div v-else-if="tab === 'nodes'" class="overflow-x-auto">
        <table class="w-full min-w-[640px] text-sm">
          <thead class="text-left font-mono text-[0.625rem] uppercase tracking-[0.12em] text-faint">
            <tr>
              <th class="pb-2 font-medium">Component</th>
              <th class="pb-2 font-medium">Utilisation</th>
              <th class="pb-2 text-right font-medium">Arrivals</th>
              <th class="pb-2 text-right font-medium">Errors</th>
              <th class="pb-2 text-right font-medium">Queue wait</th>
              <th class="pb-2 text-right font-medium">Instances</th>
              <th class="pb-2 text-right font-medium">Cost / mo</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line border-t border-line">
            <tr v-for="r in rows" :key="r.id" class="cursor-pointer hover:bg-surface-2" @click="select(r.id)">
              <td class="py-2 pr-3">
                <div class="flex items-center gap-2">
                  <component :is="KIND_ICON[r.kind]" class="size-4 shrink-0" :style="{ color: KIND_TINT[r.kind] }" />
                  <span class="truncate font-medium">{{ r.label }}</span>
                </div>
              </td>
              <td class="w-[30%] py-2 pr-4">
                <div class="flex items-center gap-2">
                  <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                    <div class="h-full rounded-full transition-[width] duration-300" :style="{ width: `${Math.min(100, (r.s?.utilisation ?? 0) * 100)}%`, background: statusColor(r.s?.status) }" />
                  </div>
                  <span class="num w-11 text-right text-xs" :style="{ color: statusColor(r.s?.status) }">{{ r.s && !['client', 'dns', 'cdn'].includes(r.kind) ? (r.s.load > 9.99 ? '>999%' : `${Math.round(r.s.load * 100)}%`) : '—' }}</span>
                </div>
              </td>
              <td class="num py-2 text-right text-xs">{{ r.s ? fmtNum(r.s.arrivalRps) : '—' }}</td>
              <td class="num py-2 text-right text-xs" :class="(r.s?.errorRate ?? 0) > 0.01 ? 'text-s-bad' : ''">{{ r.s ? fmtPct(r.s.errorRate) : '—' }}</td>
              <td class="num py-2 text-right text-xs">{{ r.s ? fmtMs(r.s.queueMs) : '—' }}</td>
              <td class="num py-2 text-right text-xs">{{ r.s ? r.s.instances : '—' }}<span v-if="r.s?.pendingInstances" class="text-cyan"> +{{ r.s.pendingInstances }}</span></td>
              <td class="num py-2 text-right text-xs">{{ r.s ? fmtUsd(r.s.costMonthly) : '—' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!last" class="mt-3 text-xs text-faint">Run the simulation to fill in live numbers.</p>
      </div>

      <!-- insights -->
      <div v-else-if="tab === 'insights'" class="max-w-4xl">
        <p class="mb-3 text-xs text-faint">{{ last ? 'Based on the last 30 simulated seconds.' : 'Structural checks. Run the simulation for load-based insights.' }} Click one to jump to the component.</p>
        <InsightList :insights="sim.insights.value" />
      </div>

      <!-- cost -->
      <div v-else class="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <div class="eyebrow mb-2 !text-[0.625rem]">Current estimate</div>
          <div class="num font-display text-3xl font-semibold">{{ fmtUsd(last?.costMonthly ?? 0) }}<span class="text-base text-faint">/month</span></div>
          <p class="mt-1 text-xs text-faint">At the current size and traffic. Autoscaling changes it as instances come and go.</p>
          <ul v-if="costByNode.length" class="mt-4 grid gap-1.5">
            <li v-for="r in costByNode" :key="r.id" class="flex items-center gap-2 text-sm">
              <component :is="KIND_ICON[r.kind]" class="size-3.5 shrink-0" :style="{ color: KIND_TINT[r.kind] }" />
              <span class="truncate">{{ r.label }}</span>
              <span class="mx-1 flex-1 border-b border-dotted border-line-strong" />
              <span class="num text-xs">{{ fmtUsd(r.s!.costMonthly) }}</span>
            </li>
          </ul>
          <p v-else class="mt-4 text-sm text-muted">Run the simulation to see a breakdown.</p>
        </div>
        <div>
          <div class="mb-2 flex items-center justify-between gap-2">
            <div class="eyebrow !text-[0.625rem]">Price table (estimates, editable)</div>
            <button v-if="customised && !editor.readOnly.value" class="btn btn-ghost btn-sm !py-1 !text-xs" @click="resetPrices"><RotateCcw class="size-3" />Defaults</button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full min-w-[420px] text-sm">
              <thead class="text-left font-mono text-[0.625rem] uppercase tracking-[0.12em] text-faint">
                <tr>
                  <th class="pb-2 font-medium">Component</th>
                  <th class="pb-2 font-medium">$ / unit / mo</th>
                  <th class="pb-2 font-medium">$ / million req</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line border-t border-line">
                <tr v-for="k in showAllPrices ? [...usedKinds, ...otherKinds] : usedKinds" :key="k">
                  <td class="py-1.5 pr-2">
                    <div class="text-[0.8125rem] font-medium">{{ CATALOG[k].name }}</div>
                    <div class="font-mono text-[0.625rem] text-faint">per {{ PRICE_UNIT_LABEL[k] }}</div>
                  </td>
                  <td class="py-1.5 pr-2"><input type="number" min="0" step="1" class="field field-sm num !w-24 !py-1 text-xs" :value="prices[k].unit" :disabled="editor.readOnly.value" @change="onPrice(k, 'unit', $event)" /></td>
                  <td class="py-1.5"><input type="number" min="0" step="0.01" class="field field-sm num !w-24 !py-1 text-xs" :value="prices[k].perMillion" :disabled="editor.readOnly.value" @change="onPrice(k, 'perMillion', $event)" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <button class="mt-2 text-xs text-muted underline-offset-2 hover:text-fg hover:underline" @click="showAllPrices = !showAllPrices">{{ showAllPrices ? 'Show only components in this design' : 'Show all components' }}</button>
          <p class="mt-3 text-[0.6875rem] leading-relaxed text-faint">Rough on-demand, single-region ballparks for comparing designs, not quotes. A month is 30 days of the current request rate.</p>
        </div>
      </div>
    </div>
  </div>
</template>
