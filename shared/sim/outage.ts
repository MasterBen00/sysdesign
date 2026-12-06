import { Simulation, type ComponentOutage } from './engine'
import { percentile } from './summary'
import type { Design, TickResult } from './types'

type ComparisonMetrics = { offered: number; dropped: number; p99: number | null }
const RECOVERY_TICKS = 3
export const MAX_EXPERIMENT_SECS = 300

function summarize(simulation: Simulation, ticks: TickResult[]): ComparisonMetrics {
  const offered = ticks.reduce((total, tick) => total + tick.offeredRps, 0)
  const dropped = ticks.reduce((total, tick) => total + Math.max(0, tick.offeredRps - tick.throughput), 0)
  const samples = Float64Array.from(simulation.allLatencies).sort()
  return { offered, dropped, p99: samples.length ? percentile(samples, 0.99) : null }
}

export function compareOutage(design: Design, outage: ComponentOutage, durationSec = Math.floor(Math.min(design.traffic.durationSec, MAX_EXPERIMENT_SECS))) {
  const restoreSec = outage.startSec + outage.durationSec
  if (!design.nodes.some((node) => node.id === outage.nodeId && node.kind !== 'client')) throw new Error('Choose a component on the canvas.')
  if (![outage.startSec, outage.durationSec, durationSec].every(Number.isInteger) ||
      outage.startSec < 1 || outage.durationSec < 1 || durationSec > MAX_EXPERIMENT_SECS ||
      restoreSec + RECOVERY_TICKS - 1 > durationSec) {
    throw new Error('Use whole seconds and leave at least three ticks after the component returns.')
  }

  const seed = design.settings.seed
  const options = { seed, trafficSeed: seed ^ 0x6b64c73d, recordSamples: true }
  const baseline = new Simulation(design, options)
  const disrupted = new Simulation(design, { ...options, outage })
  const healthyTicks: TickResult[] = []
  const outageTicks: TickResult[] = []
  let sustained = 0
  let recoverySec: number | null = null
  for (let i = 0; i < durationSec; i++) {
    const healthy = baseline.step()
    const affected = disrupted.step()
    healthyTicks.push(healthy)
    outageTicks.push(affected)
    if (affected.t < restoreSec || recoverySec !== null) continue

    const restored = affected.throughput >= healthy.throughput - healthy.offeredRps * 0.01 &&
      affected.maxLagSec <= healthy.maxLagSec + 1
    sustained = restored ? sustained + 1 : 0
    if (sustained === RECOVERY_TICKS) recoverySec = affected.t - restoreSec - RECOVERY_TICKS + 1
  }
  return { baseline: summarize(baseline, healthyTicks), outage: summarize(disrupted, outageTicks), recoverySec }
}
