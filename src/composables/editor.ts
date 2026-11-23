// Editor state: the Vue Flow store is the source of truth for nodes/edges (positions, selection),
// design-level settings live alongside. Undo/redo snapshots the serialised design.

import { computed, inject, provide, reactive, ref, watch, type InjectionKey } from 'vue'
import { useVueFlow, type Edge, type GraphNode, type Node } from '@vue-flow/core'
import { cloneDesign, newId } from '@shared/design'
import { CATALOG, defaultProps } from '@shared/sim/catalog'
import type { ComponentKind, Design, DesignEdge, PriceEntry, Props, SimSettings, TrafficConfig } from '@shared/sim/types'
import { writeJson } from '@/lib/storage'

export interface NodeData {
  kind: ComponentKind
  label: string
  props: Props
}
export interface EdgeData {
  fanout?: number
  only?: 'read' | 'write'
}

export const GRID = 24
const HISTORY_LIMIT = 120

let flowCounter = 0

function toFlowNode(n: Design['nodes'][number]): Node<NodeData> {
  return { id: n.id, type: 'sys', position: { ...n.position }, data: { kind: n.kind, label: n.label, props: { ...n.props } } }
}
function toFlowEdge(e: DesignEdge): Edge<EdgeData> {
  return { id: e.id, source: e.source, target: e.target, type: 'flow', data: { fanout: e.fanout, only: e.only } }
}

export function createEditor(opts: { initial: Design; storageKey: string | null; readOnly: boolean }) {
  const flowId = `flow-${++flowCounter}`
  const flow = useVueFlow(flowId)
  const readOnly = ref(opts.readOnly)

  const meta = reactive({
    name: opts.initial.name,
    traffic: { ...opts.initial.traffic } as TrafficConfig,
    settings: { ...opts.initial.settings } as SimSettings,
    prices: cloneDesign(opts.initial.prices ?? {}) as NonNullable<Design['prices']>,
  })

  function toDesign(): Design {
    const d: Design = {
      version: 1,
      name: meta.name,
      nodes: flow.nodes.value.map((n) => {
        const data = n.data as NodeData
        return { id: n.id, kind: data.kind, label: data.label, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, props: { ...data.props } }
      }),
      edges: flow.edges.value.map((e) => {
        const data = (e.data ?? {}) as EdgeData
        const out: DesignEdge = { id: e.id, source: e.source, target: e.target }
        if (data.fanout && data.fanout !== 1) out.fanout = data.fanout
        if (data.only) out.only = data.only
        return out
      }),
      traffic: { ...meta.traffic },
      settings: { ...meta.settings },
    }
    const prices = Object.fromEntries(Object.entries(meta.prices).filter(([, v]) => v && Object.keys(v).length > 0)) as Design['prices']
    if (prices && Object.keys(prices).length) d.prices = cloneDesign(prices)
    return d
  }

  /** Everything that matters for the simulation (no positions or labels). */
  const simSignature = computed(() => {
    const d = toDesign()
    return JSON.stringify([d.nodes.map((n) => [n.id, n.kind, n.props]), d.edges, d.traffic, d.settings, d.prices ?? null])
  })
  const fullSignature = computed(() => JSON.stringify(toDesign()))

  // ---- history -----------------------------------------------------------
  const past = ref<string[]>([])
  const future = ref<string[]>([])
  let current = ''
  let restoring = false

  function apply(d: Design) {
    restoring = true
    meta.name = d.name
    meta.traffic = { ...d.traffic }
    meta.settings = { ...d.settings }
    meta.prices = cloneDesign(d.prices ?? {})
    flow.setNodes(d.nodes.map(toFlowNode))
    flow.setEdges(d.edges.map(toFlowEdge))
    current = JSON.stringify(d)
    queueMicrotask(() => (restoring = false))
  }

  function load(d: Design, resetHistory = true) {
    if (!resetHistory && current) {
      past.value = [...past.value.slice(-HISTORY_LIMIT), current]
      future.value = []
    }
    apply(d)
    if (resetHistory) {
      past.value = []
      future.value = []
    }
    persist(current)
  }

  function persist(json: string) {
    if (opts.storageKey && !readOnly.value) writeJson(opts.storageKey, JSON.parse(json))
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  function scheduleSnapshot() {
    if (restoring) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      if (flow.nodes.value.some((n) => n.dragging)) return
      const sig = fullSignature.value
      if (sig === current) return
      past.value = [...past.value.slice(-HISTORY_LIMIT), current]
      future.value = []
      current = sig
      persist(sig)
    }, 250)
  }
  watch(fullSignature, scheduleSnapshot)
  // A drag that pauses (>250 ms) before release leaves no later change to save; snapshot on drop.
  flow.onNodeDragStop(scheduleSnapshot)

  function undo() {
    const prev = past.value[past.value.length - 1]
    if (!prev) return
    past.value = past.value.slice(0, -1)
    future.value = [...future.value, current]
    apply(JSON.parse(prev))
  }
  function redo() {
    const next = future.value[future.value.length - 1]
    if (!next) return
    future.value = future.value.slice(0, -1)
    past.value = [...past.value, current]
    apply(JSON.parse(next))
  }
  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)

  // ---- mutations -----------------------------------------------------------
  function snap(v: number) {
    return Math.round(v / GRID) * GRID
  }

  function uniqueLabel(kind: ComponentKind) {
    const base = CATALOG[kind].name
    const taken = new Set(flow.nodes.value.map((n) => (n.data as NodeData).label))
    if (!taken.has(base)) return base
    for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`
  }

  function addNode(kind: ComponentKind, pos: { x: number; y: number }) {
    if (readOnly.value) return
    const id = newId()
    flow.addNodes([{ id, type: 'sys', position: { x: snap(pos.x), y: snap(pos.y) }, data: { kind, label: uniqueLabel(kind), props: defaultProps(kind) } }])
    flow.nodes.value.forEach((n) => (n.selected = n.id === id))
    flow.edges.value.forEach((e) => (e.selected = false))
    return id
  }

  function connect(source: string, target: string) {
    if (readOnly.value || source === target) return
    if (flow.edges.value.some((e) => e.source === source && e.target === target)) return
    let id = `e-${source}-${target}`
    if (flow.edges.value.some((e) => e.id === id)) id = `${id}-${newId('x')}`
    flow.addEdges([{ id, source, target, type: 'flow', data: {} }])
  }

  function removeSelected() {
    if (readOnly.value) return
    const nodes = flow.getSelectedNodes.value
    const edges = flow.getSelectedEdges.value
    if (edges.length) flow.removeEdges(edges.map((e) => e.id))
    if (nodes.length) flow.removeNodes(nodes.map((n) => n.id), true)
  }

  // in-memory clipboard for copy / paste / duplicate
  let clipboard: { nodes: Design['nodes']; edges: DesignEdge[] } | null = null
  function copySelected() {
    const ids = new Set(flow.getSelectedNodes.value.map((n) => n.id))
    if (!ids.size) return false
    const d = toDesign()
    clipboard = { nodes: d.nodes.filter((n) => ids.has(n.id)), edges: d.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) }
    return true
  }
  function paste(offset = GRID * 2) {
    if (readOnly.value || !clipboard) return
    const map = new Map<string, string>()
    const nodes: Node<NodeData>[] = clipboard.nodes.map((n) => {
      const id = newId()
      map.set(n.id, id)
      return { id, type: 'sys', position: { x: n.position.x + offset, y: n.position.y + offset }, data: { kind: n.kind, label: n.label, props: { ...n.props } }, selected: true }
    })
    const edges: Edge<EdgeData>[] = clipboard.edges.map((e) => ({ id: `e-${map.get(e.source)}-${map.get(e.target)}`, source: map.get(e.source)!, target: map.get(e.target)!, type: 'flow', data: { fanout: e.fanout, only: e.only } }))
    flow.nodes.value.forEach((n) => (n.selected = false))
    flow.addNodes(nodes)
    flow.addEdges(edges)
    // next paste lands further along
    clipboard = { nodes: clipboard.nodes.map((n) => ({ ...n, position: { x: n.position.x + offset, y: n.position.y + offset } })), edges: clipboard.edges }
  }
  function duplicateSelected() {
    if (copySelected()) paste()
  }

  function selectAll() {
    flow.nodes.value.forEach((n) => (n.selected = true))
  }
  function clearSelection() {
    flow.nodes.value.forEach((n) => (n.selected = false))
    flow.edges.value.forEach((e) => (e.selected = false))
  }

  function nodeById(id: string): GraphNode<NodeData> | undefined {
    return flow.findNode(id) as GraphNode<NodeData> | undefined
  }

  function setPrice(kind: ComponentKind, key: keyof PriceEntry, value: number | null) {
    const entry = { ...(meta.prices[kind] ?? {}) }
    if (value === null) delete entry[key]
    else entry[key] = value
    meta.prices = { ...meta.prices, [kind]: entry }
  }

  /** Total baseline rps over all clients; setting it scales each client proportionally. */
  const totalRps = computed({
    get: () => flow.nodes.value.filter((n) => (n.data as NodeData).kind === 'client').reduce((a, n) => a + Number((n.data as NodeData).props.rps ?? 0), 0),
    set: (v: number) => {
      const clients = flow.nodes.value.filter((n) => (n.data as NodeData).kind === 'client')
      const total = clients.reduce((a, n) => a + Number((n.data as NodeData).props.rps ?? 0), 0)
      for (const c of clients) {
        const d = c.data as NodeData
        d.props.rps = Math.max(0, Math.round(total > 0 ? (Number(d.props.rps) / total) * v : v / clients.length))
      }
    },
  })

  apply(opts.initial)
  persist(current)

  return {
    flowId,
    flow,
    meta,
    readOnly,
    toDesign,
    load,
    simSignature,
    fullSignature,
    undo,
    redo,
    canUndo,
    canRedo,
    addNode,
    connect,
    removeSelected,
    copySelected,
    paste,
    duplicateSelected,
    selectAll,
    clearSelection,
    nodeById,
    setPrice,
    totalRps,
  }
}

export type Editor = ReturnType<typeof createEditor>
const EDITOR: InjectionKey<Editor> = Symbol('editor')

export function provideEditor(e: Editor) {
  provide(EDITOR, e)
}
export function useEditor(): Editor {
  const e = inject(EDITOR)
  if (!e) throw new Error('useEditor() outside an editor')
  return e
}
