<script setup lang="ts">
import { computed, markRaw } from 'vue'
import { Panel, VueFlow, type Connection, type GraphNode } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { MiniMap } from '@vue-flow/minimap'
import { Maximize, Minus, MousePointerClick, Plus } from 'lucide-vue-next'
import SysNode from './SysNode.vue'
import FlowEdge from './FlowEdge.vue'
import { GRID, useEditor, type NodeData } from '@/composables/editor'
import { useSim } from '@/composables/sim'
import type { ComponentKind } from '@shared/sim/types'
import { KINDS } from '@shared/sim/catalog'

const props = withDefaults(defineProps<{ demo?: boolean; showEmpty?: boolean }>(), { demo: false, showEmpty: true })
const emit = defineEmits<{ templates: [] }>()

const editor = useEditor()
const sim = useSim()
const { onConnect, screenToFlowCoordinate, zoomIn, zoomOut, fitView, viewport } = editor.flow

const nodeTypes = { sys: markRaw(SysNode) } as never
const edgeTypes = { flow: markRaw(FlowEdge) } as never

onConnect((c: Connection) => editor.connect(c.source, c.target))

function isValid(c: Connection) {
  return c.source !== c.target && !editor.flow.edges.value.some((e) => e.source === c.source && e.target === c.target)
}

function onDrop(e: DragEvent) {
  const kind = e.dataTransfer?.getData('application/x-sysdesign') as ComponentKind | undefined
  if (!kind || !KINDS.includes(kind) || editor.readOnly.value) return
  e.preventDefault()
  const p = screenToFlowCoordinate({ x: e.clientX, y: e.clientY })
  // drop so the cursor sits roughly on the card's icon
  editor.addNode(kind, { x: p.x - 36, y: p.y - 30 })
}
function onDragOver(e: DragEvent) {
  if (e.dataTransfer?.types.includes('application/x-sysdesign')) {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
}

function minimapColor(n: GraphNode) {
  const s = sim.tick.value?.nodes[n.id]?.status
  if (s === 'overload') return '#fb7185'
  if (s === 'hot') return '#fb923c'
  if (s === 'warn') return '#f59e0b'
  if (s === 'ok') return '#a3e635'
  return (n.data as NodeData).kind === 'client' ? '#7c6cff' : 'rgb(124 108 255 / 0.45)'
}

const empty = computed(() => editor.flow.nodes.value.length === 0)
const zoomPct = computed(() => `${Math.round(viewport.value.zoom * 100)}%`)
</script>

<template>
  <div class="canvas-wrap relative h-full w-full overflow-hidden" @dragover="onDragOver" @drop="onDrop">
    <div class="pointer-events-none absolute inset-0">
      <div class="absolute -left-[10%] -top-[20%] h-[70%] w-[55%] rounded-full bg-[radial-gradient(closest-side,var(--c-glow-a),transparent)] blur-2xl" />
      <div class="absolute -right-[10%] -top-[10%] h-[60%] w-[45%] rounded-full bg-[radial-gradient(closest-side,var(--c-glow-b),transparent)] blur-2xl" />
    </div>
    <VueFlow
      :id="editor.flowId"
      :node-types="nodeTypes"
      :edge-types="edgeTypes"
      :snap-to-grid="true"
      :snap-grid="[GRID, GRID]"
      :min-zoom="0.15"
      :max-zoom="2"
      :delete-key-code="editor.readOnly.value ? null : ['Backspace', 'Delete']"
      selection-key-code="Shift"
      :multi-selection-key-code="['Meta', 'Control']"
      :nodes-draggable="!editor.readOnly.value"
      :nodes-connectable="!editor.readOnly.value"
      :elements-selectable="!props.demo"
      :zoom-on-double-click="false"
      :connection-radius="30"
      :is-valid-connection="isValid"
      :fit-view-on-init="true"
      :prevent-scrolling="!props.demo"
      :zoom-on-scroll="!props.demo"
      class="relative z-[1]"
    >
      <Background variant="dots" pattern-color="var(--canvas-dot)" :gap="GRID" :size="1.6" />
      <MiniMap
        v-if="!props.demo"
        class="no-export hidden md:block"
        pannable
        zoomable
        :node-color="minimapColor"
        :node-border-radius="18"
        :width="168"
        :height="108"
      />
      <Panel v-if="!props.demo" position="bottom-left" class="no-export !m-3">
        <div class="panel flex items-center gap-0.5 !rounded-full p-1">
          <button class="icon-btn !size-8" title="Zoom out" aria-label="Zoom out" @click="zoomOut()"><Minus class="size-4" /></button>
          <button class="num w-12 text-center text-[0.6875rem] text-muted hover:text-fg" title="Fit to screen (F)" @click="fitView({ padding: 0.2, duration: 300 })">{{ zoomPct }}</button>
          <button class="icon-btn !size-8" title="Zoom in" aria-label="Zoom in" @click="zoomIn()"><Plus class="size-4" /></button>
          <button class="icon-btn !size-8" title="Fit to screen (F)" aria-label="Fit to screen" @click="fitView({ padding: 0.2, duration: 300 })"><Maximize class="size-4" /></button>
        </div>
      </Panel>
      <slot />
    </VueFlow>

    <div v-if="empty && showEmpty && !editor.readOnly.value" class="pointer-events-none absolute inset-0 z-[2] grid place-items-center p-6">
      <div class="panel pointer-events-auto max-w-sm p-6 text-center">
        <div class="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-raised text-cyan"><MousePointerClick class="size-5" /></div>
        <h3 class="font-display text-lg font-semibold">Start with a Clients node</h3>
        <p class="mt-1.5 text-sm text-muted">Drag components from the left onto the canvas and connect them by dragging from a right handle to a left handle. Then press play.</p>
        <button class="btn btn-ghost btn-sm mt-4" @click="emit('templates')">Or start from a template</button>
      </div>
    </div>
  </div>
</template>
