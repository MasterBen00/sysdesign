// Ready-made reference architectures.

import { emptyDesign, makeEdge, makeNode } from './design'
import type { ComponentKind, Design, Props, TrafficConfig } from './sim/types'

const COL = 270
const ROW = 140

export type NodeSpec = [id: string, kind: ComponentKind, col: number, row: number, label?: string, props?: Props]
export type EdgeSpec = [source: string, target: string, fanout?: number, only?: 'read' | 'write']

/** Builds a design from compact node/edge lists laid out on a grid. */
export function build(name: string, nodes: NodeSpec[], edges: EdgeSpec[], traffic?: Partial<TrafficConfig>): Design {
  const d = emptyDesign(name)
  d.nodes = nodes.map(([id, kind, col, row, label, props]) => makeNode(kind, col * COL, row * ROW, props ?? {}, label, id))
  d.edges = edges.map(([s, t, f, o]) => makeEdge(s, t, f, o))
  d.traffic = { ...d.traffic, ...traffic }
  return d
}

export interface TemplateDef {
  id: string
  name: string
  description: string
  tags: string[]
  build: () => Design
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'web-app',
    name: 'Classic web app',
    description: 'DNS, a load balancer, autoscaled app servers, Redis and a Postgres primary with a replica.',
    tags: ['3-tier', 'cache'],
    build: () =>
      build(
        'Classic web app',
        [
          ['users', 'client', 0, 1, 'Users', { rps: 3000, readRatio: 0.85 }],
          ['dns', 'dns', 1, 1, 'DNS'],
          ['lb', 'loadBalancer', 2, 1, 'Load balancer', { instances: 2 }],
          ['app', 'service', 3, 1, 'App servers', { instances: 5, capacityRps: 600, autoscale: true, minInstances: 5, maxInstances: 16, scaleDelaySec: 20 }],
          ['redis', 'cache', 4, 0, 'Redis', { hitRate: 0.85 }],
          ['pg', 'database', 4, 2, 'Postgres', { replicas: 1 }],
        ],
        [
          ['users', 'dns'],
          ['dns', 'lb'],
          ['lb', 'app'],
          ['app', 'redis'],
          ['app', 'pg'],
        ],
        { pattern: 'daily', durationSec: 240 },
      ),
  },
  {
    id: 'read-heavy',
    name: 'Read-heavy content site',
    description: 'A CDN absorbs most traffic; the origin caches aggressively and spreads reads over replicas.',
    tags: ['CDN', 'replicas'],
    build: () =>
      build(
        'Read-heavy content site',
        [
          ['readers', 'client', 0, 1, 'Readers', { rps: 40000, readRatio: 0.98, regions: 3, networkMs: 60 }],
          ['cdn', 'cdn', 1, 1, 'CDN', { hitRate: 0.9 }],
          ['lb', 'loadBalancer', 2, 1, 'Load balancer', { instances: 2 }],
          ['web', 'service', 3, 1, 'Web', { instances: 14, capacityRps: 1000, p50Ms: 15, p99Ms: 60, autoscale: true, minInstances: 14, maxInstances: 20, scaleDelaySec: 15 }],
          ['redis', 'cache', 4, 0, 'Redis', { hitRate: 0.8, nodes: 2 }],
          ['db', 'database', 4, 2, 'MySQL', { replicas: 3, writeCapacity: 3000 }],
        ],
        [
          ['readers', 'cdn'],
          ['cdn', 'lb'],
          ['lb', 'web'],
          ['web', 'redis'],
          ['web', 'db'],
        ],
        { pattern: 'spike', spikeMultiplier: 2.5 },
      ),
  },
  {
    id: 'async-pipeline',
    name: 'Async write pipeline',
    description: 'The API accepts writes into Kafka and returns; workers persist them at their own pace.',
    tags: ['queue', 'workers'],
    build: () =>
      build(
        'Async write pipeline',
        [
          ['producers', 'client', 0, 1, 'Producers', { rps: 6000, readRatio: 0.1 }],
          ['gw', 'apiGateway', 1, 1, 'API gateway', { instances: 2 }],
          ['ingest', 'service', 2, 1, 'Ingest API', { instances: 12, capacityRps: 2000, p50Ms: 6, p99Ms: 25 }],
          ['kafka', 'queue', 3, 1, 'Kafka', { partitions: 24 }],
          ['workers', 'worker', 4, 1, 'Workers', { instances: 8, capacityRps: 700, autoscale: true, minInstances: 6, maxInstances: 24, scaleDelaySec: 15 }],
          ['db', 'database', 5, 0, 'Cassandra', { engine: 'nosql', shards: 6, replicas: 2, writeCapacity: 2500, readCapacity: 6000, writeMs: 3 }],
          ['s3', 'objectStorage', 5, 2, 'Raw archive (batched)', { capacityRps: 8000 }],
          ['reads', 'database', 3, 2, 'Read DB', { engine: 'nosql', replicas: 1, readCapacity: 6000 }],
        ],
        [
          ['producers', 'gw'],
          ['gw', 'ingest'],
          ['ingest', 'kafka'],
          ['ingest', 'reads', 1, 'read'],
          ['kafka', 'workers'],
          ['workers', 'db'],
          ['workers', 's3', 0.01],
        ],
        { pattern: 'spike', spikeMultiplier: 3 },
      ),
  },
  {
    id: 'commerce',
    name: 'E-commerce checkout',
    description: 'A gateway in front of an API with search, a product cache, an orders DB and a payments provider.',
    tags: ['search', 'external API'],
    build: () =>
      build(
        'E-commerce checkout',
        [
          ['shoppers', 'client', 0, 1.5, 'Shoppers', { rps: 2500, readRatio: 0.9 }],
          ['cdn', 'cdn', 1, 1.5, 'CDN', { hitRate: 0.6 }],
          ['gw', 'apiGateway', 2, 1.5, 'API gateway', { instances: 2, rateLimitRps: 6000 }],
          ['api', 'service', 3, 1.5, 'Shop API', { instances: 4, capacityRps: 500, autoscale: true, minInstances: 3, maxInstances: 12 }],
          ['search', 'search', 4, 0, 'Product search'],
          ['cache', 'cache', 4, 1, 'Product cache', { hitRate: 0.9 }],
          ['orders', 'database', 4, 2, 'Orders DB', { replicas: 1 }],
          ['pay', 'externalApi', 4, 3, 'Payments', { latencyMs: 250, p99Ms: 1200, errorRate: 0.005, rateLimitRps: 1000 }],
        ],
        [
          ['shoppers', 'cdn'],
          ['cdn', 'gw'],
          ['gw', 'api'],
          ['api', 'search'],
          ['api', 'cache'],
          ['api', 'orders'],
          ['api', 'pay'],
        ],
        { pattern: 'daily' },
      ),
  },
  {
    id: 'fragile',
    name: 'Fragile monolith',
    description: 'One server, one database, no cache. Press play with a spike and watch it fall over.',
    tags: ['bottlenecks'],
    build: () =>
      build(
        'Fragile monolith',
        [
          ['users', 'client', 0, 1, 'Users', { rps: 800, readRatio: 0.8 }],
          ['lb', 'loadBalancer', 1, 1, 'Load balancer'],
          ['app', 'service', 2, 1, 'Monolith', { instances: 2, capacityRps: 600, p50Ms: 30, p99Ms: 150 }],
          ['db', 'database', 3, 1, 'Postgres', { readCapacity: 2500, writeCapacity: 600 }],
        ],
        [
          ['users', 'lb'],
          ['lb', 'app'],
          ['app', 'db'],
        ],
        { pattern: 'spike', spikeMultiplier: 3 },
      ),
  },
]

export function templateById(id: string): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.id === id)
}
