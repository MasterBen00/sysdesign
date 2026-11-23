// Aggregates ticks into a run summary. Used by the live metrics panel, the insights and the
// headless challenge checker (runSimulation).

import { Simulation } from './engine'
import type { Design, TickResult } from './types'

export interface NodeAggregate {
  peakLoad: number
  sumLoad: number
  peakErrorRate: number
  peakArrival: number
  sumArrival: number
  failedRequests: number
  minInstances: number
  maxInstances: number
  sumHitRate: number
  peakLagSec: number
  peakReadLoad: number
  peakWriteLoad: number
  /** Arrival rate at the moment of peak load (what "saturated at X rps" reports). */
  arrivalAtPeak: number
  readArrivalAtPeak: number
  sumCost: number
  ticks: number
}

export interface RunSummary {
  ticks: number
  durationSec: number
  p50: number
  p95: number
  p99: number
  errorRate: number
  peakErrorRate: number
  throttledRate: number
  avgThroughput: number
  avgOffered: number
  peakOffered: number
  avgCost: number
  peakCost: number
  maxLagSec: number
  finalLagSec: number
  /** Worst rolling-window p99 seen during the run. */
  peakP99: number
  nodes: Record<string, NodeAggregate>
  p99Driver: { nodeId: string; share: number } | null
}

function newAgg(): NodeAggregate {
  return {
    peakLoad: 0,
    sumLoad: 0,
    peakErrorRate: 0,
    peakArrival: 0,
    sumArrival: 0,
    failedRequests: 0,
    minInstances: Infinity,
    maxInstances: 0,
    sumHitRate: 0,
    peakLagSec: 0,
    peakReadLoad: 0,
    peakWriteLoad: 0,
    arrivalAtPeak: 0,
    readArrivalAtPeak: 0,
    sumCost: 0,
    ticks: 0,
  }
}

/** Accumulates tick results. Feed it every tick (after any warm-up you want to skip). */
export class RunRecorder {
  ticks = 0
  private offered = 0
  private ok = 0
  private throttled = 0
  private failed = 0
  private peakErr = 0
  private peakOffered = 0
  private sumCost = 0
  private peakCost = 0
  private maxLag = 0
  private lastLag = 0
  private peakP99 = 0
  private dtSum = 0
  readonly nodes: Record<string, NodeAggregate> = {}

  add(r: TickResult, dt = 1) {
    this.ticks++
    this.dtSum += dt
    this.offered += r.offeredRps * dt
    this.ok += r.throughput * dt
    this.throttled += r.throttledRate * r.offeredRps * dt
    this.failed += r.errorRate * r.offeredRps * dt
    this.peakErr = Math.max(this.peakErr, r.errorRate)
    this.peakOffered = Math.max(this.peakOffered, r.offeredRps)
    this.sumCost += r.costMonthly
    this.peakCost = Math.max(this.peakCost, r.costMonthly)
    this.maxLag = Math.max(this.maxLag, r.maxLagSec)
    this.lastLag = r.maxLagSec
    this.peakP99 = Math.max(this.peakP99, r.p99)
    for (const [id, s] of Object.entries(r.nodes)) {
      const a = (this.nodes[id] ??= newAgg())
      a.ticks++
      if (s.load > a.peakLoad) {
        a.peakLoad = s.load
        a.arrivalAtPeak = s.arrivalRps
      }
      a.sumLoad += s.load
      a.peakErrorRate = Math.max(a.peakErrorRate, s.errorRate)
      a.peakArrival = Math.max(a.peakArrival, s.arrivalRps)
      a.sumArrival += s.arrivalRps
      a.failedRequests += s.errorRate * s.arrivalRps * dt
      a.minInstances = Math.min(a.minInstances, s.instances)
      a.maxInstances = Math.max(a.maxInstances, s.instances)
      a.sumHitRate += s.hitRate ?? 0
      a.peakLagSec = Math.max(a.peakLagSec, s.lagSec ?? 0)
      if ((s.readLoad ?? 0) > a.peakReadLoad) {
        a.peakReadLoad = s.readLoad ?? 0
        a.readArrivalAtPeak = s.arrivalRps
      }
      a.peakWriteLoad = Math.max(a.peakWriteLoad, s.writeLoad ?? 0)
      a.sumCost += s.costMonthly
    }
  }

  summary(latencies: { p50: number; p95: number; p99: number }, driver: RunSummary['p99Driver']): RunSummary {
    const n = Math.max(1, this.ticks)
    return {
      ticks: this.ticks,
      durationSec: this.dtSum,
      ...latencies,
      errorRate: this.offered > 0 ? this.failed / this.offered : 0,
      peakErrorRate: this.peakErr,
      throttledRate: this.offered > 0 ? this.throttled / this.offered : 0,
      avgThroughput: this.ok / Math.max(1e-9, this.dtSum),
      avgOffered: this.offered / Math.max(1e-9, this.dtSum),
      peakOffered: this.peakOffered,
      avgCost: this.sumCost / n,
      peakCost: this.peakCost,
      maxLagSec: this.maxLag,
      finalLagSec: this.lastLag,
      peakP99: this.peakP99,
      nodes: this.nodes,
      p99Driver: driver,
    }
  }
}

export function percentile(sorted: ArrayLike<number>, p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))]
}

export interface RunOptions {
  durationSec?: number
  /** Ticks to run before recording (lets autoscalers and caches settle). Default 0. */
  warmupSec?: number
  seed?: number
}

/** Runs a design headless for a full traffic cycle and summarises it. Deterministic for a seed. */
export function runSimulation(design: Design, opts: RunOptions = {}): RunSummary {
  const duration = opts.durationSec ?? design.traffic.durationSec
  const warmup = opts.warmupSec ?? 0
  const sim = new Simulation(design, { seed: opts.seed ?? design.settings.seed, recordSamples: true })
  const rec = new RunRecorder()
  let recordedFrom = 0
  for (let i = 0; i < warmup + duration; i++) {
    // mark before stepping, so the first recorded tick's own samples are included
    if (i === warmup) recordedFrom = sim.allLatencies.length
    const r = sim.step()
    if (i >= warmup) rec.add(r, sim.dt)
  }
  const lat = Float64Array.from(sim.allLatencies.slice(recordedFrom)).sort()
  // whole-run tail attribution
  let best = -1
  let total = 0
  sim.tailContrib.forEach((v, i) => {
    total += v
    if (best < 0 || v > sim.tailContrib[best]) best = i
  })
  const driver = best >= 0 && total > 0 ? { nodeId: design.nodes[best].id, share: sim.tailContrib[best] / total } : null
  return rec.summary({ p50: percentile(lat, 0.5), p95: percentile(lat, 0.95), p99: percentile(lat, 0.99) }, driver)
}
