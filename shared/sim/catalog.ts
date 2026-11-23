// The component catalogue: what each building block is, its editable properties and defaults.
// The editor renders the property panel from `fields`, the engine reads the same keys.

import type { ComponentKind, Props } from './types'

export type FieldDef =
  | {
      key: string
      label: string
      type: 'number'
      min?: number
      max?: number
      step?: number
      unit?: string
      /** Show and edit as a percentage (value stored as 0..1). */
      percent?: boolean
      hint?: string
      /** Only shown when this predicate holds. */
      when?: (p: Props) => boolean
    }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; hint?: string; when?: (p: Props) => boolean }
  | { key: string; label: string; type: 'toggle'; hint?: string; when?: (p: Props) => boolean }

export type Category = 'Traffic' | 'Edge' | 'Compute' | 'Data' | 'Async' | 'External'

export interface ComponentDef {
  kind: ComponentKind
  name: string
  short: string
  category: Category
  description: string
  defaults: Props
  fields: FieldDef[]
}

const autoscaleFields: FieldDef[] = [
  { key: 'autoscale', label: 'Autoscaling', type: 'toggle', hint: 'Adds instances when utilisation stays above target; new ones boot after the delay.' },
  { key: 'minInstances', label: 'Min instances', type: 'number', min: 1, max: 500, step: 1, when: (p) => !!p.autoscale },
  { key: 'maxInstances', label: 'Max instances', type: 'number', min: 1, max: 500, step: 1, when: (p) => !!p.autoscale },
  { key: 'targetUtil', label: 'Target utilisation', type: 'number', min: 0.3, max: 0.95, step: 0.05, percent: true, when: (p) => !!p.autoscale },
  { key: 'scaleDelaySec', label: 'Boot delay', type: 'number', min: 0, max: 600, step: 5, unit: 's', when: (p) => !!p.autoscale },
]

export const CATALOG: Record<ComponentKind, ComponentDef> = {
  client: {
    kind: 'client',
    name: 'Clients',
    short: 'Client',
    category: 'Traffic',
    description: 'Where traffic starts: browsers, apps or partners. The playback pattern scales this rate over time.',
    defaults: { users: 200000, rps: 1000, readRatio: 0.9, regions: 1, networkMs: 40 },
    fields: [
      { key: 'rps', label: 'Requests / sec', type: 'number', min: 0, max: 2000000, step: 100, unit: 'rps', hint: 'Baseline rate. Steady pattern = this, spike multiplies it.' },
      { key: 'readRatio', label: 'Read share', type: 'number', min: 0, max: 1, step: 0.05, percent: true, hint: 'Share of requests that are reads (GET). The rest are writes.' },
      { key: 'users', label: 'Active users', type: 'number', min: 0, max: 1e9, step: 1000, hint: 'Informational: shows requests per user.' },
      { key: 'regions', label: 'Regions', type: 'number', min: 1, max: 6, step: 1, hint: 'Users spread across regions. Origin round trips get slower, CDN hits stay close.' },
      { key: 'networkMs', label: 'Network RTT', type: 'number', min: 0, max: 400, step: 5, unit: 'ms', hint: 'Round trip from users to the origin region.' },
    ],
  },
  dns: {
    kind: 'dns',
    name: 'DNS',
    short: 'DNS',
    category: 'Edge',
    description: 'Resolves your domain. Lookups are cached by clients, so the per-request cost is tiny.',
    defaults: { latencyMs: 1 },
    fields: [{ key: 'latencyMs', label: 'Amortised latency', type: 'number', min: 0, max: 100, step: 1, unit: 'ms' }],
  },
  cdn: {
    kind: 'cdn',
    name: 'CDN',
    short: 'CDN',
    category: 'Edge',
    description: 'Edge cache close to users. Cache hits never reach your origin; writes always pass through.',
    defaults: { hitRate: 0.85, latencyMs: 12 },
    fields: [
      { key: 'hitRate', label: 'Cache hit rate', type: 'number', min: 0, max: 0.99, step: 0.01, percent: true, hint: 'Share of reads answered at the edge.' },
      { key: 'latencyMs', label: 'Edge latency', type: 'number', min: 1, max: 200, step: 1, unit: 'ms' },
    ],
  },
  loadBalancer: {
    kind: 'loadBalancer',
    name: 'Load Balancer',
    short: 'LB',
    category: 'Edge',
    description: 'Spreads requests over its targets. Least connections weighs targets by capacity.',
    defaults: { algorithm: 'round_robin', instances: 1, capacityRps: 50000, latencyMs: 1 },
    fields: [
      {
        key: 'algorithm',
        label: 'Algorithm',
        type: 'select',
        options: [
          { value: 'round_robin', label: 'Round robin' },
          { value: 'least_conn', label: 'Least connections' },
          { value: 'random', label: 'Random' },
          { value: 'ip_hash', label: 'IP hash (sticky)' },
        ],
        hint: 'Round robin splits evenly, least connections by capacity, IP hash is skewed by hot clients.',
      },
      { key: 'instances', label: 'Instances', type: 'number', min: 1, max: 20, step: 1 },
      { key: 'capacityRps', label: 'Capacity / instance', type: 'number', min: 100, max: 1000000, step: 1000, unit: 'rps' },
      { key: 'latencyMs', label: 'Latency', type: 'number', min: 0, max: 50, step: 0.5, unit: 'ms' },
    ],
  },
  apiGateway: {
    kind: 'apiGateway',
    name: 'API Gateway',
    short: 'Gateway',
    category: 'Edge',
    description: 'Auth, routing and rate limiting. Requests above the limit get a 429 instead of hurting your backend.',
    defaults: { rateLimitRps: 0, instances: 2, capacityRps: 20000, latencyMs: 3 },
    fields: [
      { key: 'rateLimitRps', label: 'Rate limit', type: 'number', min: 0, max: 1000000, step: 100, unit: 'rps', hint: '0 = no limit. Excess requests are throttled (429), not errors.' },
      { key: 'instances', label: 'Instances', type: 'number', min: 1, max: 50, step: 1 },
      { key: 'capacityRps', label: 'Capacity / instance', type: 'number', min: 100, max: 500000, step: 500, unit: 'rps' },
      { key: 'latencyMs', label: 'Latency', type: 'number', min: 0, max: 100, step: 0.5, unit: 'ms' },
    ],
  },
  service: {
    kind: 'service',
    name: 'App Service',
    short: 'Service',
    category: 'Compute',
    description: 'Stateless app servers. Calls every downstream dependency; a cache in front of a store short-circuits reads.',
    defaults: { instances: 2, capacityRps: 500, p50Ms: 20, p99Ms: 90, autoscale: false, minInstances: 2, maxInstances: 12, targetUtil: 0.7, scaleDelaySec: 30 },
    fields: [
      { key: 'instances', label: 'Instances', type: 'number', min: 1, max: 500, step: 1 },
      { key: 'capacityRps', label: 'Capacity / instance', type: 'number', min: 1, max: 100000, step: 50, unit: 'rps' },
      { key: 'p50Ms', label: 'Latency p50', type: 'number', min: 0.5, max: 5000, step: 1, unit: 'ms' },
      { key: 'p99Ms', label: 'Latency p99', type: 'number', min: 1, max: 20000, step: 5, unit: 'ms' },
      ...autoscaleFields,
    ],
  },
  cache: {
    kind: 'cache',
    name: 'Cache',
    short: 'Redis',
    category: 'Data',
    description: 'In-memory cache (Redis). Hits return in a millisecond; misses and overload fall through to the store behind it.',
    defaults: { nodes: 1, capacityRps: 80000, hitRate: 0.8, memoryGb: 8, latencyMs: 1 },
    fields: [
      { key: 'hitRate', label: 'Hit rate', type: 'number', min: 0, max: 0.99, step: 0.01, percent: true },
      { key: 'nodes', label: 'Nodes', type: 'number', min: 1, max: 100, step: 1 },
      { key: 'capacityRps', label: 'Ops / node', type: 'number', min: 1000, max: 1000000, step: 5000, unit: 'ops/s' },
      { key: 'memoryGb', label: 'Memory / node', type: 'number', min: 1, max: 512, step: 1, unit: 'GB', hint: 'Affects cost. Size it to the hot working set.' },
      { key: 'latencyMs', label: 'Latency', type: 'number', min: 0.1, max: 50, step: 0.1, unit: 'ms' },
    ],
  },
  database: {
    kind: 'database',
    name: 'Database',
    short: 'DB',
    category: 'Data',
    description: 'Writes go to the primary of each shard; with read replicas, reads are spread over the replicas.',
    defaults: { engine: 'sql', shards: 1, replicas: 0, readCapacity: 4000, writeCapacity: 1200, readMs: 4, writeMs: 9 },
    fields: [
      {
        key: 'engine',
        label: 'Engine',
        type: 'select',
        options: [
          { value: 'sql', label: 'SQL (Postgres / MySQL)' },
          { value: 'nosql', label: 'NoSQL (DynamoDB / Cassandra)' },
        ],
      },
      { key: 'replicas', label: 'Read replicas', type: 'number', min: 0, max: 15, step: 1, hint: 'Per shard. Reads split across replicas, writes stay on the primary.' },
      { key: 'shards', label: 'Shards', type: 'number', min: 1, max: 64, step: 1, hint: 'Splits both reads and writes by key.' },
      { key: 'readCapacity', label: 'Reads / node', type: 'number', min: 50, max: 200000, step: 100, unit: 'rps' },
      { key: 'writeCapacity', label: 'Writes / primary', type: 'number', min: 10, max: 100000, step: 50, unit: 'rps' },
      { key: 'readMs', label: 'Read latency p50', type: 'number', min: 0.5, max: 500, step: 0.5, unit: 'ms' },
      { key: 'writeMs', label: 'Write latency p50', type: 'number', min: 0.5, max: 1000, step: 0.5, unit: 'ms' },
    ],
  },
  queue: {
    kind: 'queue',
    name: 'Message Queue',
    short: 'Queue',
    category: 'Async',
    description: 'Buffers writes so callers return fast. Consumers drain it at their own pace; the backlog absorbs spikes.',
    defaults: { engine: 'kafka', throughput: 50000, partitions: 12, maxBacklog: 2000000, latencyMs: 4 },
    fields: [
      {
        key: 'engine',
        label: 'Engine',
        type: 'select',
        options: [
          { value: 'kafka', label: 'Kafka' },
          { value: 'rabbitmq', label: 'RabbitMQ' },
          { value: 'sqs', label: 'SQS' },
        ],
      },
      { key: 'throughput', label: 'Max publish rate', type: 'number', min: 100, max: 5000000, step: 1000, unit: 'msg/s' },
      { key: 'partitions', label: 'Consumer slots', type: 'number', min: 1, max: 512, step: 1, hint: 'Partitions (Kafka) or max concurrent consumers. Worker instances beyond this sit idle.' },
      { key: 'maxBacklog', label: 'Max backlog', type: 'number', min: 1000, max: 1e9, step: 10000, unit: 'msg', hint: 'Publishes fail when the buffer is full.' },
      { key: 'latencyMs', label: 'Publish latency', type: 'number', min: 0.5, max: 200, step: 0.5, unit: 'ms' },
    ],
  },
  worker: {
    kind: 'worker',
    name: 'Workers',
    short: 'Worker',
    category: 'Async',
    description: 'Consumers that pull from a queue. They never overload: they work at capacity and the backlog waits.',
    defaults: { instances: 2, capacityRps: 200, p50Ms: 40, p99Ms: 200, autoscale: false, minInstances: 2, maxInstances: 20, targetUtil: 0.75, scaleDelaySec: 45 },
    fields: [
      { key: 'instances', label: 'Instances', type: 'number', min: 1, max: 500, step: 1 },
      { key: 'capacityRps', label: 'Messages / instance', type: 'number', min: 1, max: 100000, step: 10, unit: 'msg/s' },
      { key: 'p50Ms', label: 'Processing p50', type: 'number', min: 1, max: 60000, step: 5, unit: 'ms' },
      { key: 'p99Ms', label: 'Processing p99', type: 'number', min: 1, max: 120000, step: 10, unit: 'ms' },
      ...autoscaleFields,
    ],
  },
  objectStorage: {
    kind: 'objectStorage',
    name: 'Object Storage',
    short: 'S3',
    category: 'Data',
    description: 'Blob storage (S3 / R2). Practically unlimited space, tens of milliseconds per request.',
    defaults: { capacityRps: 5500, latencyMs: 30, p99Ms: 150, storageTb: 2 },
    fields: [
      { key: 'capacityRps', label: 'Request limit', type: 'number', min: 100, max: 1000000, step: 500, unit: 'rps', hint: 'S3 allows ~3.5k writes / 5.5k reads per prefix.' },
      { key: 'latencyMs', label: 'Latency p50', type: 'number', min: 1, max: 2000, step: 1, unit: 'ms' },
      { key: 'p99Ms', label: 'Latency p99', type: 'number', min: 1, max: 10000, step: 5, unit: 'ms' },
      { key: 'storageTb', label: 'Stored', type: 'number', min: 0, max: 100000, step: 1, unit: 'TB' },
    ],
  },
  search: {
    kind: 'search',
    name: 'Search',
    short: 'Search',
    category: 'Data',
    description: 'Full-text index (Elasticsearch / OpenSearch). Serves reads; indexing happens out of band.',
    defaults: { nodes: 3, capacityRps: 1200, p50Ms: 15, p99Ms: 80 },
    fields: [
      { key: 'nodes', label: 'Nodes', type: 'number', min: 1, max: 100, step: 1 },
      { key: 'capacityRps', label: 'Queries / node', type: 'number', min: 10, max: 50000, step: 50, unit: 'qps' },
      { key: 'p50Ms', label: 'Latency p50', type: 'number', min: 1, max: 2000, step: 1, unit: 'ms' },
      { key: 'p99Ms', label: 'Latency p99', type: 'number', min: 1, max: 10000, step: 5, unit: 'ms' },
    ],
  },
  externalApi: {
    kind: 'externalApi',
    name: 'External API',
    short: 'External',
    category: 'External',
    description: 'A third-party dependency (payments, email, maps). You pay its latency and inherit its errors.',
    defaults: { latencyMs: 120, p99Ms: 700, errorRate: 0.01, rateLimitRps: 2000 },
    fields: [
      { key: 'latencyMs', label: 'Latency p50', type: 'number', min: 1, max: 10000, step: 5, unit: 'ms' },
      { key: 'p99Ms', label: 'Latency p99', type: 'number', min: 1, max: 30000, step: 10, unit: 'ms' },
      { key: 'errorRate', label: 'Error rate', type: 'number', min: 0, max: 1, step: 0.005, percent: true },
      { key: 'rateLimitRps', label: 'Their rate limit', type: 'number', min: 1, max: 1000000, step: 100, unit: 'rps', hint: 'Calls above this get 429s, which count as errors for you.' },
    ],
  },
}

export const KINDS = Object.keys(CATALOG) as ComponentKind[]

export const CATEGORIES: Category[] = ['Traffic', 'Edge', 'Compute', 'Data', 'Async', 'External']

/** Kinds that split traffic across their targets instead of calling each one. */
export const ROUTER_KINDS: ReadonlySet<ComponentKind> = new Set(['client', 'dns', 'cdn', 'loadBalancer', 'apiGateway'])
/** Kinds that call every downstream dependency (grouped by kind). */
export const CALLER_KINDS: ReadonlySet<ComponentKind> = new Set(['service', 'worker'])
/** Terminal stores: outgoing edges are ignored. */
export const LEAF_KINDS: ReadonlySet<ComponentKind> = new Set(['database', 'objectStorage', 'search', 'externalApi'])

export function defaultProps(kind: ComponentKind): Props {
  return { ...CATALOG[kind].defaults }
}

/** A one-line summary of a component's size for the node card. */
export function sizeSummary(kind: ComponentKind, p: Props): string {
  const n = (k: string) => Number(p[k] ?? 0)
  const k = (v: number) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(1)}`)
  switch (kind) {
    case 'client':
      return `${k(n('rps'))} rps · ${Math.round(n('readRatio') * 100)}% reads`
    case 'dns':
      return 'Anycast'
    case 'cdn':
      return `${Math.round(n('hitRate') * 100)}% hit`
    case 'loadBalancer':
      return `${n('instances')}× · ${String(p.algorithm).replace('_', ' ')}`
    case 'apiGateway':
      return n('rateLimitRps') > 0 ? `limit ${k(n('rateLimitRps'))} rps` : `${n('instances')}× · no limit`
    case 'service':
    case 'worker':
      return `${n('instances')}× ${k(n('capacityRps'))}${p.autoscale ? ' · auto' : ''}`
    case 'cache':
      return `${n('nodes')}× · ${Math.round(n('hitRate') * 100)}% hit`
    case 'database':
      return `${p.engine === 'nosql' ? 'NoSQL' : 'SQL'} · ${n('shards')}s ${n('replicas')}r`
    case 'queue':
      return `${String(p.engine)} · ${n('partitions')} slots`
    case 'objectStorage':
      return `${k(n('storageTb'))} TB`
    case 'search':
      return `${n('nodes')} nodes`
    case 'externalApi':
      return `${n('latencyMs')} ms · ${(n('errorRate') * 100).toFixed(1)}% err`
  }
}
