// Challenges: guided scenarios with goals checked by the simulator.

import { CATALOG } from './sim/catalog'
import { cloneDesign } from './design'
import { analyseDesign, type Insight } from './sim/insights'
import { runSimulation, type RunSummary } from './sim/summary'
import { analyseGraph } from './sim/engine'
import { build } from './templates'
import { fmtMs, fmtPct, fmtRps, fmtSec, fmtUsd } from './format'
import type { ComponentKind, Design, TrafficConfig } from './sim/types'

export type Goal =
  | { kind: 'p99'; max: number }
  | { kind: 'errorRate'; max: number }
  | { kind: 'cost'; max: number }
  | { kind: 'goodput'; min: number }
  | { kind: 'lag'; max: number }
  | { kind: 'throttledMax'; max: number }
  | { kind: 'noSpof' }
  | { kind: 'requires'; nodeKind: ComponentKind; why: string }

export interface ChallengeDef {
  id: string
  number: number
  title: string
  tagline: string
  difficulty: 'Warm-up' | 'Medium' | 'Hard'
  brief: string[]
  requirements: string[]
  hints: string[]
  /** Traffic the checker applies, whatever the canvas says. */
  traffic: TrafficConfig
  client: { rps: number; readRatio: number; networkMs?: number; regions?: number }
  goals: Goal[]
  durationSec: number
  warmupSec: number
  starter: () => Design
}

export interface GoalResult {
  goal: Goal
  label: string
  actual: string
  passed: boolean
  feedback: string
}

export interface CheckResult {
  passed: boolean
  score: number
  stars: 0 | 1 | 2 | 3
  goals: GoalResult[]
  summary: RunSummary
  insights: Insight[]
  checkedAt: number
}

export function goalLabel(g: Goal): string {
  switch (g.kind) {
    case 'p99':
      return `p99 latency under ${fmtMs(g.max)}`
    case 'errorRate':
      return `Error rate under ${fmtPct(g.max)}`
    case 'cost':
      return `Cost under ${fmtUsd(g.max)}/month`
    case 'goodput':
      return `Serve at least ${fmtRps(g.min)} successfully`
    case 'lag':
      return `Queue lag stays under ${fmtSec(g.max)}`
    case 'throttledMax':
      return `Throttle no more than ${fmtPct(g.max, 0)} of traffic`
    case 'noSpof':
      return 'No single points of failure'
    case 'requires':
      return `Uses ${/^[AEIOU]/.test(CATALOG[g.nodeKind].name) ? 'an' : 'a'} ${CATALOG[g.nodeKind].name.toLowerCase().replace(/^api/, 'API')}`
  }
}

/** The design as the checker runs it: challenge traffic applied to every client. */
export function applyChallengeTraffic(def: ChallengeDef, design: Design): Design {
  const d = cloneDesign(design)
  d.traffic = { ...def.traffic }
  d.settings = { ...d.settings, seed: 7, timeoutMs: 3000 }
  const clients = d.nodes.filter((n) => n.kind === 'client')
  for (const c of clients) {
    c.props.rps = def.client.rps / Math.max(1, clients.length)
    c.props.readRatio = def.client.readRatio
    if (def.client.networkMs !== undefined) c.props.networkMs = def.client.networkMs
    if (def.client.regions !== undefined) c.props.regions = def.client.regions
  }
  return d
}

export function checkChallenge(def: ChallengeDef, design: Design): CheckResult {
  const d = applyChallengeTraffic(def, design)
  const summary = runSimulation(d, { durationSec: def.durationSec, warmupSec: def.warmupSec })
  const insights = analyseDesign(d, summary)
  const reachable = new Set([...analyseGraph(d).reachable].map((i) => d.nodes[i]))
  const goals: GoalResult[] = def.goals.map((g) => {
    const label = goalLabel(g)
    switch (g.kind) {
      case 'p99': {
        const passed = summary.p99 > 0 && summary.p99 <= g.max
        const tail = insights.find((i) => i.id === 'p99-driver')
        return {
          goal: g,
          label,
          actual: summary.p99 > 0 ? fmtMs(summary.p99) : 'no successful requests',
          passed,
          feedback: passed ? `Tail latency is ${fmtMs(summary.p99)} with ${fmtMs(g.max - summary.p99)} to spare.` : tail ? tail.title + '. ' + tail.detail : 'Requests spend too long queueing somewhere. Look for a node near or over capacity.',
        }
      }
      case 'errorRate': {
        const passed = summary.errorRate <= g.max
        const worst = insights.find((i) => i.severity === 'critical' && i.nodeId)
        return {
          goal: g,
          label,
          actual: fmtPct(summary.errorRate),
          passed,
          feedback: passed ? `Only ${fmtPct(summary.errorRate)} of requests failed (peak ${fmtPct(summary.peakErrorRate)}).` : worst ? `${worst.title}. ${worst.detail}` : `Errors peaked at ${fmtPct(summary.peakErrorRate)}. Something is over capacity.`,
        }
      }
      case 'cost': {
        const passed = summary.avgCost <= g.max
        const priciest = Object.entries(summary.nodes)
          .map(([id, a]) => ({ node: d.nodes.find((n) => n.id === id), cost: a.sumCost / Math.max(1, a.ticks) }))
          .sort((a, b) => b.cost - a.cost)[0]
        return {
          goal: g,
          label,
          actual: `${fmtUsd(summary.avgCost)}/mo`,
          passed,
          feedback: passed
            ? `Average ${fmtUsd(summary.avgCost)}/month, ${fmtUsd(g.max - summary.avgCost)} under budget.`
            : `Over budget by ${fmtUsd(summary.avgCost - g.max)}. Biggest line item: ${priciest?.node?.label ?? 'unknown'} at ${fmtUsd(priciest?.cost ?? 0)}/month. Cache or buffer instead of adding raw capacity.`,
        }
      }
      case 'goodput': {
        const passed = summary.avgThroughput >= g.min
        return { goal: g, label, actual: fmtRps(summary.avgThroughput), passed, feedback: passed ? `Served ${fmtRps(summary.avgThroughput)} on average.` : `Only ${fmtRps(summary.avgThroughput)} succeeded. Throttling or errors are dropping too much traffic.` }
      }
      case 'lag': {
        const hasQueue = d.nodes.some((n) => n.kind === 'queue' && reachable.has(n))
        const passed = summary.maxLagSec <= g.max
        return {
          goal: g,
          label,
          actual: hasQueue ? fmtSec(summary.maxLagSec) : 'no queue',
          passed,
          feedback: !hasQueue ? 'No queue in the design, so nothing lags.' : passed ? `Consumers kept up: worst lag ${fmtSec(summary.maxLagSec)}.` : `Lag peaked at ${fmtSec(summary.maxLagSec)}. Add consumers, autoscale them, or add partitions.`,
        }
      }
      case 'throttledMax': {
        const passed = summary.throttledRate <= g.max
        return { goal: g, label, actual: fmtPct(summary.throttledRate), passed, feedback: passed ? `${fmtPct(summary.throttledRate)} throttled: legit users mostly get through.` : `Throttled ${fmtPct(summary.throttledRate)}. The limit is too tight for normal traffic.` }
      }
      case 'noSpof': {
        const spofs = insights.filter((i) => i.id.startsWith('spof-'))
        return { goal: g, label, actual: spofs.length ? `${spofs.length} found` : 'none', passed: spofs.length === 0, feedback: spofs.length ? spofs.map((s) => s.title).join('; ') + '.' : 'Every component on the request path has redundancy.' }
      }
      case 'requires': {
        const has = [...reachable].some((n) => n.kind === g.nodeKind)
        return { goal: g, label, actual: has ? 'yes' : 'no', passed: has, feedback: has ? `Good: ${g.why}` : `Missing. ${g.why}` }
      }
    }
  })
  const passedAll = goals.every((g) => g.passed)
  const passedCount = goals.filter((g) => g.passed).length
  let score = Math.round((80 * passedCount) / goals.length)
  if (passedAll) {
    const budget = def.goals.find((g): g is Extract<Goal, { kind: 'cost' }> => g.kind === 'cost')
    const headroom = budget ? Math.min(1, Math.max(0, (budget.max - summary.avgCost) / (0.4 * budget.max))) : 1
    score += Math.round(20 * headroom)
  }
  const stars: CheckResult['stars'] = !passedAll ? 0 : score >= 95 ? 3 : score >= 88 ? 2 : 1
  return { passed: passedAll, score, stars, goals, summary, insights, checkedAt: Date.now() }
}

// ---------------------------------------------------------------------------------------------

export const CHALLENGES: ChallengeDef[] = [
  {
    id: 'url-shortener',
    number: 1,
    title: 'URL shortener',
    tagline: '100k redirects a second, almost all reads.',
    difficulty: 'Warm-up',
    brief: [
      'You run a link shortener. Every click on a short link is a lookup of the long URL followed by a redirect. Creating links is rare.',
      'The current setup sends every click to the database. Make redirects fast and cheap at 100k requests per second.',
    ],
    requirements: ['100,000 rps, 99% reads', 'p99 under 100 ms', 'Error rate under 0.1%', 'Under $10,000 per month'],
    hints: [
      'Short links never change once created, so they cache extremely well.',
      'A CDN could absorb most clicks, but check what its per-request fees cost at 100k rps before you reach for it.',
      'Whatever still reaches the origin needs enough app servers and a cache in front of the database.',
    ],
    traffic: { pattern: 'steady', spikeMultiplier: 1, durationSec: 60 },
    client: { rps: 100000, readRatio: 0.99, networkMs: 40 },
    goals: [{ kind: 'p99', max: 100 }, { kind: 'errorRate', max: 0.001 }, { kind: 'cost', max: 10000 }],
    durationSec: 60,
    warmupSec: 10,
    starter: () =>
      build(
        'URL shortener',
        [
          ['clicks', 'client', 0, 1, 'Link clicks', { rps: 100000, readRatio: 0.99 }],
          ['lb', 'loadBalancer', 1, 1, 'Load balancer', { instances: 2, capacityRps: 100000 }],
          ['api', 'service', 2, 1, 'Redirect API', { instances: 8, capacityRps: 2000, p50Ms: 4, p99Ms: 20 }],
          ['db', 'database', 3, 1, 'Links DB', { replicas: 1, readCapacity: 8000, writeCapacity: 2000 }],
        ],
        [
          ['clicks', 'lb'],
          ['lb', 'api'],
          ['api', 'db'],
        ],
      ),
  },
  {
    id: 'news-feed',
    number: 2,
    title: 'News feed',
    tagline: 'Timelines for millions, read far more than written.',
    difficulty: 'Medium',
    brief: [
      'Users open their home timeline constantly and post occasionally. Right now each timeline read queries the posts of 20 followed accounts (fan-out on read), so the database does 20 queries per read.',
      'Traffic follows a daily curve. Keep timelines fast through the evening peak without blowing the budget.',
    ],
    requirements: ['20,000 rps at peak (daily curve), 95% reads', 'p99 under 250 ms', 'Error rate under 0.5%', 'Under $12,000 per month', 'No single points of failure'],
    hints: [
      'Precomputed timelines in a cache turn 20 queries into one lookup.',
      'Fan-out on write: when someone posts, a queue and workers push the post into followers\' timelines in the background (set the fan-out on the worker → DB edge).',
      'A Postgres primary with no replica is a single point of failure.',
    ],
    traffic: { pattern: 'daily', spikeMultiplier: 1, durationSec: 120 },
    client: { rps: 20000, readRatio: 0.95, networkMs: 40 },
    goals: [{ kind: 'p99', max: 250 }, { kind: 'errorRate', max: 0.005 }, { kind: 'cost', max: 12000 }, { kind: 'noSpof' }],
    durationSec: 120,
    warmupSec: 5,
    starter: () =>
      build(
        'News feed',
        [
          ['users', 'client', 0, 1, 'Users', { rps: 20000, readRatio: 0.95 }],
          ['lb', 'loadBalancer', 1, 1, 'Load balancer', { instances: 2 }],
          ['feed', 'service', 2, 1, 'Feed service', { instances: 20, capacityRps: 800, p50Ms: 12, p99Ms: 60 }],
          ['posts', 'database', 3, 1, 'Posts DB', { replicas: 0, readCapacity: 6000, writeCapacity: 1500 }],
        ],
        [
          ['users', 'lb'],
          ['lb', 'feed'],
          ['feed', 'posts', 20],
        ],
        { pattern: 'daily', durationSec: 120 },
      ),
  },
  {
    id: 'chat',
    number: 3,
    title: 'Group chat',
    tagline: 'Every message fans out to 25 members.',
    difficulty: 'Medium',
    brief: [
      'A chat backend: half of all requests send a message, the other half load recent history. Each message must be written to the inbox of every member of its group, 25 on average.',
      'Today the send path writes all 25 inbox rows before replying, so senders wait and the database melts. Make sending feel instant and deliver within seconds.',
    ],
    requirements: ['15,000 rps, 50% sends', 'p99 under 150 ms', 'Error rate under 0.5%', 'Delivery lag under 10 s', 'Under $18,000 per month'],
    hints: [
      'The sender only needs to know the message is safely stored once. Delivery to inboxes can happen right after.',
      'Publish sends to a queue; workers do the 25× inbox writes (put the fan-out on the worker → DB edge).',
      'Inbox writes are huge in volume: a NoSQL store that shards well suits them. Check the queue has enough consumer slots.',
    ],
    traffic: { pattern: 'steady', spikeMultiplier: 1, durationSec: 90 },
    client: { rps: 15000, readRatio: 0.5, networkMs: 40 },
    goals: [{ kind: 'p99', max: 150 }, { kind: 'errorRate', max: 0.005 }, { kind: 'lag', max: 10 }, { kind: 'cost', max: 18000 }],
    durationSec: 90,
    warmupSec: 10,
    starter: () =>
      build(
        'Group chat',
        [
          ['members', 'client', 0, 1, 'Members', { rps: 15000, readRatio: 0.5 }],
          ['lb', 'loadBalancer', 1, 1, 'Load balancer', { instances: 2 }],
          ['chat', 'service', 2, 1, 'Chat service', { instances: 20, capacityRps: 1000, p50Ms: 8, p99Ms: 40 }],
          ['inbox', 'database', 3, 1, 'Inbox DB', { replicas: 2, readCapacity: 10000, writeCapacity: 3000 }],
        ],
        [
          ['members', 'lb'],
          ['lb', 'chat'],
          ['chat', 'inbox', 25],
        ],
        { durationSec: 90 },
      ),
  },
  {
    id: 'video-upload',
    number: 4,
    title: 'Video upload pipeline',
    tagline: 'Uploads must return fast; transcoding takes seconds.',
    difficulty: 'Medium',
    brief: [
      'Creators upload videos (writes) and viewers stream them (reads). Transcoding a chunk takes about 4 seconds of CPU, and the upload API currently waits for it, so uploads time out.',
      'Accept uploads quickly, transcode in the background, and keep the processing backlog under a minute. Viewers are global.',
    ],
    requirements: ['3,000 rps, 95% reads (streams), 5% uploads', 'p99 under 800 ms', 'Error rate under 0.5%', 'Transcode lag under 60 s', 'Under $16,000 per month'],
    hints: [
      'Streams are static files: serve them from a CDN in front of object storage.',
      'Store the raw upload in object storage, publish a job to a queue and return. Transcoder workers consume the queue.',
      'Transcoders are slow (about 4 s per job, 1 job/s per instance at best). Size or autoscale them for 150 jobs/s.',
    ],
    traffic: { pattern: 'steady', spikeMultiplier: 1, durationSec: 120 },
    client: { rps: 3000, readRatio: 0.95, networkMs: 60, regions: 3 },
    goals: [{ kind: 'p99', max: 800 }, { kind: 'errorRate', max: 0.005 }, { kind: 'lag', max: 60 }, { kind: 'cost', max: 16000 }],
    durationSec: 120,
    warmupSec: 10,
    starter: () =>
      build(
        'Video upload pipeline',
        [
          ['people', 'client', 0, 1, 'Creators & viewers', { rps: 3000, readRatio: 0.95, regions: 3, networkMs: 60 }],
          ['lb', 'loadBalancer', 1, 1, 'Load balancer', { instances: 2 }],
          ['api', 'service', 2, 1, 'Video API', { instances: 6, capacityRps: 800, p50Ms: 15, p99Ms: 60 }],
          ['transcode', 'service', 3, 0, 'Transcoder', { instances: 20, capacityRps: 1, p50Ms: 4000, p99Ms: 9000 }],
          ['s3', 'objectStorage', 3, 2, 'Video store', { storageTb: 50 }],
        ],
        [
          ['people', 'lb'],
          ['lb', 'api'],
          ['api', 'transcode'],
          ['api', 's3'],
        ],
      ),
  },
  {
    id: 'public-api',
    number: 5,
    title: 'Rate-limited public API',
    tagline: 'Survive abusive bursts without punishing real users.',
    difficulty: 'Warm-up',
    brief: [
      'Your public API normally sees 6,000 rps, but a few heavy integrators burst to 4× without warning. The backend calls a partner API that allows only 9,000 calls per second, and its errors become yours.',
      'Protect the backend: shed the excess with 429s at the edge instead of letting everything fail.',
    ],
    requirements: ['6,000 rps with 4× bursts', 'Error rate (5xx and timeouts) under 1%', 'Throttle at most 30% of traffic overall', 'p99 under 600 ms', 'Uses an API gateway'],
    hints: [
      'A 429 tells a client to back off; a timeout makes it retry harder. Shed load before it reaches the partner.',
      'Set the gateway rate limit just under what your weakest dependency can take.',
      'To throttle less, make fewer requests need the partner: cache its read responses, then raise the limit.',
      'Throttled requests are not errors here, but throttling too much fails users too.',
    ],
    traffic: { pattern: 'spike', spikeMultiplier: 4, durationSec: 120 },
    client: { rps: 6000, readRatio: 0.7, networkMs: 40 },
    goals: [{ kind: 'errorRate', max: 0.01 }, { kind: 'throttledMax', max: 0.3 }, { kind: 'p99', max: 600 }, { kind: 'requires', nodeKind: 'apiGateway', why: 'A gateway is where rate limits belong: it rejects early and cheaply.' }],
    durationSec: 120,
    warmupSec: 0,
    starter: () =>
      build(
        'Public API',
        [
          ['integrators', 'client', 0, 1, 'Integrators', { rps: 6000, readRatio: 0.7 }],
          ['lb', 'loadBalancer', 1, 1, 'Load balancer', { instances: 2 }],
          ['api', 'service', 2, 1, 'Public API', { instances: 30, capacityRps: 1000, p50Ms: 10, p99Ms: 50 }],
          ['partner', 'externalApi', 3, 1, 'Partner API', { latencyMs: 60, p99Ms: 250, errorRate: 0.002, rateLimitRps: 9000 }],
        ],
        [
          ['integrators', 'lb'],
          ['lb', 'api'],
          ['api', 'partner'],
        ],
        { pattern: 'spike', spikeMultiplier: 4 },
      ),
  },
  {
    id: 'flash-sale',
    number: 6,
    title: 'Flash sale',
    tagline: '10× traffic in seconds, and every order matters.',
    difficulty: 'Hard',
    brief: [
      'Tickets go on sale at noon. Traffic jumps from 2,000 to 20,000 rps within seconds; 30% of requests try to place an order (a write to a single inventory database).',
      'Autoscaling alone reacts too slowly and the database can\'t take 6,000 writes a second. Keep the site up, take every order, and confirm them within a minute.',
    ],
    requirements: ['2,000 rps spiking 10×, 30% orders', 'Error rate under 1%', 'p99 under 1 s', 'Order lag under 60 s', 'Under $14,000 per month'],
    hints: [
      'Browsing (reads) is cacheable; event pages barely change during the sale.',
      'Accept orders into a queue and let workers write them at the database\'s pace. Select the edges to send reads to the DB and writes to the queue (Reads only / Writes only).',
      'Even buffered, the backlog must clear: one inventory primary can\'t keep up on average. Shard inventory by event. New instances also take a minute to boot, so keep warm headroom.',
    ],
    traffic: { pattern: 'spike', spikeMultiplier: 10, durationSec: 120 },
    client: { rps: 2000, readRatio: 0.7, networkMs: 40 },
    goals: [{ kind: 'errorRate', max: 0.01 }, { kind: 'p99', max: 1000 }, { kind: 'lag', max: 60 }, { kind: 'cost', max: 14000 }],
    durationSec: 120,
    warmupSec: 0,
    starter: () =>
      build(
        'Flash sale',
        [
          ['fans', 'client', 0, 1, 'Fans', { rps: 2000, readRatio: 0.7 }],
          ['lb', 'loadBalancer', 1, 1, 'Load balancer', { instances: 2 }],
          ['shop', 'service', 2, 1, 'Ticket service', { instances: 4, capacityRps: 800, p50Ms: 20, p99Ms: 80, autoscale: true, minInstances: 4, maxInstances: 40, scaleDelaySec: 60 }],
          ['inventory', 'database', 3, 1, 'Inventory DB', { replicas: 1, readCapacity: 5000, writeCapacity: 1500 }],
        ],
        [
          ['fans', 'lb'],
          ['lb', 'shop'],
          ['shop', 'inventory'],
        ],
        { pattern: 'spike', spikeMultiplier: 10 },
      ),
  },
]

export function challengeById(id: string): ChallengeDef | undefined {
  return CHALLENGES.find((c) => c.id === id)
}
