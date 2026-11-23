// Traffic patterns: a multiplier over the client baseline rate as a function of sim time.

import type { TrafficConfig, TrafficPattern } from './types'

export const PATTERNS: { value: TrafficPattern; label: string; hint: string }[] = [
  { value: 'steady', label: 'Steady', hint: 'Constant baseline rate.' },
  { value: 'spike', label: 'Spike', hint: 'Baseline, then a sudden burst at the spike multiplier, then back.' },
  { value: 'daily', label: 'Daily', hint: 'A day compressed into one cycle: quiet night, morning hump, evening peak at the baseline rate.' },
  { value: 'ramp', label: 'Ramp', hint: 'Grows linearly from 10% to 100% of the baseline.' },
]

/** Multiplier at sim time t (seconds). Cycles every durationSec. */
export function trafficMultiplier(cfg: TrafficConfig, t: number): number {
  const d = Math.max(10, cfg.durationSec)
  const x = (t % d) / d // 0..1 position in the cycle
  switch (cfg.pattern) {
    case 'steady':
      return 1
    case 'spike': {
      // 0–25%: baseline; 25–30%: ramp up; 30–55%: peak; 55–62%: ramp down; then baseline.
      const peak = Math.max(1, cfg.spikeMultiplier)
      if (x < 0.25) return 1
      if (x < 0.3) return 1 + (peak - 1) * ((x - 0.25) / 0.05)
      if (x < 0.55) return peak
      if (x < 0.62) return peak - (peak - 1) * ((x - 0.55) / 0.07)
      return 1
    }
    case 'daily': {
      // Two humps (late morning, evening) over a 25% night floor. Peak value is 1.
      const g = (mu: number, s: number) => Math.exp(-((x - mu) ** 2) / (2 * s * s))
      const v = 0.25 + 0.55 * g(0.45, 0.12) + 0.75 * g(0.8, 0.08)
      return Math.min(1, v)
    }
    case 'ramp':
      return 0.1 + 0.9 * x
  }
}

/** Peak multiplier of a pattern over a full cycle. */
export function peakMultiplier(cfg: TrafficConfig): number {
  return cfg.pattern === 'spike' ? Math.max(1, cfg.spikeMultiplier) : 1
}
