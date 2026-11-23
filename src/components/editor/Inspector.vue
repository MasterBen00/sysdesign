<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Copy, Keyboard, Trash2 } from 'lucide-vue-next'
import { CATALOG } from '@shared/sim/catalog'
import { PATTERNS } from '@shared/sim/traffic'
import { fmtMs, fmtNum, fmtPct, fmtSec, fmtUsd } from '@shared/format'
import type { PropValue } from '@shared/sim/types'
import { KIND_ICON, KIND_TINT } from '@/lib/icons'
import { useEditor, type EdgeData, type NodeData } from '@/composables/editor'
import { useSim } from '@/composables/sim'
import PropField from './PropField.vue'

defineProps<{ lockTraffic?: boolean }>()
const editor = useEditor()
const sim = useSim()
const ro = editor.readOnly

const selNodes = computed(() => editor.flow.getSelectedNodes.value)
const selEdges = computed(() => editor.flow.getSelectedEdges.value)
const node = computed(() => (selNodes.value.length === 1 && selEdges.value.length <= 1 ? selNodes.value[0] : null))
const edge = computed(() => (selNodes.value.length === 0 && selEdges.value.length === 1 ? selEdges.value[0] : null))
const data = computed(() => (node.value?.data as NodeData | undefined) ?? null)
const def = computed(() => (data.value ? CATALOG[data.value.kind] : null))
const fields = computed(() => def.value?.fields.filter((f) => !f.when || f.when(data.value!.props)) ?? [])
const stats = computed(() => (node.value ? (sim.tick.value?.nodes[node.value.id] ?? null) : null))
const edgeStats = computed(() => (edge.value ? (sim.tick.value?.edges[edge.value.id] ?? null) : null))
const edgeData = computed(() => (edge.value?.data ?? {}) as EdgeData)

function setProp(key: string, v: PropValue) {
  if (!data.value || ro.value) return
  data.value.props[key] = v
  // keep autoscale bounds coherent
  const p = data.value.props
  if (key === 'minInstances' && Number(p.maxInstances) < Number(v)) p.maxInstances = v
  if (key === 'maxInstances' && Number(p.minInstances) > Number(v)) p.minInstances = v
  if (key === 'p50Ms' && Number(p.p99Ms) < Number(v)) p.p99Ms = v
  if (key === 'latencyMs' && p.p99Ms !== undefined && Number(p.p99Ms) < Number(v)) p.p99Ms = v
}
function setEdge(patch: Partial<EdgeData>) {
  if (!edge.value || ro.value) return
  edge.value.data = { ...edgeData.value, ...patch }
}
function label(id: string) {
  const n = editor.nodeById(id)
  return n ? (n.data as NodeData).label : id
}

const statTiles = computed(() => {
  const s = stats.value
  if (!s || !data.value) return []
  const k = data.value.kind
  const tiles: { k: string; v: string; tone?: string }[] = [{ k: 'Arrivals', v: `${fmtNum(s.arrivalRps)}/s` }]
  if (!['client', 'dns', 'cdn'].includes(k)) tiles.push({ k: 'Load', v: s.load > 9.99 ? '>999%' : fmtPct(s.load, 0), tone: s.status })
  if (k !== 'client') tiles.push({ k: 'Errors', v: fmtPct(s.errorRate), tone: s.errorRate > 0.01 ? 'overload' : undefined })
  if (s.throttledRate > 0) tiles.push({ k: 'Throttled', v: fmtPct(s.throttledRate) })
  if (s.hitRate !== undefined) tiles.push({ k: 'Hit rate', v: fmtPct(s.hitRate, 0) })
  if (s.lagSec !== undefined) tiles.push({ k: 'Lag', v: fmtSec(s.lagSec) }, { k: 'Backlog', v: fmtNum(s.backlog) })
  else if (!['client', 'dns', 'cdn', 'externalApi'].includes(k)) tiles.push({ k: 'Queue wait', v: fmtMs(s.queueMs) })
  if (['service', 'worker'].includes(k)) tiles.push({ k: 'Instances', v: `${s.instances}${s.pendingInstances ? ` +${s.pendingInstances}` : ''}` })
  if (k === 'database') tiles.push({ k: 'Write load', v: fmtPct(s.writeLoad ?? 0, 0) }, { k: 'Read load', v: fmtPct(s.readLoad ?? 0, 0) })
  tiles.push({ k: 'Cost / mo', v: fmtUsd(s.costMonthly) })
  return tiles
})

function toneColor(t?: string) {
  if (t === 'overload') return 'var(--s-bad)'
  if (t === 'hot') return 'var(--s-hot)'
  if (t === 'warn') return 'var(--s-warn)'
  if (t === 'ok') return 'var(--s-ok)'
  return 'var(--c-text)'
}

const shortcuts: [string, string][] = [
  ['Space', 'Play / pause'],
  ['.', 'Step one second'],
  ['R', 'Reset run'],
  ['Ctrl Z', 'Undo'],
  ['Ctrl ⇧ Z', 'Redo'],
  ['Ctrl D', 'Duplicate'],
  ['Ctrl C / V', 'Copy / paste'],
  ['Del', 'Delete selection'],
  ['⇧ drag', 'Box select'],
  ['F', 'Fit to screen'],
]
</script>

<template>
  <div class="scroll-thin h-full overflow-y-auto">
    <!-- one node -->
    <div v-if="node && data && def" class="p-4">
      <div class="flex items-start gap-3">
        <span class="grid size-10 shrink-0 place-items-center rounded-2xl" :style="{ color: KIND_TINT[data.kind], background: `color-mix(in oklab, ${KIND_TINT[data.kind]} 14%, var(--c-surface-2))` }">
          <component :is="KIND_ICON[data.kind]" class="size-5" />
        </span>
        <div class="min-w-0 flex-1">
          <input v-model="data.label" class="w-full truncate bg-transparent font-display text-lg font-semibold outline-none focus:text-fg" :disabled="ro" maxlength="60" aria-label="Component name" />
          <div class="eyebrow !text-[0.625rem]">{{ def.name }}</div>
        </div>
      </div>
      <p class="mt-3 text-[0.8125rem] leading-relaxed text-muted">{{ def.description }}</p>

      <div v-if="statTiles.length" class="mt-4 grid grid-cols-2 gap-2">
        <div v-for="t in statTiles" :key="t.k" class="rounded-2xl border border-line bg-surface-2 px-3 py-2">
          <div class="font-mono text-[0.5625rem] uppercase tracking-[0.14em] text-faint">{{ t.k }}</div>
          <div class="num mt-0.5 text-sm font-semibold" :style="{ color: toneColor(t.tone) }">{{ t.v }}</div>
        </div>
      </div>

      <div class="mt-5 grid gap-4">
        <PropField v-for="f in fields" :key="f.key" :field="f" :value="data.props[f.key]" :disabled="ro || (lockTraffic && data.kind === 'client' && (f.key === 'rps' || f.key === 'readRatio'))" @change="setProp(f.key, $event)" />
      </div>
      <p v-if="lockTraffic && data.kind === 'client'" class="mt-3 text-[0.6875rem] text-faint">The challenge sets this client's traffic when you check your design.</p>

      <div v-if="!ro" class="mt-6 flex gap-2">
        <button class="btn btn-ghost btn-sm flex-1" @click="editor.duplicateSelected()"><Copy class="size-3.5" />Duplicate</button>
        <button class="btn btn-danger btn-sm flex-1" @click="editor.removeSelected()"><Trash2 class="size-3.5" />Delete</button>
      </div>
    </div>

    <!-- one edge -->
    <div v-else-if="edge" class="p-4">
      <div class="eyebrow">Connection</div>
      <div class="mt-2 flex items-center gap-2 font-display text-base font-semibold">
        <span class="truncate">{{ label(edge.source) }}</span>
        <ArrowRight class="size-4 shrink-0 text-cyan" />
        <span class="truncate">{{ label(edge.target) }}</span>
      </div>
      <div v-if="edgeStats" class="mt-4 grid grid-cols-2 gap-2">
        <div class="rounded-2xl border border-line bg-surface-2 px-3 py-2">
          <div class="font-mono text-[0.5625rem] uppercase tracking-[0.14em] text-faint">Flow</div>
          <div class="num mt-0.5 text-sm font-semibold">{{ fmtNum(edgeStats.rps) }}/s</div>
        </div>
        <div class="rounded-2xl border border-line bg-surface-2 px-3 py-2">
          <div class="font-mono text-[0.5625rem] uppercase tracking-[0.14em] text-faint">Mode</div>
          <div class="num mt-0.5 text-sm font-semibold">{{ edgeStats.async ? 'async' : 'sync' }}</div>
        </div>
      </div>
      <div class="mt-5">
        <div class="label">Carries</div>
        <div class="seg w-full">
          <button class="flex-1" :class="{ on: !edgeData.only }" :disabled="ro" @click="setEdge({ only: undefined })">All</button>
          <button class="flex-1" :class="{ on: edgeData.only === 'read' }" :disabled="ro" @click="setEdge({ only: 'read' })">Reads</button>
          <button class="flex-1" :class="{ on: edgeData.only === 'write' }" :disabled="ro" @click="setEdge({ only: 'write' })">Writes</button>
        </div>
        <p class="mt-1.5 text-[0.6875rem] leading-snug text-faint">Send reads to a database and writes to a queue, for example. Caches only ever get reads; queues only writes.</p>
      </div>
      <div class="mt-4">
        <div class="mb-1.5 flex items-center justify-between"><label class="label !mb-0" for="fanout">Fan-out</label><span class="font-mono text-[0.625rem] text-faint">calls / request</span></div>
        <input id="fanout" type="number" class="field field-sm num" min="0.01" max="10000" step="1" :value="edgeData.fanout ?? 1" :disabled="ro" @change="setEdge({ fanout: Math.min(10000, Math.max(0.01, parseFloat(($event.target as HTMLInputElement).value) || 1)) })" />
        <p class="mt-1.5 text-[0.6875rem] leading-snug text-faint">Each request crossing this edge makes this many calls: 25 for a message delivered to 25 inboxes, 0.01 for writes batched 100 at a time.</p>
      </div>
      <button v-if="!ro" class="btn btn-danger btn-sm mt-6 w-full" @click="editor.removeSelected()"><Trash2 class="size-3.5" />Delete connection</button>
    </div>

    <!-- multi-selection -->
    <div v-else-if="selNodes.length > 1" class="p-4">
      <div class="eyebrow">Selection</div>
      <div class="mt-2 font-display text-lg font-semibold">{{ selNodes.length }} components</div>
      <div v-if="!ro" class="mt-4 flex gap-2">
        <button class="btn btn-ghost btn-sm flex-1" @click="editor.duplicateSelected()"><Copy class="size-3.5" />Duplicate</button>
        <button class="btn btn-danger btn-sm flex-1" @click="editor.removeSelected()"><Trash2 class="size-3.5" />Delete</button>
      </div>
    </div>

    <!-- design settings -->
    <div v-else class="p-4">
      <div class="eyebrow">Design</div>
      <input v-model="editor.meta.name" class="mt-1.5 w-full bg-transparent font-display text-lg font-semibold outline-none" :disabled="ro" maxlength="80" aria-label="Design name" />
      <p class="mt-1 text-[0.8125rem] text-muted">{{ editor.flow.nodes.value.length }} components · {{ editor.flow.edges.value.length }} connections. Select a component to edit it.</p>

      <div class="mt-5 grid gap-4">
        <div>
          <label class="label" for="pattern">Traffic pattern</label>
          <select id="pattern" v-model="editor.meta.traffic.pattern" class="field field-sm" :disabled="ro || lockTraffic">
            <option v-for="p in PATTERNS" :key="p.value" :value="p.value">{{ p.label }}: {{ p.hint }}</option>
          </select>
        </div>
        <div v-if="editor.meta.traffic.pattern === 'spike'">
          <div class="mb-1.5 flex justify-between"><label class="label !mb-0" for="spike">Spike multiplier</label><span class="font-mono text-[0.625rem] text-faint">×</span></div>
          <input id="spike" v-model.number="editor.meta.traffic.spikeMultiplier" type="number" min="1" max="50" step="0.5" class="field field-sm num" :disabled="ro || lockTraffic" />
        </div>
        <div>
          <div class="mb-1.5 flex justify-between"><label class="label !mb-0" for="cycle">Cycle length</label><span class="font-mono text-[0.625rem] text-faint">sim seconds</span></div>
          <input id="cycle" v-model.number="editor.meta.traffic.durationSec" type="number" min="20" max="3600" step="10" class="field field-sm num" :disabled="ro || lockTraffic" />
          <p class="mt-1.5 text-[0.6875rem] text-faint">One pass of the pattern; playback loops it. A daily curve compresses a day into it.</p>
        </div>
        <div>
          <div class="mb-1.5 flex justify-between"><label class="label !mb-0" for="timeout">Client timeout</label><span class="font-mono text-[0.625rem] text-faint">ms</span></div>
          <input id="timeout" v-model.number="editor.meta.settings.timeoutMs" type="number" min="50" max="60000" step="100" class="field field-sm num" :disabled="ro || lockTraffic" />
          <p class="mt-1.5 text-[0.6875rem] text-faint">Requests that would wait longer in any queue fail as timeouts.</p>
        </div>
        <div>
          <label class="label" for="seed">Random seed</label>
          <input id="seed" v-model.number="editor.meta.settings.seed" type="number" min="0" step="1" class="field field-sm num" :disabled="ro" />
          <p class="mt-1.5 text-[0.6875rem] text-faint">Same design + same seed = the same run, every time.</p>
        </div>
      </div>

      <div class="mt-6 rounded-2xl border border-line bg-surface-2 p-3">
        <div class="eyebrow mb-2 flex items-center gap-1.5 !text-[0.625rem]"><Keyboard class="size-3.5" />Shortcuts</div>
        <div class="grid gap-1.5">
          <div v-for="[k, v] in shortcuts" :key="k" class="flex items-center justify-between gap-2 text-xs text-muted">
            <span>{{ v }}</span><span class="kbd">{{ k }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
