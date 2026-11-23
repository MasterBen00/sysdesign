import { describe, expect, it } from 'vitest'
import { CHALLENGES, applyChallengeTraffic, challengeById, checkChallenge } from '../shared/challenges'
import { analyseDesign } from '../shared/sim/insights'
import { runSimulation } from '../shared/sim/summary'
import { build } from '../shared/templates'
import { TEMPLATES } from '../shared/templates'
import { normaliseDesign } from '../shared/design'
import { REFERENCES } from './references'

describe('challenges', () => {
  it('there are at least six, each with goals, hints and a starter', () => {
    expect(CHALLENGES.length).toBeGreaterThanOrEqual(6)
    for (const c of CHALLENGES) {
      expect(c.goals.length).toBeGreaterThan(1)
      expect(c.hints.length).toBeGreaterThan(1)
      expect(c.starter().nodes.length).toBeGreaterThan(2)
      expect(REFERENCES[c.id], `reference for ${c.id}`).toBeDefined()
    }
  })

  for (const c of CHALLENGES) {
    describe(c.title, () => {
      it('the starter design fails with specific feedback', () => {
        const r = checkChallenge(c, c.starter())
        if (process.env.CALIBRATE) console.log(c.id, 'starter', r.score, r.goals.map((g) => `${g.passed ? '✓' : '✗'} ${g.label}: ${g.actual}`).join(' | '))
        expect(r.passed).toBe(false)
        expect(r.stars).toBe(0)
        const failed = r.goals.filter((g) => !g.passed)
        expect(failed.length).toBeGreaterThan(0)
        for (const g of failed) expect(g.feedback.length).toBeGreaterThan(20)
      })
      it('the reference solution passes', () => {
        const r = checkChallenge(c, REFERENCES[c.id]())
        if (process.env.CALIBRATE) console.log(c.id, 'reference', r.score, r.goals.map((g) => `${g.passed ? '✓' : '✗'} ${g.label}: ${g.actual}`).join(' | '))
        expect(r.goals.filter((g) => !g.passed).map((g) => `${g.label}: ${g.actual}`)).toEqual([])
        expect(r.passed).toBe(true)
        expect(r.score).toBeGreaterThanOrEqual(80)
        expect(r.stars).toBeGreaterThan(0)
      })
    })
  }

  it('checker applies challenge traffic regardless of the canvas', () => {
    const c = challengeById('url-shortener')!
    const d = c.starter()
    d.nodes[0].props.rps = 10
    const applied = applyChallengeTraffic(c, d)
    expect(applied.nodes[0].props.rps).toBe(100000)
    expect(d.nodes[0].props.rps).toBe(10) // original untouched
  })

  it('is deterministic', () => {
    const c = challengeById('flash-sale')!
    const a = checkChallenge(c, c.starter())
    const b = checkChallenge(c, c.starter())
    expect(a.score).toBe(b.score)
    expect(a.summary.p99).toBe(b.summary.p99)
  })

  it('url shortener starter explains the database bottleneck', () => {
    const c = challengeById('url-shortener')!
    const r = checkChallenge(c, c.starter())
    const err = r.goals.find((g) => g.goal.kind === 'errorRate')!
    expect(err.passed).toBe(false)
    expect(err.feedback).toMatch(/Links DB|Redirect API/)
  })

  it('public API: a rate limit set far too low fails the throttle goal', () => {
    const c = challengeById('public-api')!
    const d = REFERENCES['public-api']()
    d.nodes.find((n) => n.id === 'gw')!.props.rateLimitRps = 2000
    const r = checkChallenge(c, d)
    expect(r.goals.find((g) => g.goal.kind === 'throttledMax')!.passed).toBe(false)
  })
})

describe('insights', () => {
  it('explains a saturated database write path', () => {
    const d = build(
      'w',
      [
        ['c', 'client', 0, 0, 'C', { rps: 4000, readRatio: 0.5 }],
        ['s', 'service', 1, 0, 'S', { instances: 10, capacityRps: 1000 }],
        ['db', 'database', 2, 0, 'Orders DB', { replicas: 2, writeCapacity: 1200 }],
      ],
      [
        ['c', 's'],
        ['s', 'db'],
      ],
    )
    const ins = analyseDesign(d, runSimulation(d, { durationSec: 30 }))
    const w = ins.find((i) => i.id === 'db-writes-db')
    expect(w?.severity).toBe('critical')
    expect(w?.title).toMatch(/writes saturated at 1\.2k rps/)
    expect(w?.detail).toMatch(/queue|shard/)
  })

  it('flags single points of failure, missing consumers and low hit rates', () => {
    const d = build(
      'x',
      [
        ['c', 'client', 0, 0, 'C', { rps: 100 }],
        ['lb', 'loadBalancer', 1, 0, 'LB', { instances: 1 }],
        ['s', 'service', 2, 0, 'S', { instances: 2 }],
        ['r', 'cache', 3, 0, 'R', { hitRate: 0.3 }],
        ['db', 'database', 3, 1, 'DB'],
        ['q', 'queue', 3, 2, 'Q'],
      ],
      [
        ['c', 'lb'],
        ['lb', 's'],
        ['s', 'r'],
        ['s', 'db'],
        ['s', 'q'],
      ],
    )
    const ins = analyseDesign(d, runSimulation(d, { durationSec: 10 }))
    const ids = ins.map((i) => i.id)
    expect(ids).toContain('spof-lb')
    expect(ids).toContain('spof-db')
    expect(ids).toContain('queue-no-consumer-q')
    expect(ids).toContain('cache-hit-r')
  })

  it('reports a healthy design as healthy', () => {
    const d = TEMPLATES.find((t) => t.id === 'web-app')!.build()
    const ins = analyseDesign(d, runSimulation(d, { durationSec: 60 }))
    expect(ins.some((i) => i.severity === 'critical')).toBe(false)
  })
})

describe('templates and import', () => {
  it('every template survives a JSON round trip through the validator', () => {
    for (const t of TEMPLATES) {
      const d = t.build()
      const back = normaliseDesign(JSON.parse(JSON.stringify(d)))
      expect(back).toEqual(d)
    }
  })

  it('rejects junk and strips unknown props', () => {
    expect(() => normaliseDesign({})).toThrow()
    expect(() => normaliseDesign({ nodes: [{ id: 'a', kind: 'mainframe' }], edges: [] })).toThrow(/Unknown component/)
    const d = normaliseDesign({ nodes: [{ id: 'a', kind: 'cache', props: { hitRate: 0.5, evil: '<script>' } }], edges: [{ source: 'a', target: 'zzz' }] })
    expect(d.nodes[0].props.evil).toBeUndefined()
    expect(d.nodes[0].props.hitRate).toBe(0.5)
    expect(d.edges).toEqual([])
  })
})
