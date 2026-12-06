import { describe, expect, it } from 'vitest'
import { build } from '../shared/templates'
import { compareOutage } from '../shared/sim/outage'

describe('outage comparison', () => {
  it('fails requests only during the selected outage and reports recovery with identical offered traffic', () => {
    const design = build('Service outage', [
      ['users', 'client', 0, 0, 'Users', { rps: 100 }],
      ['app', 'service', 1, 0, 'App', { capacityRps: 1000 }],
    ], [['users', 'app']])
    const result = compareOutage(design, { nodeId: 'app', startSec: 6, durationSec: 5 }, 20)
    expect(result.outage.dropped).toBeGreaterThan(result.baseline.dropped + 450)
    expect(result.recoverySec).toBe(0)
    expect(result.outage.offered).toBe(result.baseline.offered)
    expect(compareOutage(design, { nodeId: 'app', startSec: 6, durationSec: 5 }, 20)).toEqual(result)
  })

  it('routes around an unavailable backend when the remaining backend can serve the traffic', () => {
    const design = build('Redundant services', [
      ['users', 'client', 0, 0, 'Users', { rps: 100 }],
      ['balancer', 'loadBalancer', 1, 0, 'Balancer'],
      ['primary', 'service', 2, 0, 'Primary', { capacityRps: 1000 }],
      ['secondary', 'service', 2, 1, 'Secondary', { capacityRps: 1000 }],
    ], [['users', 'balancer'], ['balancer', 'primary'], ['balancer', 'secondary']])
    const result = compareOutage(design, { nodeId: 'primary', startSec: 6, durationSec: 5 }, 20)
    expect(result.outage.dropped).toBeLessThan(result.baseline.dropped + 1)
  })

  it('counts time to drain a backlog after an unavailable worker returns', () => {
    const design = build('Queued writes', [
      ['users', 'client', 0, 0, 'Users', { rps: 80, readRatio: 0 }],
      ['app', 'service', 1, 0, 'App', { capacityRps: 1000 }],
      ['queue', 'queue', 2, 0, 'Queue'],
      ['worker', 'worker', 3, 0, 'Worker', { instances: 1, capacityRps: 120 }],
    ], [['users', 'app'], ['app', 'queue'], ['queue', 'worker']])
    const result = compareOutage(design, { nodeId: 'worker', startSec: 6, durationSec: 5 }, 30)
    expect(result.recoverySec).toBeGreaterThan(0)
    expect(result.recoverySec).toBeLessThan(15)
  })
})
