// The simulation engine. Pure TypeScript, no DOM, deterministic for a given design + seed.
//
// Every tick (dt simulated seconds) runs two passes over the graph:
//
// 1. A fluid pass, in topological order. Request rates (reads / writes, plus queued messages)
//    flow from clients along the edges. Each component is an M/M/c station with a capacity;
//    it gets a utilisation, a mean queueing delay (Sakasegawa), a fluid backlog when arrivals
//    exceed capacity, and a failure fraction (timeouts once the backlog is longer than the
//    client timeout, rate-limit rejections, injected third-party errors). Caches and CDNs
//    short-circuit reads, read replicas split reads, queues buffer writes and are drained by
//    consumers at their own capacity, and autoscalers add instances after a boot delay.
//    End-to-end success / throttle probabilities are folded up the call tree analytically.
//
// 2. A Monte Carlo pass: a few hundred synthetic requests walk the same call tree using the
//    rates from pass 1, sampling log-normal service times and exponential queue waits. Their
//    sum gives end-to-end p50 / p95 / p99, and per-node time in the slowest 1% says what
//    drives the tail.

import { CALLER_KINDS, LEAF_KINDS, ROUTER_KINDS } from './catalog'
import { nodeMonthlyCost, priceTable } from './cost'
import { lognormal, lognormalSigma, meanWait, probWait, probWaitExceeds, serversFor } from './queueing'
import { createRng, type Rng } from './rng'
import { trafficMultiplier } from './traffic'
import type { ComponentKind, Design, DesignNode, EdgeStats, NodeStats, NodeStatus, PriceTable, TickResult } from './types'

const R = 0 // read class index
const W = 1 // write class index

const SAMPLES_PER_TICK = 240
const WINDOW_TICKS = 5
const MAX_DEPTH = 24

interface Target {
  idx: number
  edgeId: string
  fanout: number
  /** Static weight multiplier (IP-hash skew). */
  skew: number
  /** Which request classes this edge carries: 0 both, 1 reads only, 2 writes only. */
  only: 0 | 1 | 2
}

function accepts(t: Target, cls: number): boolean {
  return t.only === 0 || (t.only === 1 && cls === R) || (t.only === 2 && cls === W)
}

/** Weights restricted to the targets that accept this class, renormalised (all zero if none do). */
function classWeights(targets: Target[], base: number[] | null, cls: number): number[] {
  const w = targets.map((t, i) => (accepts(t, cls) ? (base ? base[i] : 1) : 0))
  const sum = w.reduce((a, b) => a + b, 0)
  return sum > 0 ? w.map((x) => x / sum) : w
}

type GroupKind = 'split' | 'cache' | 'async' | 'call'

interface Group {
  kind: GroupKind
  targetKind: ComponentKind | null
  targets: Target[]
  reads: boolean
  writes: boolean
}

interface Pool {
  backlog: number
}

interface LatencyParam {
  p50: number
  sigma: number
}

interface RT {
  node: DesignNode
  idx: number
  kind: ComponentKind
  groups: Group[]
  /** Queue consumers (queue nodes only). */
  consumers: Target[]
  instances: number
  pending: number[]
  belowSince: number | null
  pools: { main: Pool; read: Pool; write: Pool }
  // ---- per tick ----
  inR: number
  inW: number
  /** Messages pulled from a queue (processed as writes). */
  inA: number
  fail: [number, number]
  throttle: [number, number]
  /** Conditional mean wait (s) given a request waits, probability of waiting, deterministic backlog wait (s). */
  condWait: [number, number]
  pWait: [number, number]
  backlogWait: [number, number]
  lat: [LatencyParam, LatencyParam]
  /** Effective hit rate (cache/CDN) this tick. */
  hit: number
  /** Queue only: fraction of publishes rejected; backlog; drain rate; lag. */
  publishFail: number
  qBacklog: number
  drain: number
  lag: number
  /** Split weights for this tick (router nodes), aligned with groups[0].targets. */
  weights: number[]
  /** End-to-end failure of the work this node does (used for worker retries), from the last tick. */
  e2eFail: number
  load: number
  readLoad: number
  writeLoad: number
  capacity: number
  stats: NodeStats
}

function num(n: DesignNode, key: string, fallback = 0): number {
  const v = Number(n.props[key])
  return Number.isFinite(v) ? v : fallback
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

function emptyStats(): NodeStats {
  return {
    arrivalRps: 0,
    servedRps: 0,
    capacityRps: 0,
    load: 0,
    utilisation: 0,
    errorRate: 0,
    throttledRate: 0,
    queueMs: 0,
    backlog: 0,
    instances: 0,
    pendingInstances: 0,
    status: 'idle',
    costMonthly: 0,
  }
}

/** Result of running a pool (one M/M/c station) for one tick. */
interface PoolResult {
  failFrac: number
  condWait: number
  pWait: number
  backlogWait: number
  load: number
}

/**
 * Runs one M/M/c pool for dt seconds.
 * Steady-state wait from Sakasegawa when ρ < 1, plus a fluid backlog that grows by (λ − μ)·dt when
 * ρ > 1. The backlog is capped at what can be served within the timeout; the excess times out.
 */
function runPool(pool: Pool, lambda: number, capacity: number, servers: number, serviceSec: number, dt: number, timeoutSec: number): PoolResult {
  if (lambda <= 0) {
    pool.backlog = Math.max(0, pool.backlog - capacity * dt)
    return { failFrac: 0, condWait: 0, pWait: 0, backlogWait: capacity > 0 ? pool.backlog / capacity : 0, load: 0 }
  }
  if (capacity <= 0) return { failFrac: 1, condWait: 0, pWait: 0, backlogWait: 0, load: Infinity }
  const rho = lambda / capacity
  let backlog = Math.max(0, pool.backlog + (lambda - capacity) * dt)
  const maxBacklog = capacity * timeoutSec
  const dropped = Math.max(0, backlog - maxBacklog)
  backlog = Math.min(backlog, maxBacklog)
  pool.backlog = backlog
  const backlogWait = backlog / capacity
  const steady = Math.min(rho, 0.97)
  const pW = probWait(steady, servers)
  const wq = meanWait(steady, servers, serviceSec)
  const condWait = pW > 0 ? wq / pW : 0
  const dropFrac = dropped / (lambda * dt)
  // requests that would wait past the timeout in steady state (only matters very close to ρ = 1)
  const exceed = rho < 1 ? probWaitExceeds(rho, servers, serviceSec, Math.max(0, timeoutSec - backlogWait)) : 0
  const failFrac = clamp(dropFrac + (1 - dropFrac) * exceed, 0, 1)
  return { failFrac, condWait, pWait: pW, backlogWait, load: rho }
}

function latencyFor(n: DesignNode): [LatencyParam, LatencyParam] {
  const lp = (p50: number, p99: number): LatencyParam => ({ p50: Math.max(0.01, p50), sigma: lognormalSigma(Math.max(0.01, p50), Math.max(p50 * 1.05, p99)) })
  switch (n.kind) {
    case 'client':
      return [lp(0.01, 0.011), lp(0.01, 0.011)]
    case 'dns': {
      const l = num(n, 'latencyMs', 1)
      return [lp(l, l * 2), lp(l, l * 2)]
    }
    case 'cdn':
    case 'loadBalancer':
    case 'apiGateway': {
      const l = num(n, 'latencyMs', 1)
      return [lp(l, l * 3), lp(l, l * 3)]
    }
    case 'service':
    case 'worker':
    case 'search': {
      const p = lp(num(n, 'p50Ms', 20), num(n, 'p99Ms', 80))
      return [p, p]
    }
    case 'cache': {
      const l = num(n, 'latencyMs', 1)
      return [lp(l, l * 4), lp(l, l * 4)]
    }
    case 'database': {
      const f = n.props.engine === 'nosql' ? 4 : 5
      return [lp(num(n, 'readMs', 4), num(n, 'readMs', 4) * f), lp(num(n, 'writeMs', 9), num(n, 'writeMs', 9) * f)]
    }
    case 'queue': {
      const l = num(n, 'latencyMs', 4)
      return [lp(l, l * 3), lp(l, l * 3)]
    }
    case 'objectStorage': {
      const p = lp(num(n, 'latencyMs', 30), num(n, 'p99Ms', 150))
      return [p, p]
    }
    case 'externalApi': {
      const p = lp(num(n, 'latencyMs', 120), num(n, 'p99Ms', 700))
      return [p, p]
    }
  }
}

/** Mean of a log-normal distribution with this median and sigma, in seconds. */
function meanSec(l: LatencyParam): number {
  return (l.p50 * Math.exp((l.sigma * l.sigma) / 2)) / 1000
}

function hasAutoscale(n: DesignNode) {
  return (n.kind === 'service' || n.kind === 'worker') && !!n.props.autoscale
}

function initialInstances(n: DesignNode): number {
  if (n.kind !== 'service' && n.kind !== 'worker' && n.kind !== 'loadBalancer' && n.kind !== 'apiGateway') return 1
  const base = Math.max(1, Math.round(num(n, 'instances', 1)))
  if (!hasAutoscale(n)) return base
  const lo = Math.max(1, Math.round(num(n, 'minInstances', 1)))
  const hi = Math.max(lo, Math.round(num(n, 'maxInstances', lo)))
  return clamp(base, lo, hi)
}

/** Which request classes a caller sends to a dependency of this kind. */
function classesFor(kind: ComponentKind): { reads: boolean; writes: boolean } {
  switch (kind) {
    case 'cache':
    case 'search':
      return { reads: true, writes: false }
    case 'queue':
      return { reads: false, writes: true }
    default:
      return { reads: true, writes: true }
  }
}

export interface Graph {
  order: number[]
  backEdges: Set<string>
  reachable: Set<number>
}

/** Topological order by DFS from the clients (then everything else); back edges are dropped. */
export function analyseGraph(design: Design): Graph {
  const index = new Map(design.nodes.map((n, i) => [n.id, i]))
  const adj: { to: number; id: string }[][] = design.nodes.map(() => [])
  for (const e of design.edges) {
    const s = index.get(e.source)
    const t = index.get(e.target)
    if (s === undefined || t === undefined || s === t) continue
    adj[s].push({ to: t, id: e.id })
  }
  const state = new Uint8Array(design.nodes.length) // 0 new, 1 on stack, 2 done
  const post: number[] = []
  const backEdges = new Set<string>()
  const reachable = new Set<number>()
  const visit = (start: number, mark: boolean) => {
    // iterative DFS to survive large graphs
    const stack: { v: number; i: number }[] = [{ v: start, i: 0 }]
    state[start] = 1
    if (mark) reachable.add(start)
    while (stack.length) {
      const top = stack[stack.length - 1]
      if (top.i < adj[top.v].length) {
        const { to, id } = adj[top.v][top.i++]
        if (state[to] === 1) backEdges.add(id)
        else if (state[to] === 0) {
          state[to] = 1
          if (mark) reachable.add(to)
          stack.push({ v: to, i: 0 })
        } else if (mark) reachable.add(to)
      } else {
        state[top.v] = 2
        post.push(top.v)
        stack.pop()
      }
    }
  }
  design.nodes.forEach((n, i) => {
    if (n.kind === 'client' && state[i] === 0) visit(i, true)
  })
  // reachability for already-finished nodes reached from clients is handled above; mark descendants
  const markFrom = (s: number) => {
    const st = [s]
    while (st.length) {
      const v = st.pop()!
      for (const { to, id } of adj[v]) {
        if (backEdges.has(id) || reachable.has(to)) continue
        reachable.add(to)
        st.push(to)
      }
    }
  }
  design.nodes.forEach((n, i) => n.kind === 'client' && markFrom(i))
  design.nodes.forEach((_, i) => {
    if (state[i] === 0) visit(i, false)
  })
  return { order: post.reverse(), backEdges, reachable }
}

export interface ComponentOutage {
  nodeId: string
  startSec: number
  durationSec: number
}

export interface SimOptions {
  dt?: number
  seed?: number
  samplesPerTick?: number
  /** Keep every sampled latency (for whole-run summaries). Off for live runs to bound memory. */
  recordSamples?: boolean
  /** Independent arrival stream for paired experiments whose latency paths may diverge. */
  trafficSeed?: number
  outage?: ComponentOutage
}

/** A per-sample record kept for the latency window. */
interface SampleWindow {
  latencies: Float64Array
  contrib: Float64Array // samples × nodes
  count: number
}

export class Simulation {
  readonly design: Design
  readonly dt: number
  readonly graph: Graph
  t = 0
  private rts: RT[]
  private rng: Rng
  private trafficRng: Rng
  private outage?: ComponentOutage
  private offlineNodeId: string | undefined
  private prices: PriceTable
  private timeoutSec: number
  private samples: number
  private record: boolean
  private window: SampleWindow[] = []
  private edgeRps = new Map<string, number>()
  private asyncEdges = new Set<string>()
  /** Every successful sampled latency so far (for run summaries). */
  readonly allLatencies: number[] = []
  /** Accumulated per-node time in each tick's slowest samples, for whole-run attribution. */
  readonly tailContrib: Float64Array

  constructor(design: Design, opts: SimOptions = {}) {
    this.design = design
    this.dt = opts.dt ?? 1
    this.rng = createRng(opts.seed ?? design.settings.seed ?? 1)
    this.trafficRng = opts.trafficSeed === undefined ? this.rng : createRng(opts.trafficSeed)
    this.outage = opts.outage
    this.samples = opts.samplesPerTick ?? SAMPLES_PER_TICK
    this.record = !!opts.recordSamples
    this.prices = priceTable(design)
    this.timeoutSec = Math.max(0.05, (design.settings.timeoutMs ?? 3000) / 1000)
    this.graph = analyseGraph(design)
    const index = new Map(design.nodes.map((n, i) => [n.id, i]))
    this.tailContrib = new Float64Array(design.nodes.length)

    this.rts = design.nodes.map((node, idx) => ({
      node,
      idx,
      kind: node.kind,
      groups: [],
      consumers: [],
      instances: initialInstances(node),
      pending: [],
      belowSince: null,
      pools: { main: { backlog: 0 }, read: { backlog: 0 }, write: { backlog: 0 } },
      inR: 0,
      inW: 0,
      inA: 0,
      fail: [0, 0],
      throttle: [0, 0],
      condWait: [0, 0],
      pWait: [0, 0],
      backlogWait: [0, 0],
      lat: latencyFor(node),
      hit: node.kind === 'cache' || node.kind === 'cdn' ? clamp(num(node, 'hitRate', 0.8), 0, 1) : 0,
      publishFail: 0,
      qBacklog: 0,
      drain: 0,
      lag: 0,
      weights: [],
      e2eFail: 0,
      load: 0,
      readLoad: 0,
      writeLoad: 0,
      capacity: 0,
      stats: emptyStats(),
    }))

    // Build routing groups from the edges.
    for (const rt of this.rts) {
      const outs: Target[] = []
      for (const e of design.edges) {
        if (e.source !== rt.node.id || this.graph.backEdges.has(e.id)) continue
        const t = index.get(e.target)
        if (t === undefined || t === rt.idx) continue
        outs.push({ idx: t, edgeId: e.id, fanout: clamp(Number(e.fanout ?? 1) || 1, 0.01, 10000), skew: 1, only: e.only === 'read' ? 1 : e.only === 'write' ? 2 : 0 })
      }
      if (rt.kind === 'queue') {
        rt.consumers = outs
        outs.forEach((o) => this.asyncEdges.add(o.edgeId))
        continue
      }
      if (LEAF_KINDS.has(rt.kind) || outs.length === 0) continue
      if (ROUTER_KINDS.has(rt.kind) || rt.kind === 'cache') {
        if (rt.kind === 'loadBalancer' && rt.node.props.algorithm === 'ip_hash') {
          // sticky hashing: a few heavy clients make the split uneven (deterministic per target)
          outs.forEach((o) => (o.skew = 0.6 + 0.8 * hashString(rt.node.id + ':' + o.edgeId)))
        }
        rt.groups.push({ kind: 'split', targetKind: null, targets: outs, reads: true, writes: true })
        continue
      }
      if (CALLER_KINDS.has(rt.kind)) {
        const byKind = new Map<ComponentKind, Target[]>()
        for (const o of outs) {
          const k = this.rts[o.idx].kind
          if (!byKind.has(k)) byKind.set(k, [])
          byKind.get(k)!.push(o)
        }
        // caches first (they short-circuit reads), then synchronous calls, then async publishes
        const caches = byKind.get('cache')
        if (caches) rt.groups.push({ kind: 'cache', targetKind: 'cache', targets: caches, reads: true, writes: false })
        for (const [k, targets] of byKind) {
          if (k === 'cache' || k === 'queue') continue
          rt.groups.push({ kind: 'call', targetKind: k, targets, ...classesFor(k) })
        }
        const queues = byKind.get('queue')
        if (queues) {
          rt.groups.push({ kind: 'async', targetKind: 'queue', targets: queues, reads: false, writes: true })
          queues.forEach((q) => this.asyncEdges.add(q.edgeId))
        }
      }
    }
  }

  /** Effective capacity (rps) of a node at its current size. */
  private capacityOf(rt: RT): number {
    if (rt.node.id === this.offlineNodeId) return 0
    const n = rt.node
    switch (rt.kind) {
      case 'client':
      case 'dns':
      case 'cdn':
        return Infinity
      case 'loadBalancer':
      case 'apiGateway':
      case 'service':
      case 'worker':
        return rt.instances * Math.max(0.001, num(n, 'capacityRps', 100))
      case 'cache':
      case 'search':
        return Math.max(1, num(n, 'nodes', 1)) * Math.max(1, num(n, 'capacityRps', 1000))
      case 'database': {
        const shards = Math.max(1, num(n, 'shards', 1))
        const reps = Math.max(0, num(n, 'replicas', 0))
        return shards * ((1 + reps) * num(n, 'readCapacity', 1000) + num(n, 'writeCapacity', 500)) // nominal, for display
      }
      case 'queue':
        return Math.max(1, num(n, 'throughput', 10000))
      case 'objectStorage':
        return Math.max(1, num(n, 'capacityRps', 5500))
      case 'externalApi':
        return Math.max(1, num(n, 'rateLimitRps', 1000))
    }
  }

  /** Split weights for a router's targets at this tick. */
  private splitWeights(rt: RT, g: Group): number[] {
    const algo = rt.kind === 'loadBalancer' ? String(rt.node.props.algorithm) : 'round_robin'
    let w: number[]
    if (algo === 'least_conn') {
      w = g.targets.map((t) => {
        const c = this.capacityOf(this.rts[t.idx])
        return Number.isFinite(c) ? c : 1
      })
    } else if (algo === 'random') {
      w = g.targets.map(() => 1 + 0.12 * this.rng.normal())
    } else {
      w = g.targets.map((t) => t.skew)
    }
    w = w.map((x) => Math.max(0.01, x))
    if (rt.kind === 'loadBalancer' && this.offlineNodeId) {
      // A health-checked load balancer skips the failed backend. Class weights can
      // still be zero when no healthy backend accepts that request class.
      w = w.map((weight, i) => this.rts[g.targets[i].idx].node.id === this.offlineNodeId ? 0 : weight)
    }
    const sum = w.reduce((a, b) => a + b, 0)
    return sum > 0 ? w.map((x) => x / sum) : w
  }

  /** Process one node: compute failures and waits for this tick from its arrivals. */
  private processNode(rt: RT) {
    const n = rt.node
    const dt = this.dt
    const T = this.timeoutSec
    const lamR = rt.inR
    const lamW = rt.inW + rt.inA
    const lam = lamR + lamW
    rt.fail = [0, 0]
    rt.throttle = [0, 0]
    rt.condWait = [0, 0]
    rt.pWait = [0, 0]
    rt.backlogWait = [0, 0]
    rt.readLoad = 0
    rt.writeLoad = 0
    rt.capacity = this.capacityOf(rt)
    if (rt.node.id === this.offlineNodeId) {
      rt.fail = [1, 1]
      rt.hit = 0
      rt.load = lam > 0 ? Infinity : 0
      if (rt.kind === 'queue') {
        rt.publishFail = 1
        rt.drain = 0
        rt.lag = rt.qBacklog > 0 ? Infinity : 0
      }
      return
    }

    const single = (lambda: number, capacity: number, serviceSec: number) => {
      const res = runPool(rt.pools.main, lambda, capacity, serversFor(capacity, serviceSec), serviceSec, dt, T)
      rt.fail = [res.failFrac, res.failFrac]
      rt.condWait = [res.condWait, res.condWait]
      rt.pWait = [res.pWait, res.pWait]
      rt.backlogWait = [res.backlogWait, res.backlogWait]
      rt.load = res.load
    }

    switch (rt.kind) {
      case 'client':
      case 'dns':
        rt.load = 0
        break
      case 'cdn':
        rt.load = 0
        rt.hit = clamp(num(n, 'hitRate', 0.8), 0, 1)
        break
      case 'loadBalancer':
      case 'service':
      case 'worker':
      case 'search':
      case 'objectStorage':
        single(lam, rt.capacity, meanSec(rt.lat[R]))
        break
      case 'apiGateway': {
        const limit = num(n, 'rateLimitRps', 0)
        const thr = limit > 0 && lam > limit ? 1 - limit / lam : 0
        single(lam * (1 - thr), rt.capacity, meanSec(rt.lat[R]))
        rt.throttle = [thr, thr]
        // pool failure applies to the requests that got past the limiter
        rt.fail = [rt.fail[R] * (1 - thr), rt.fail[W] * (1 - thr)]
        break
      }
      case 'cache': {
        single(lam, rt.capacity, meanSec(rt.lat[R]))
        // lookups that time out on an overloaded cache fall through to the store as misses
        rt.hit = clamp(num(n, 'hitRate', 0.8), 0, 1) * (1 - rt.fail[R])
        rt.fail = [0, rt.fail[W]]
        break
      }
      case 'database': {
        const shards = Math.max(1, Math.round(num(n, 'shards', 1)))
        const reps = Math.max(0, Math.round(num(n, 'replicas', 0)))
        const readCap = shards * Math.max(1, num(n, 'readCapacity', 1000))
        const writeCap = shards * Math.max(1, num(n, 'writeCapacity', 500))
        const sR = meanSec(rt.lat[R])
        const sW = meanSec(rt.lat[W])
        if (reps === 0) {
          // one pool per shard primary serving both: express the mix as an equivalent read rate
          const equiv = lamR + lamW * (readCap / writeCap)
          const s = equiv > 0 ? (lamR * sR + lamW * (readCap / writeCap) * sW) / equiv : sR
          const res = runPool(rt.pools.main, equiv, readCap, serversFor(readCap, s), s, dt, T)
          rt.fail = [res.failFrac, res.failFrac]
          rt.condWait = [res.condWait, res.condWait]
          rt.pWait = [res.pWait, res.pWait]
          rt.backlogWait = [res.backlogWait, res.backlogWait]
          rt.readLoad = lamR / readCap
          rt.writeLoad = lamW / writeCap
          rt.load = res.load
          rt.capacity = readCap
        } else {
          const rCap = readCap * reps
          const rr = runPool(rt.pools.read, lamR, rCap, serversFor(rCap, sR), sR, dt, T)
          const ww = runPool(rt.pools.write, lamW, writeCap, serversFor(writeCap, sW), sW, dt, T)
          rt.fail = [rr.failFrac, ww.failFrac]
          rt.condWait = [rr.condWait, ww.condWait]
          rt.pWait = [rr.pWait, ww.pWait]
          rt.backlogWait = [rr.backlogWait, ww.backlogWait]
          rt.readLoad = rr.load
          rt.writeLoad = ww.load
          rt.load = Math.max(rr.load, ww.load)
          rt.capacity = rCap + writeCap
        }
        break
      }
      case 'queue': {
        // Publishing: above max throughput, or when the buffer is full, publishes fail.
        const maxRate = Math.max(1, num(n, 'throughput', 10000))
        const accepted = Math.min(lam, maxRate)
        let fail = lam > 0 ? 1 - accepted / lam : 0
        const maxBacklog = Math.max(1, num(n, 'maxBacklog', 1e6))
        // consumer capacity: partitions limit how many consumer instances can work in parallel
        const slots = Math.max(1, Math.round(num(n, 'partitions', 12)))
        let totalInst = 0
        for (const c of rt.consumers) totalInst += this.rts[c.idx].instances
        const slotFactor = totalInst > slots ? slots / totalInst : 1
        const shares = rt.consumers.map((c) => {
          const crt = this.rts[c.idx]
          const cap = this.capacityOf(crt) * slotFactor
          // a service consumer only lends its spare capacity
          const spare = crt.kind === 'worker' ? cap : Math.max(0, cap - (crt.inR + crt.inW))
          return spare / Math.max(0.01, c.fanout)
        })
        const drainCap = shares.reduce((a, b) => a + b, 0)
        // messages failed by consumers last tick come back (at-least-once retries)
        const retry = rt.drain * rt.consumers.reduce((acc, c, i) => acc + (drainCap > 0 ? (shares[i] / drainCap) * this.rts[c.idx].e2eFail : 0), 0)
        let backlog = rt.qBacklog + (accepted + retry) * dt
        const drained = Math.min(backlog, drainCap * dt)
        backlog -= drained
        if (backlog > maxBacklog) {
          const overflow = backlog - maxBacklog
          backlog = maxBacklog
          fail = clamp(fail + (lam > 0 ? overflow / (lam * dt) : 0), 0, 1)
        }
        rt.qBacklog = backlog
        rt.drain = drained / dt
        rt.lag = rt.drain > 0 ? backlog / rt.drain : backlog > 0 ? Infinity : 0
        rt.publishFail = fail
        rt.fail = [fail, fail]
        rt.load = lam / maxRate
        rt.capacity = maxRate
        // hand messages to consumers in proportion to their capacity
        rt.consumers.forEach((c, i) => {
          const share = drainCap > 0 ? shares[i] / drainCap : 0
          const msgs = rt.drain * share * c.fanout
          this.rts[c.idx].inA += msgs
          this.edgeRps.set(c.edgeId, (this.edgeRps.get(c.edgeId) ?? 0) + msgs)
        })
        break
      }
      case 'externalApi': {
        const limit = Math.max(1, num(n, 'rateLimitRps', 1000))
        const thr = lam > limit ? 1 - limit / lam : 0
        const err = clamp(num(n, 'errorRate', 0), 0, 1)
        const f = 1 - (1 - thr) * (1 - err)
        rt.fail = [f, f]
        rt.load = lam / limit
        break
      }
    }
  }

  /** Forward successful flow from a processed node to its targets. */
  private forward(rt: RT) {
    const okR = rt.inR * (1 - rt.fail[R] - rt.throttle[R])
    const okW = (rt.inW + rt.inA) * (1 - rt.fail[W] - rt.throttle[W])
    const send = (t: Target, r: number, w: number) => {
      const target = this.rts[t.idx]
      target.inR += r * t.fanout
      target.inW += w * t.fanout
      this.edgeRps.set(t.edgeId, (this.edgeRps.get(t.edgeId) ?? 0) + (r + w) * t.fanout)
    }
    if (rt.kind === 'queue' || LEAF_KINDS.has(rt.kind)) return
    if (ROUTER_KINDS.has(rt.kind) || rt.kind === 'cache') {
      const g = rt.groups[0]
      if (!g) return
      rt.weights = this.splitWeights(rt, g)
      const passR = rt.kind === 'cdn' || rt.kind === 'cache' ? okR * (1 - rt.hit) : okR
      const wR = classWeights(g.targets, rt.weights, R)
      const wW = classWeights(g.targets, rt.weights, W)
      g.targets.forEach((t, i) => send(t, passR * wR[i], okW * wW[i]))
      return
    }
    // callers
    let reads = okR
    for (const g of rt.groups) {
      const wR = classWeights(g.targets, null, R)
      const wW = classWeights(g.targets, null, W)
      if (g.kind === 'cache') {
        let hit = 0
        g.targets.forEach((t, i) => {
          send(t, reads * wR[i], 0)
          hit += wR[i] * this.rts[t.idx].hit // last tick's effective hit rate
        })
        reads = reads * (1 - hit)
        continue
      }
      g.targets.forEach((t, i) => send(t, g.reads ? reads * wR[i] : 0, g.writes ? okW * wW[i] : 0))
    }
  }

  /** Probability that a request of this class entering node idx (and its sync subtree) succeeds / is throttled. */
  private outcome(idx: number, cls: number, memo: Map<number, [number, number]>, depth: number): [number, number] {
    const key = idx * 2 + cls
    const m = memo.get(key)
    if (m) return m
    const rt = this.rts[idx]
    let S = 1 - rt.fail[cls] - rt.throttle[cls]
    let Tr = rt.throttle[cls]
    if (depth > MAX_DEPTH || rt.kind === 'queue' || LEAF_KINDS.has(rt.kind)) {
      const r: [number, number] = [Math.max(0, S), Tr]
      memo.set(key, r)
      return r
    }
    const splitOutcome = (g: Group, weights: number[] | null): [number, number] => {
      let s = 0
      let t = 0
      const cw = classWeights(g.targets, weights, cls)
      g.targets.forEach((tg, i) => {
        const w = cw[i]
        if (w === 0) return
        const [cs, ct] = this.outcome(tg.idx, cls, memo, depth + 1)
        const k = Math.max(1, tg.fanout)
        s += w * Math.pow(cs, k)
        t += w * ct
      })
      return [s, t]
    }
    if (ROUTER_KINDS.has(rt.kind) || rt.kind === 'cache') {
      const g = rt.groups[0]
      if (!g) {
        // a router with nowhere to send traffic fails it; a lone cache acts as a key-value store
        if (rt.kind !== 'cache' && rt.kind !== 'cdn') S = 0
        else if (rt.kind === 'cdn' && cls === R) S *= rt.hit
        else if (rt.kind === 'cdn') S = 0
      } else {
        const [gs, gt] = splitOutcome(g, rt.weights.length === g.targets.length ? rt.weights : null)
        const h = (rt.kind === 'cdn' || rt.kind === 'cache') && cls === R ? rt.hit : 0
        Tr += S * (1 - h) * gt
        S *= h + (1 - h) * gs
      }
    } else {
      // caller: sequential dependencies
      let hit = 0
      let restS = 1
      let restT = 0
      for (const g of rt.groups) {
        if (cls === R && !g.reads) continue
        if (cls === W && !g.writes) continue
        if (!g.targets.some((t) => accepts(t, cls))) continue
        const cw = classWeights(g.targets, null, cls)
        if (g.kind === 'cache') {
          hit = g.targets.reduce((a, t, i) => a + this.rts[t.idx].hit * cw[i], 0)
          continue
        }
        if (g.kind === 'async') {
          const s = g.targets.reduce((a, t, i) => a + (1 - this.rts[t.idx].publishFail) * cw[i], 0)
          restS *= s
          continue
        }
        const [gs, gt] = splitOutcome(g, null)
        restT += restS * gt
        restS *= gs
      }
      Tr += S * (1 - hit) * restT
      S *= hit + (1 - hit) * restS
    }
    const r: [number, number] = [clamp(S, 0, 1), clamp(Tr, 0, 1)]
    memo.set(key, r)
    return r
  }

  /** Samples one request through node idx. Returns latency in ms, or -1 if it failed. */
  private sample(idx: number, cls: number, contrib: Float64Array, depth: number): { ms: number; edge: boolean } {
    const rt = this.rts[idx]
    const rng = this.rng
    const u = rng.next()
    if (u < rt.fail[cls] + rt.throttle[cls]) return { ms: -1, edge: false }
    const l = rt.lat[cls]
    let ms = rt.kind === 'client' ? 0 : lognormal(l.p50, l.sigma, rng.normal())
    if (rt.pWait[cls] > 0 && rng.next() < rt.pWait[cls]) ms += -Math.log(1 - rng.next()) * rt.condWait[cls] * 1000
    ms += rt.backlogWait[cls] * 1000
    contrib[idx] += ms
    if (depth > MAX_DEPTH || rt.kind === 'queue' || LEAF_KINDS.has(rt.kind)) return { ms, edge: false }

    const viaTarget = (t: Target): { ms: number; edge: boolean } => {
      // fan-out calls run in parallel: the slowest of k decides (sample up to 4)
      const k = Math.min(4, Math.max(1, Math.round(t.fanout)))
      let worst = 0
      let edge = false
      for (let i = 0; i < k; i++) {
        const r = this.sample(t.idx, cls, contrib, depth + 1)
        if (r.ms < 0) return r
        if (r.ms > worst) worst = r.ms
        edge = r.edge
      }
      return { ms: worst, edge }
    }
    const pick = (g: Group, weights: number[] | null): Target | null => {
      const cw = classWeights(g.targets, weights, cls)
      let x = rng.next()
      let last: Target | null = null
      for (let i = 0; i < g.targets.length; i++) {
        if (cw[i] === 0) continue
        last = g.targets[i]
        x -= cw[i]
        if (x <= 0) return g.targets[i]
      }
      return last
    }

    if (ROUTER_KINDS.has(rt.kind) || rt.kind === 'cache') {
      if ((rt.kind === 'cdn' || rt.kind === 'cache') && cls === R && rng.next() < rt.hit) return { ms, edge: rt.kind === 'cdn' }
      const g = rt.groups[0]
      if (!g) return rt.kind === 'cache' ? { ms, edge: false } : { ms: -1, edge: false }
      const target = pick(g, rt.weights.length === g.targets.length ? rt.weights : null)
      if (!target) return { ms: -1, edge: false }
      const r = viaTarget(target)
      if (r.ms < 0) return r
      let total = ms + r.ms
      if (rt.kind === 'client') {
        // network round trip: short to a CDN edge, longer (and region-dependent) to the origin
        const base = Math.max(0, num(rt.node, 'networkMs', 40))
        const regions = Math.max(1, num(rt.node, 'regions', 1))
        const rtt = r.edge ? Math.max(4, base * 0.35) : base * (1 + 0.5 * (regions - 1))
        const net = rtt * Math.exp(0.25 * rng.normal())
        contrib[idx] += net
        total += net
      }
      return { ms: total, edge: r.edge }
    }
    // caller
    let readsDone = false
    let total = ms
    for (const g of rt.groups) {
      if (cls === R && (!g.reads || readsDone)) continue
      if (cls === W && !g.writes) continue
      const t = pick(g, null)
      if (!t) continue
      if (g.kind === 'cache') {
        const r = this.sample(t.idx, R, contrib, depth + 1)
        if (r.ms >= 0) total += r.ms
        if (r.ms >= 0 && rng.next() < this.rts[t.idx].hit) readsDone = true
        continue
      }
      if (g.kind === 'async') {
        const q = this.rts[t.idx]
        if (rng.next() < q.publishFail) return { ms: -1, edge: false }
        const pub = lognormal(q.lat[W].p50, q.lat[W].sigma, rng.normal())
        contrib[t.idx] += pub
        total += pub
        continue
      }
      const r = viaTarget(t)
      if (r.ms < 0) return r
      total += r.ms
    }
    return { ms: total, edge: false }
  }

  private autoscale(rt: RT) {
    if (rt.node.id === this.offlineNodeId) return
    const n = rt.node
    if (!hasAutoscale(n)) {
      rt.pending = []
      return
    }
    const lo = Math.max(1, Math.round(num(n, 'minInstances', 1)))
    const hi = Math.max(lo, Math.round(num(n, 'maxInstances', lo)))
    const target = clamp(num(n, 'targetUtil', 0.7), 0.1, 0.99)
    const delay = Math.max(0, num(n, 'scaleDelaySec', 30))
    // instances that finished booting join now
    const ready = rt.pending.filter((at) => at <= this.t)
    rt.pending = rt.pending.filter((at) => at > this.t)
    rt.instances = Math.min(hi, rt.instances + ready.length)
    // demand in instance-equivalents. Workers also count the backlog they should clear in ~30 s.
    const perInstance = Math.max(0.001, num(n, 'capacityRps', 100))
    let demand = (rt.inR + rt.inW + rt.inA) / perInstance
    if (rt.kind === 'worker') {
      let extra = 0
      for (const q of this.rts) {
        if (q.kind !== 'queue') continue
        const c = q.consumers.find((x) => x.idx === rt.idx)
        if (c) extra += q.qBacklog / 30 / Math.max(1, q.consumers.length)
      }
      demand = (rt.inA + extra) / perInstance
    }
    const desired = clamp(Math.ceil(demand / target - 1e-9), lo, hi)
    const planned = rt.instances + rt.pending.length
    if (desired > planned) {
      for (let i = 0; i < desired - planned; i++) rt.pending.push(this.t + delay)
      rt.belowSince = null
    } else if (desired < rt.instances && rt.pending.length === 0) {
      if (rt.belowSince === null) rt.belowSince = this.t
      else if (this.t - rt.belowSince >= 30) {
        rt.instances = Math.max(desired, rt.instances - Math.max(1, Math.ceil(rt.instances * 0.25)))
        rt.belowSince = this.t
      }
    } else rt.belowSince = null
  }

  private statusOf(rt: RT, errorRate: number): NodeStatus {
    const arrivals = rt.inR + rt.inW + rt.inA
    if (rt.kind === 'queue') {
      if (arrivals === 0 && rt.qBacklog === 0) return 'idle'
      if (rt.publishFail > 0.005 || rt.lag > 120) return 'overload'
      if (rt.lag > 30) return 'hot'
      if (rt.lag > 5 || rt.load > 0.7) return 'warn'
      return 'ok'
    }
    if (arrivals <= 0) return 'idle'
    if (rt.kind === 'worker') {
      if (rt.load >= 0.995) return 'hot'
      return rt.load > 0.7 ? 'warn' : 'ok'
    }
    if (rt.kind === 'externalApi') {
      if (rt.load >= 1) return 'overload'
      if (errorRate > 0.05) return 'hot'
      return rt.load > 0.7 || errorRate > 0.02 ? 'warn' : 'ok'
    }
    if (errorRate > 0.01 || rt.load >= 1) return 'overload'
    if (rt.load >= 0.85) return 'hot'
    if (rt.load >= 0.65) return 'warn'
    return 'ok'
  }

  /** Advance the simulation by one tick and return its metrics. */
  step(): TickResult {
    const dt = this.dt
    this.t += dt
    const t = this.t
    const outage = this.outage
    this.offlineNodeId = outage && t >= outage.startSec && t < outage.startSec + outage.durationSec ? outage.nodeId : undefined
    const mult = trafficMultiplier(this.design.traffic, t)
    this.edgeRps.clear()

    for (const rt of this.rts) {
      rt.inR = 0
      rt.inW = 0
      rt.inA = 0
    }
    // Seed arrivals at clients (±3% noise per tick).
    let offered = 0
    const clientMix: { idx: number; rps: number; read: number }[] = []
    for (const rt of this.rts) {
      if (rt.kind !== 'client') continue
      const rps = Math.max(0, num(rt.node, 'rps', 0) * mult * (1 + 0.03 * this.trafficRng.normal()))
      const read = clamp(num(rt.node, 'readRatio', 0.9), 0, 1)
      rt.inR = rps * read
      rt.inW = rps * (1 - read)
      offered += rps
      clientMix.push({ idx: rt.idx, rps, read })
    }

    // Fluid pass in topological order.
    for (const idx of this.graph.order) {
      const rt = this.rts[idx]
      this.processNode(rt)
      this.forward(rt)
    }
    for (const rt of this.rts) if (!this.graph.reachable.has(rt.idx) && rt.kind !== 'client') rt.load = rt.inR + rt.inW + rt.inA > 0 ? rt.load : 0

    // End-to-end outcome (analytic).
    const memo = new Map<number, [number, number]>()
    let okRate = 0
    let thrRate = 0
    for (const c of clientMix) {
      const [sr, tr] = this.outcome(c.idx, R, memo, 0)
      const [sw, tw] = this.outcome(c.idx, W, memo, 0)
      okRate += c.rps * (c.read * sr + (1 - c.read) * sw)
      thrRate += c.rps * (c.read * tr + (1 - c.read) * tw)
    }
    // Worker e2e failure (for retries next tick).
    for (const rt of this.rts) if (rt.kind === 'worker' || (rt.inA > 0 && rt.kind === 'service')) rt.e2eFail = 1 - this.outcome(rt.idx, W, memo, 0)[0]

    // Monte Carlo latency pass.
    const n = this.rts.length
    const lat = new Float64Array(this.samples)
    const contribAll = new Float64Array(this.samples * n)
    let count = 0
    const totalClient = clientMix.reduce((a, c) => a + c.rps, 0)
    if (totalClient > 0) {
      const contrib = new Float64Array(n)
      for (let s = 0; s < this.samples; s++) {
        let x = this.rng.next() * totalClient
        let c = clientMix[0]
        for (const cm of clientMix) {
          x -= cm.rps
          c = cm
          if (x <= 0) break
        }
        const cls = this.rng.next() < c.read ? R : W
        contrib.fill(0)
        const r = this.sample(c.idx, cls, contrib, 0)
        if (r.ms < 0) continue
        lat[count] = r.ms
        contribAll.set(contrib, count * n)
        count++
        if (this.record) this.allLatencies.push(r.ms)
      }
    }
    this.window.push({ latencies: lat, contrib: contribAll, count })
    if (this.window.length > WINDOW_TICKS) this.window.shift()

    const { p50, p95, p99, driver } = this.windowPercentiles(n)

    // Per-node stats, autoscaling, cost.
    let cost = 0
    let maxLag = 0
    const nodes: Record<string, NodeStats> = {}
    for (const rt of this.rts) {
      const arrivals = rt.inR + rt.inW + rt.inA
      const isQueue = rt.kind === 'queue'
      const errFrac = arrivals > 0 ? (rt.inR * rt.fail[R] + (rt.inW + rt.inA) * rt.fail[W]) / arrivals : 0
      const thrFrac = arrivals > 0 ? (rt.inR * rt.throttle[R] + (rt.inW + rt.inA) * rt.throttle[W]) / arrivals : 0
      const waitMs = arrivals > 0 ? ((rt.inR * (rt.pWait[R] * rt.condWait[R] + rt.backlogWait[R]) + (rt.inW + rt.inA) * (rt.pWait[W] * rt.condWait[W] + rt.backlogWait[W])) / arrivals) * 1000 : 0
      const nodeCost = nodeMonthlyCost(rt.node, rt.instances, arrivals, this.prices)
      cost += nodeCost
      if (isQueue && Number.isFinite(rt.lag)) maxLag = Math.max(maxLag, rt.lag)
      else if (isQueue) maxLag = Math.max(maxLag, 9999)
      const load = Number.isFinite(rt.load) ? rt.load : 10
      const stats: NodeStats = {
        arrivalRps: arrivals,
        servedRps: arrivals * (1 - errFrac - thrFrac),
        capacityRps: rt.capacity,
        load,
        utilisation: clamp(load, 0, 1),
        errorRate: errFrac,
        throttledRate: thrFrac,
        queueMs: waitMs,
        backlog: isQueue ? rt.qBacklog : rt.pools.main.backlog + rt.pools.read.backlog + rt.pools.write.backlog,
        instances: rt.instances,
        pendingInstances: rt.pending.length,
        status: this.statusOf(rt, errFrac),
        costMonthly: nodeCost,
      }
      if (rt.kind === 'cdn' || rt.kind === 'cache') stats.hitRate = rt.hit
      if (isQueue) stats.lagSec = Number.isFinite(rt.lag) ? rt.lag : 9999
      if (rt.kind === 'database') {
        stats.readLoad = rt.readLoad
        stats.writeLoad = rt.writeLoad
      }
      rt.stats = stats
      nodes[rt.node.id] = stats
      this.autoscale(rt)
    }

    const edges: Record<string, EdgeStats> = {}
    for (const e of this.design.edges) {
      const target = nodes[e.target]
      edges[e.id] = { rps: this.edgeRps.get(e.id) ?? 0, errorRate: target ? target.errorRate : 0, async: this.asyncEdges.has(e.id) }
    }

    const errRate = offered > 0 ? clamp(1 - (okRate + thrRate) / offered, 0, 1) : 0
    return {
      t,
      offeredRps: offered,
      throughput: okRate,
      errorRate: errRate,
      throttledRate: offered > 0 ? thrRate / offered : 0,
      p50,
      p95,
      p99,
      costMonthly: cost,
      maxLagSec: maxLag,
      nodes,
      edges,
      p99Driver: driver,
    }
  }

  private windowPercentiles(n: number) {
    let total = 0
    for (const w of this.window) total += w.count
    if (total === 0) return { p50: 0, p95: 0, p99: 0, driver: null }
    const all = new Float64Array(total)
    const ref: number[] = []
    let k = 0
    this.window.forEach((w, wi) => {
      for (let i = 0; i < w.count; i++) {
        all[k++] = w.latencies[i]
        ref.push(wi * 1e6 + i)
      }
    })
    const sorted = Float64Array.from(all).sort()
    const q = (p: number) => sorted[Math.min(total - 1, Math.floor(p * (total - 1)))]
    const p99 = q(0.99)
    // attribution over the samples at or above p99
    const sum = new Float64Array(n)
    let tailTotal = 0
    for (let i = 0; i < total; i++) {
      if (all[i] < p99) continue
      const wi = Math.floor(ref[i] / 1e6)
      const si = ref[i] % 1e6
      const c = this.window[wi].contrib
      for (let j = 0; j < n; j++) {
        sum[j] += c[si * n + j]
        tailTotal += c[si * n + j]
      }
    }
    // also accumulate this tick's tail into the whole-run attribution
    for (let j = 0; j < n; j++) this.tailContrib[j] += sum[j] / Math.max(1, this.window.length)
    let best = -1
    for (let j = 0; j < n; j++) if (best < 0 || sum[j] > sum[best]) best = j
    const driver = best >= 0 && tailTotal > 0 ? { nodeId: this.rts[best].node.id, share: sum[best] / tailTotal } : null
    return { p50: q(0.5), p95: q(0.95), p99, driver }
  }

  /**
   * Carries runtime state over from a run of the previous version of an edited design, so edits
   * made while playing take effect without restarting: the clock, sync backlogs, queue backlogs,
   * and autoscaled instance counts (unless the scaling settings changed) are kept per node id.
   */
  adopt(prev: Simulation) {
    this.t = prev.t
    const old = new Map(prev.rts.map((r) => [r.node.id, r]))
    for (const rt of this.rts) {
      const o = old.get(rt.node.id)
      if (!o || o.kind !== rt.kind) continue
      rt.pools = { main: { ...o.pools.main }, read: { ...o.pools.read }, write: { ...o.pools.write } }
      rt.qBacklog = o.qBacklog
      rt.drain = o.drain
      rt.lag = o.lag
      rt.e2eFail = o.e2eFail
      if (o.node.props.hitRate === rt.node.props.hitRate) rt.hit = o.hit
      const keys = ['autoscale', 'instances', 'minInstances', 'maxInstances']
      if (hasAutoscale(rt.node) && keys.every((k) => o.node.props[k] === rt.node.props[k])) {
        rt.instances = o.instances
        rt.pending = [...o.pending]
        rt.belowSince = o.belowSince
      }
    }
  }

  /** Current instance counts (for display while paused). */
  instancesOf(id: string): number {
    return this.rts.find((r) => r.node.id === id)?.instances ?? 0
  }
}
