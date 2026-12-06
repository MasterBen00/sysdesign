import { describe, expect, it } from 'vitest'
import { emptyDesign, makeEdge, makeNode, normaliseDesign } from '../shared/design'
import { Simulation, analyseGraph } from '../shared/sim/engine'
import { meanWait, probWait } from '../shared/sim/queueing'
import { runSimulation } from '../shared/sim/summary'
import { trafficMultiplier } from '../shared/sim/traffic'
import { DEFAULT_PRICES, SECONDS_PER_MONTH } from '../shared/sim/cost'
import type { Design, DesignNode, Props, TickResult } from '../shared/sim/types'

/** Builds a linear chain design: client → a → b → … */
function chain(clientProps: Props, ...rest: DesignNode[]): Design {
  const d = emptyDesign('test')
  const c = makeNode('client', 0, 0, clientProps, 'Clients', 'c')
  d.nodes = [c, ...rest]
  for (let i = 0; i < d.nodes.length - 1; i++) d.edges.push(makeEdge(d.nodes[i].id, d.nodes[i + 1].id))
  return d
}

function runTicks(d: Design, ticks: number, seed = 1): TickResult[] {
  const sim = new Simulation(d, { seed })
  return Array.from({ length: ticks }, () => sim.step())
}

const last = <T>(a: T[]) => a[a.length - 1]

describe('imported designs', () => {
  it('keeps connection IDs unique and stable across export and reimport', () => {
    const design = chain({}, makeNode('service', 0, 0, {}, 'App', 'app'))
    const longId = 'x'.repeat(96)
    design.edges = ['edge-2', 'edge', 'edge', longId, longId].map((id) => makeEdge('c', 'app', undefined, undefined, id))

    const imported = normaliseDesign(design)
    expect(new Set(imported.edges.map((edge) => edge.id)).size).toBe(design.edges.length)
    expect(normaliseDesign(imported)).toEqual(imported)
  })
})

describe('queueing maths', () => {
  it('matches M/M/1 exactly for one server', () => {
    // Wq = ρ/(1−ρ) · S
    expect(meanWait(0.5, 1, 0.01)).toBeCloseTo(0.01, 6)
    expect(meanWait(0.9, 1, 0.01)).toBeCloseTo(0.09, 6)
    expect(probWait(0.5, 1)).toBeCloseTo(0.5, 6)
  })
  it('waits grow steeply near capacity and shrink with more servers', () => {
    expect(meanWait(0.95, 4, 0.01)).toBeGreaterThan(meanWait(0.7, 4, 0.01) * 5)
    expect(meanWait(0.8, 32, 0.01)).toBeLessThan(meanWait(0.8, 2, 0.01))
    expect(meanWait(1, 4, 0.01)).toBe(Infinity)
  })
})

describe('traffic patterns', () => {
  const base = { durationSec: 100, spikeMultiplier: 5 }
  it('steady is flat, spike peaks at the multiplier, ramp grows', () => {
    expect(trafficMultiplier({ ...base, pattern: 'steady' }, 37)).toBe(1)
    expect(trafficMultiplier({ ...base, pattern: 'spike' }, 10)).toBe(1)
    expect(trafficMultiplier({ ...base, pattern: 'spike' }, 40)).toBe(5)
    expect(trafficMultiplier({ ...base, pattern: 'ramp' }, 90)).toBeGreaterThan(trafficMultiplier({ ...base, pattern: 'ramp' }, 10))
  })
  it('daily curve stays within [0.25, 1]', () => {
    for (let t = 0; t < 100; t++) {
      const v = trafficMultiplier({ ...base, pattern: 'daily' }, t)
      expect(v).toBeGreaterThanOrEqual(0.25)
      expect(v).toBeLessThanOrEqual(1)
    }
  })
})

describe('capacity and queueing', () => {
  const service = (props: Props) => makeNode('service', 200, 0, { p50Ms: 20, p99Ms: 60, ...props }, 'API', 's')

  it('a lightly loaded service is healthy with latency near its service time', () => {
    const r = last(runTicks(chain({ rps: 400, networkMs: 0 }, service({ instances: 2, capacityRps: 500 })), 20))
    expect(r.nodes.s.load).toBeCloseTo(0.4, 1)
    expect(r.nodes.s.status).toBe('ok')
    expect(r.errorRate).toBeLessThan(0.001)
    expect(r.p50).toBeGreaterThan(15)
    expect(r.p50).toBeLessThan(30)
  })

  it('latency rises as utilisation nears capacity', () => {
    const low = runSimulation(chain({ rps: 500, networkMs: 0 }, service({ instances: 2, capacityRps: 500, p50Ms: 40, p99Ms: 120 })), { durationSec: 40 })
    const high = runSimulation(chain({ rps: 970, networkMs: 0 }, service({ instances: 2, capacityRps: 500, p50Ms: 40, p99Ms: 120 })), { durationSec: 40 })
    expect(high.p99).toBeGreaterThan(low.p99)
    expect(high.nodes.s.peakLoad).toBeGreaterThan(0.9)
  })

  it('run summaries include the latency samples of the first recorded tick', () => {
    const d = chain({ rps: 400, networkMs: 0 }, service({ instances: 2, capacityRps: 500 }))
    expect(runSimulation(d, { durationSec: 1 }).p50).toBeGreaterThan(15)
    expect(runSimulation(d, { durationSec: 1, warmupSec: 3 }).p50).toBeGreaterThan(15)
  })

  it('overload fills the queue, then requests time out', () => {
    const d = chain({ rps: 2000, networkMs: 0 }, service({ instances: 2, capacityRps: 500 }))
    d.settings.timeoutMs = 2000
    const ticks = runTicks(d, 30)
    const r = last(ticks)
    expect(r.nodes.s.status).toBe('overload')
    // capacity 1000 of 2000 offered: about half must fail once the backlog is full
    expect(r.errorRate).toBeGreaterThan(0.4)
    expect(r.errorRate).toBeLessThan(0.6)
    expect(r.throughput).toBeGreaterThan(900)
    expect(r.throughput).toBeLessThan(1100)
    // the backlog never exceeds what can be served within the timeout
    expect(r.nodes.s.backlog).toBeLessThanOrEqual(1000 * 2 + 1)
    // queueing delay is close to the timeout
    expect(r.p50).toBeGreaterThan(1500)
  })

  it('is deterministic for a seed and varies with it', () => {
    const d = chain({ rps: 900, networkMs: 30 }, service({ instances: 2, capacityRps: 500 }))
    const a = runTicks(d, 15, 7).map((r) => [r.p99, r.offeredRps])
    const b = runTicks(d, 15, 7).map((r) => [r.p99, r.offeredRps])
    const c = runTicks(d, 15, 8).map((r) => [r.p99, r.offeredRps])
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
  })
})

describe('caches and CDNs', () => {
  it('cache hits short-circuit reads before the database', () => {
    const d = emptyDesign('cache')
    d.nodes = [
      makeNode('client', 0, 0, { rps: 1000, readRatio: 1 }, 'Clients', 'c'),
      makeNode('service', 1, 0, { instances: 4, capacityRps: 1000 }, 'API', 's'),
      makeNode('cache', 2, 0, { hitRate: 0.9 }, 'Redis', 'r'),
      makeNode('database', 3, 0, { readCapacity: 5000 }, 'DB', 'db'),
    ]
    d.edges = [makeEdge('c', 's'), makeEdge('s', 'r'), makeEdge('s', 'db')]
    const r = last(runTicks(d, 10))
    expect(r.nodes.r.arrivalRps).toBeCloseTo(r.offeredRps, -1)
    expect(r.nodes.db.arrivalRps / r.offeredRps).toBeCloseTo(0.1, 1)
  })

  it('writes bypass the cache', () => {
    const d = emptyDesign('cache-writes')
    d.nodes = [
      makeNode('client', 0, 0, { rps: 1000, readRatio: 0 }, 'Clients', 'c'),
      makeNode('service', 1, 0, { instances: 4, capacityRps: 1000 }, 'API', 's'),
      makeNode('cache', 2, 0, { hitRate: 0.9 }, 'Redis', 'r'),
      makeNode('database', 3, 0, { writeCapacity: 5000 }, 'DB', 'db'),
    ]
    d.edges = [makeEdge('c', 's'), makeEdge('s', 'r'), makeEdge('s', 'db')]
    const r = last(runTicks(d, 10))
    expect(r.nodes.r.arrivalRps).toBe(0)
    expect(r.nodes.db.arrivalRps).toBeCloseTo(r.offeredRps, -1)
  })

  it('an overloaded cache lets misses fall through to the database', () => {
    const d = emptyDesign('herd')
    d.nodes = [
      makeNode('client', 0, 0, { rps: 20000, readRatio: 1 }, 'Clients', 'c'),
      makeNode('service', 1, 0, { instances: 100, capacityRps: 1000 }, 'API', 's'),
      makeNode('cache', 2, 0, { hitRate: 0.9, nodes: 1, capacityRps: 10000 }, 'Redis', 'r'),
      makeNode('database', 3, 0, { readCapacity: 100000 }, 'DB', 'db'),
    ]
    d.edges = [makeEdge('c', 's'), makeEdge('s', 'r'), makeEdge('s', 'db')]
    const r = last(runTicks(d, 20))
    expect(r.nodes.r.hitRate!).toBeLessThan(0.6)
    expect(r.nodes.db.arrivalRps / r.offeredRps).toBeGreaterThan(0.4)
  })

  it('CDN hits never reach the origin and are faster', () => {
    const origin = makeNode('service', 2, 0, { instances: 10, capacityRps: 1000, p50Ms: 50, p99Ms: 150 }, 'Origin', 'o')
    const withCdn = chain({ rps: 2000, readRatio: 1, networkMs: 80 }, makeNode('cdn', 1, 0, { hitRate: 0.8 }, 'CDN', 'cdn'), origin)
    const without = chain({ rps: 2000, readRatio: 1, networkMs: 80 }, { ...origin })
    const a = last(runTicks(withCdn, 10))
    const b = last(runTicks(without, 10))
    expect(a.nodes.o.arrivalRps / a.offeredRps).toBeCloseTo(0.2, 1)
    expect(a.p50).toBeLessThan(b.p50)
  })
})

describe('read replicas and sharding', () => {
  const dbDesign = (dbProps: Props, readRatio = 1) => {
    const d = emptyDesign('db')
    d.nodes = [
      makeNode('client', 0, 0, { rps: 6000, readRatio }, 'Clients', 'c'),
      makeNode('service', 1, 0, { instances: 30, capacityRps: 1000 }, 'API', 's'),
      makeNode('database', 2, 0, { readCapacity: 2000, writeCapacity: 1000, ...dbProps }, 'DB', 'db'),
    ]
    d.edges = [makeEdge('c', 's'), makeEdge('s', 'db')]
    return d
  }

  it('one primary overloads on reads; replicas split them', () => {
    const one = last(runTicks(dbDesign({ replicas: 0 }), 20))
    const four = last(runTicks(dbDesign({ replicas: 4 }), 20))
    expect(one.nodes.db.status).toBe('overload')
    expect(one.errorRate).toBeGreaterThan(0.3)
    expect(four.nodes.db.readLoad!).toBeCloseTo(6000 / 8000, 1)
    expect(four.errorRate).toBeLessThan(0.01)
  })

  it('replicas do not help writes, sharding does', () => {
    const reps = last(runTicks(dbDesign({ replicas: 4 }, 0.5), 20)) // 3000 writes vs 1000 capacity
    const shards = last(runTicks(dbDesign({ replicas: 1, shards: 4 }, 0.5), 20))
    expect(reps.nodes.db.writeLoad!).toBeGreaterThan(2.5)
    expect(reps.errorRate).toBeGreaterThan(0.2)
    expect(shards.nodes.db.writeLoad!).toBeCloseTo(3000 / 4000, 1)
    expect(shards.errorRate).toBeLessThan(0.01)
  })
})

describe('queues buffer writes', () => {
  const queued = (workers: Props, queue: Props = {}) => {
    const d = emptyDesign('queue')
    d.nodes = [
      makeNode('client', 0, 0, { rps: 2000, readRatio: 0, networkMs: 0 }, 'Clients', 'c'),
      makeNode('service', 1, 0, { instances: 10, capacityRps: 1000, p50Ms: 10, p99Ms: 30 }, 'API', 's'),
      makeNode('queue', 2, 0, { latencyMs: 3, ...queue }, 'Queue', 'q'),
      makeNode('worker', 3, 0, { capacityRps: 250, ...workers }, 'Workers', 'w'),
      makeNode('database', 4, 0, { writeCapacity: 5000 }, 'DB', 'db'),
    ]
    d.edges = [makeEdge('c', 's'), makeEdge('s', 'q'), makeEdge('q', 'w'), makeEdge('w', 'db')]
    return d
  }

  it('callers return fast while slow consumers build a backlog instead of errors', () => {
    const ticks = runTicks(queued({ instances: 4 }), 30) // drain 1000/s < 2000/s in
    const r = last(ticks)
    expect(r.errorRate).toBeLessThan(0.001)
    expect(r.p99).toBeLessThan(100) // publish is fast; work happens later
    expect(r.nodes.q.backlog).toBeGreaterThan(20000)
    expect(r.nodes.q.lagSec!).toBeGreaterThan(10)
    expect(r.nodes.w.arrivalRps).toBeCloseTo(1000, -1)
    expect(r.nodes.db.arrivalRps).toBeCloseTo(1000, -1) // the DB only sees the drain rate
    expect(r.edges['e-s-q'].async).toBe(true)
  })

  it('enough consumers keep lag near zero', () => {
    const r = last(runTicks(queued({ instances: 10 }), 30))
    expect(r.nodes.q.lagSec!).toBeLessThan(1)
  })

  it('partitions cap useful consumers', () => {
    const r = last(runTicks(queued({ instances: 12 }, { partitions: 4 }), 30))
    expect(r.nodes.w.arrivalRps).toBeCloseTo(1000, -1) // only 4 × 250 can work
  })

  it('publishes fail when the buffer is full', () => {
    const r = last(runTicks(queued({ instances: 1 }, { maxBacklog: 5000 }), 20))
    expect(r.nodes.q.errorRate).toBeGreaterThan(0.5)
    expect(r.errorRate).toBeGreaterThan(0.5)
  })
})

describe('autoscaling', () => {
  it('adds instances after the boot delay and recovers', () => {
    const d = chain(
      { rps: 3000, networkMs: 0 },
      makeNode('service', 1, 0, { instances: 2, capacityRps: 500, autoscale: true, minInstances: 2, maxInstances: 20, targetUtil: 0.7, scaleDelaySec: 10 }, 'API', 's'),
    )
    const ticks = runTicks(d, 40)
    // still 2 instances before the delay has passed
    expect(ticks[5].nodes.s.instances).toBe(2)
    expect(ticks[5].nodes.s.status).toBe('overload')
    expect(ticks[5].nodes.s.pendingInstances).toBeGreaterThan(0)
    // 3000 / (500 × 0.7) ≈ 8.6 → 9 instances (10 if noise pushes demand up)
    expect(last(ticks).nodes.s.instances).toBeGreaterThanOrEqual(9)
    expect(last(ticks).nodes.s.instances).toBeLessThanOrEqual(10)
    expect(last(ticks).errorRate).toBeLessThan(0.01)
  })

  it('never exceeds max instances', () => {
    const d = chain({ rps: 30000, networkMs: 0 }, makeNode('service', 1, 0, { instances: 2, capacityRps: 500, autoscale: true, minInstances: 2, maxInstances: 6, scaleDelaySec: 5 }, 'API', 's'))
    const r = last(runTicks(d, 30))
    expect(r.nodes.s.instances).toBe(6)
    expect(r.nodes.s.status).toBe('overload')
  })

  it('scales back down when load drops', () => {
    const d = chain({ rps: 3000, networkMs: 0 }, makeNode('service', 1, 0, { instances: 2, capacityRps: 500, autoscale: true, minInstances: 2, maxInstances: 20, scaleDelaySec: 5 }, 'API', 's'))
    d.traffic = { pattern: 'spike', spikeMultiplier: 1, durationSec: 200 }
    const sim = new Simulation(d, { seed: 3 })
    for (let i = 0; i < 30; i++) sim.step()
    const peak = sim.instancesOf('s')
    ;(d.nodes[0].props as Props).rps = 300
    for (let i = 0; i < 120; i++) sim.step()
    expect(peak).toBeGreaterThan(5)
    expect(sim.instancesOf('s')).toBe(2)
  })
})

describe('routing', () => {
  it('load balancer least-connections splits by capacity, round robin evenly', () => {
    const make = (algorithm: string) => {
      const d = emptyDesign('lb')
      d.nodes = [
        makeNode('client', 0, 0, { rps: 3000 }, 'Clients', 'c'),
        makeNode('loadBalancer', 1, 0, { algorithm, instances: 2 }, 'LB', 'lb'),
        makeNode('service', 2, 0, { instances: 1, capacityRps: 1000 }, 'Small', 'a'),
        makeNode('service', 2, 1, { instances: 3, capacityRps: 1000 }, 'Big', 'b'),
      ]
      d.edges = [makeEdge('c', 'lb'), makeEdge('lb', 'a'), makeEdge('lb', 'b')]
      return last(runTicks(d, 10))
    }
    const rr = make('round_robin')
    const lc = make('least_conn')
    expect(rr.nodes.a.arrivalRps / rr.nodes.b.arrivalRps).toBeCloseTo(1, 1)
    expect(lc.nodes.b.arrivalRps / lc.nodes.a.arrivalRps).toBeCloseTo(3, 1)
    expect(rr.nodes.a.status).toBe('overload')
    expect(lc.errorRate).toBeLessThan(0.01)
  })

  it('services call each dependency kind; edge fan-out multiplies calls', () => {
    const d = emptyDesign('fanout')
    d.nodes = [
      makeNode('client', 0, 0, { rps: 100, readRatio: 1 }, 'Clients', 'c'),
      makeNode('service', 1, 0, { instances: 2, capacityRps: 1000 }, 'API', 's'),
      makeNode('search', 2, 0, {}, 'Search', 'se'),
      makeNode('database', 2, 1, {}, 'DB', 'db'),
    ]
    d.edges = [makeEdge('c', 's'), makeEdge('s', 'se'), makeEdge('s', 'db', 5)]
    const r = last(runTicks(d, 10))
    expect(r.nodes.se.arrivalRps).toBeCloseTo(r.offeredRps, 0)
    expect(r.nodes.db.arrivalRps).toBeCloseTo(r.offeredRps * 5, -1)
  })

  it('edges can carry only reads or only writes (CQRS-style split)', () => {
    const d = emptyDesign('split')
    d.nodes = [
      makeNode('client', 0, 0, { rps: 1000, readRatio: 0.7 }, 'Clients', 'c'),
      makeNode('service', 1, 0, { instances: 4, capacityRps: 1000 }, 'API', 's'),
      makeNode('database', 2, 0, { readCapacity: 5000 }, 'DB', 'db'),
      makeNode('queue', 2, 1, {}, 'Queue', 'q'),
      makeNode('worker', 3, 1, { instances: 4, capacityRps: 500 }, 'W', 'w'),
    ]
    d.edges = [makeEdge('c', 's'), makeEdge('s', 'db', 1, 'read'), makeEdge('s', 'q'), makeEdge('q', 'w'), makeEdge('w', 'db')]
    const r = last(runTicks(d, 10))
    // the DB sees the reads directly and the writes only through the workers
    expect(r.edges['e-s-db'].rps / r.offeredRps).toBeCloseTo(0.7, 1)
    expect(r.edges['e-w-db'].rps / r.offeredRps).toBeCloseTo(0.3, 1)
    expect(r.errorRate).toBeLessThan(0.01)
  })

  it('gateway rate limiting throttles instead of erroring', () => {
    const d = chain(
      { rps: 5000 },
      makeNode('apiGateway', 1, 0, { rateLimitRps: 1000, instances: 2 }, 'GW', 'g'),
      makeNode('service', 2, 0, { instances: 3, capacityRps: 500 }, 'API', 's'),
    )
    const r = last(runTicks(d, 10))
    expect(r.throttledRate).toBeCloseTo(0.8, 1)
    expect(r.errorRate).toBeLessThan(0.01)
    expect(r.nodes.s.arrivalRps).toBeCloseTo(1000, -2)
  })

  it('external API errors and latency reach the user', () => {
    const d = chain(
      { rps: 100, networkMs: 0 },
      makeNode('service', 1, 0, { instances: 2, capacityRps: 500, p50Ms: 5, p99Ms: 15 }, 'API', 's'),
      makeNode('externalApi', 2, 0, { errorRate: 0.05, latencyMs: 200, p99Ms: 900 }, 'Payments', 'x'),
    )
    const s = runSimulation(d, { durationSec: 30 })
    expect(s.errorRate).toBeCloseTo(0.05, 2)
    expect(s.p50).toBeGreaterThan(180)
    expect(s.p99Driver?.nodeId).toBe('x')
  })

  it('ignores cycles and detects them', () => {
    const d = chain({ rps: 100 }, makeNode('service', 1, 0, {}, 'A', 'a'), makeNode('service', 2, 0, {}, 'B', 'b'))
    d.edges.push(makeEdge('b', 'a'))
    expect(analyseGraph(d).backEdges.size).toBe(1)
    const r = last(runTicks(d, 5))
    expect(r.nodes.a.arrivalRps).toBeCloseTo(r.offeredRps, 0)
  })

  it('an unconnected client fails every request', () => {
    const d = emptyDesign('alone')
    d.nodes = [makeNode('client', 0, 0, { rps: 100 }, 'Clients', 'c')]
    const r = last(runTicks(d, 3))
    expect(r.errorRate).toBe(1)
  })
})

describe('cost', () => {
  it('sums unit prices and per-request fees', () => {
    const d = chain(
      { rps: 1000, readRatio: 1 },
      makeNode('cdn', 1, 0, { hitRate: 0.5 }, 'CDN', 'cdn'),
      makeNode('service', 2, 0, { instances: 4, capacityRps: 1000 }, 'API', 's'),
      makeNode('database', 3, 0, { replicas: 2, shards: 2 }, 'DB', 'db'),
    )
    const r = last(runTicks(d, 5))
    expect(r.nodes.s.costMonthly).toBeCloseTo(4 * DEFAULT_PRICES.service.unit, 5)
    expect(r.nodes.db.costMonthly).toBeCloseTo(2 * 3 * DEFAULT_PRICES.database.unit, 5)
    const cdnFee = ((r.nodes.cdn.arrivalRps * SECONDS_PER_MONTH) / 1e6) * DEFAULT_PRICES.cdn.perMillion
    expect(r.nodes.cdn.costMonthly).toBeCloseTo(cdnFee, 5)
    const total = Object.values(r.nodes).reduce((a, n) => a + n.costMonthly, 0)
    expect(r.costMonthly).toBeCloseTo(total, 5)
  })

  it('autoscaled instances change the cost and price overrides apply', () => {
    const d = chain({ rps: 3000 }, makeNode('service', 1, 0, { instances: 2, capacityRps: 500, autoscale: true, minInstances: 2, maxInstances: 20, scaleDelaySec: 0 }, 'API', 's'))
    d.prices = { service: { unit: 100 } }
    const ticks = runTicks(d, 10)
    expect(ticks[0].nodes.s.costMonthly).toBe(200)
    expect(last(ticks).nodes.s.costMonthly).toBe(last(ticks).nodes.s.instances * 100)
  })
})
