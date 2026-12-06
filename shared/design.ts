// Design helpers: creating, validating and normalising designs (used by the editor, import and the Worker).

import { CATALOG, KINDS, defaultProps } from './sim/catalog'
import type { ComponentKind, Design, DesignEdge, DesignNode, Props, TrafficPattern } from './sim/types'

export const MAX_DESIGN_BYTES = 256 * 1024
export const MAX_NODES = 200
export const MAX_EDGES = 600

export function emptyDesign(name = 'Untitled design'): Design {
  return {
    version: 1,
    name,
    nodes: [],
    edges: [],
    traffic: { pattern: 'steady', spikeMultiplier: 4, durationSec: 120 },
    settings: { timeoutMs: 3000, seed: 42 },
  }
}

let counter = 0
export function newId(prefix = 'n'): string {
  counter = (counter + 1) % 1e6
  return `${prefix}${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 6)}${counter.toString(36)}`
}

export function makeNode(kind: ComponentKind, x: number, y: number, props: Props = {}, label?: string, id?: string): DesignNode {
  return { id: id ?? newId(), kind, label: label ?? CATALOG[kind].name, position: { x, y }, props: { ...defaultProps(kind), ...props } }
}

export function makeEdge(source: string, target: string, fanout?: number, only?: 'read' | 'write', id?: string): DesignEdge {
  const e: DesignEdge = { id: id ?? `e-${source}-${target}`, source, target }
  if (fanout && fanout !== 1) e.fanout = fanout
  if (only) e.only = only
  return e
}

const PATTERNS: TrafficPattern[] = ['steady', 'spike', 'daily', 'ramp']
const MAX_EDGE_ID_LENGTH = 96

function str(v: unknown, max: number, fallback: string): string {
  return typeof v === 'string' ? v.slice(0, max) : fallback
}
function fin(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback
}

export class DesignError extends Error {}

/**
 * Validates untrusted JSON and returns a clean Design (unknown props dropped, numbers clamped).
 * Throws DesignError with a readable message.
 */
export function normaliseDesign(raw: unknown): Design {
  if (!raw || typeof raw !== 'object') throw new DesignError('Not a design file')
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.nodes) || !Array.isArray(r.edges)) throw new DesignError('A design needs "nodes" and "edges" arrays')
  if (r.nodes.length > MAX_NODES) throw new DesignError(`Too many components (max ${MAX_NODES})`)
  if (r.edges.length > MAX_EDGES) throw new DesignError(`Too many connections (max ${MAX_EDGES})`)
  const base = emptyDesign()
  const ids = new Set<string>()
  const nodes: DesignNode[] = []
  for (const n of r.nodes as Record<string, unknown>[]) {
    if (!n || typeof n !== 'object') continue
    const kind = n.kind as ComponentKind
    if (!KINDS.includes(kind)) throw new DesignError(`Unknown component kind: ${String(n.kind).slice(0, 40)}`)
    const id = str(n.id, 64, '')
    if (!id || ids.has(id)) throw new DesignError('Every component needs a unique id')
    ids.add(id)
    const pos = (n.position ?? {}) as Record<string, unknown>
    const props: Props = defaultProps(kind)
    const inProps = (n.props ?? {}) as Record<string, unknown>
    for (const key of Object.keys(props)) {
      const def = props[key]
      const v = inProps[key]
      if (v === undefined) continue
      if (typeof def === 'number') props[key] = fin(v, -1e12, 1e12, def)
      else if (typeof def === 'boolean') props[key] = !!v
      else props[key] = str(v, 40, def)
    }
    nodes.push({
      id,
      kind,
      label: str(n.label, 60, CATALOG[kind].name),
      position: { x: fin(pos.x, -1e6, 1e6, 0), y: fin(pos.y, -1e6, 1e6, 0) },
      props,
    })
  }
  const edges: DesignEdge[] = []
  const edgeIds = new Set<string>()
  for (const e of r.edges as Record<string, unknown>[]) {
    if (!e || typeof e !== 'object') continue
    const source = str(e.source, 64, '')
    const target = str(e.target, 64, '')
    if (!ids.has(source) || !ids.has(target) || source === target) continue
    const baseId = (str(e.id, MAX_EDGE_ID_LENGTH, '') || `e-${source}-${target}`).slice(0, MAX_EDGE_ID_LENGTH)
    let id = baseId
    for (let n = edgeIds.size; edgeIds.has(id); n++) {
      const suffix = `-${n}`
      id = `${baseId.slice(0, MAX_EDGE_ID_LENGTH - suffix.length)}${suffix}`
    }
    edgeIds.add(id)
    const edge: DesignEdge = { id, source, target }
    const fanout = fin(e.fanout, 0.01, 10000, 1)
    if (fanout !== 1) edge.fanout = fanout
    if (e.only === 'read' || e.only === 'write') edge.only = e.only
    edges.push(edge)
  }
  const t = (r.traffic ?? {}) as Record<string, unknown>
  const s = (r.settings ?? {}) as Record<string, unknown>
  const design: Design = {
    version: 1,
    name: str(r.name, 80, base.name) || base.name,
    nodes,
    edges,
    traffic: {
      pattern: PATTERNS.includes(t.pattern as TrafficPattern) ? (t.pattern as TrafficPattern) : base.traffic.pattern,
      spikeMultiplier: fin(t.spikeMultiplier, 1, 50, base.traffic.spikeMultiplier),
      durationSec: fin(t.durationSec, 20, 3600, base.traffic.durationSec),
    },
    settings: {
      timeoutMs: fin(s.timeoutMs, 50, 60000, base.settings.timeoutMs),
      seed: Math.round(fin(s.seed, 0, 2 ** 31, base.settings.seed)),
    },
  }
  if (r.prices && typeof r.prices === 'object') {
    const prices: NonNullable<Design['prices']> = {}
    for (const [k, v] of Object.entries(r.prices as Record<string, unknown>)) {
      if (!KINDS.includes(k as ComponentKind) || !v || typeof v !== 'object') continue
      const pv = v as Record<string, unknown>
      const entry: { unit?: number; perMillion?: number } = {}
      if (pv.unit !== undefined) entry.unit = fin(pv.unit, 0, 1e6, 0)
      if (pv.perMillion !== undefined) entry.perMillion = fin(pv.perMillion, 0, 1e6, 0)
      prices[k as ComponentKind] = entry
    }
    design.prices = prices
  }
  return design
}

/** Deep copy via JSON (designs are plain data). */
export function cloneDesign<T>(d: T): T {
  return JSON.parse(JSON.stringify(d)) as T
}
