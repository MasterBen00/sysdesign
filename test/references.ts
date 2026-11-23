import { build } from '../shared/templates'
import type { Design } from '../shared/sim/types'

/** Reference solutions: each must pass its challenge. */
export const REFERENCES: Record<string, () => Design> = {
  'url-shortener': () =>
    build(
      'ref',
      [
        ['clicks', 'client', 0, 1],
        ['lb', 'loadBalancer', 1, 1, 'LB', { instances: 3, capacityRps: 50000 }],
        ['api', 'service', 2, 1, 'API', { instances: 70, capacityRps: 2000, p50Ms: 4, p99Ms: 20 }],
        ['redis', 'cache', 3, 0, 'Redis', { hitRate: 0.95, nodes: 2, memoryGb: 16 }],
        ['db', 'database', 3, 2, 'DB', { replicas: 2, readCapacity: 8000, writeCapacity: 2000 }],
      ],
      [
        ['clicks', 'lb'],
        ['lb', 'api'],
        ['api', 'redis'],
        ['api', 'db'],
      ],
    ),
  'news-feed': () =>
    build(
      'ref',
      [
        ['users', 'client', 0, 1],
        ['lb', 'loadBalancer', 1, 1, 'LB', { instances: 2 }],
        ['feed', 'service', 2, 1, 'Feed', { instances: 30, capacityRps: 800, p50Ms: 12, p99Ms: 60, autoscale: true, minInstances: 30, maxInstances: 40, scaleDelaySec: 20 }],
        ['timelines', 'cache', 3, 0, 'Timeline cache', { hitRate: 0.95, nodes: 2, memoryGb: 32 }],
        ['posts', 'database', 3, 1, 'Posts DB', { replicas: 2, readCapacity: 6000, writeCapacity: 1500 }],
        ['q', 'queue', 3, 2, 'Fan-out queue', { partitions: 16 }],
        ['fan', 'worker', 4, 2, 'Fan-out workers', { instances: 6, capacityRps: 2500, autoscale: true, minInstances: 4, maxInstances: 16 }],
        ['tl', 'database', 5, 2, 'Timeline store', { engine: 'nosql', shards: 6, replicas: 1, writeCapacity: 6000, readCapacity: 8000, writeMs: 3 }],
      ],
      [
        ['users', 'lb'],
        ['lb', 'feed'],
        ['feed', 'timelines'],
        ['feed', 'posts'],
        ['feed', 'q'],
        ['q', 'fan'],
        ['fan', 'tl', 20],
      ],
    ),
  chat: () =>
    build(
      'ref',
      [
        ['m', 'client', 0, 1],
        ['lb', 'loadBalancer', 1, 1, 'LB', { instances: 2 }],
        ['chat', 'service', 2, 1, 'Chat', { instances: 24, capacityRps: 1000, p50Ms: 8, p99Ms: 40 }],
        ['hist', 'cache', 3, 0, 'History cache', { hitRate: 0.8, nodes: 1 }],
        ['msgs', 'database', 3, 1, 'Messages', { engine: 'nosql', shards: 3, replicas: 1, writeCapacity: 5000, readCapacity: 8000, writeMs: 3 }],
        ['q', 'queue', 3, 2, 'Delivery queue', { partitions: 64, throughput: 50000 }],
        ['w', 'worker', 4, 2, 'Delivery workers', { instances: 40, capacityRps: 250, p50Ms: 20, p99Ms: 80 }],
        ['inbox', 'database', 5, 2, 'Inboxes', { engine: 'nosql', shards: 16, replicas: 1, writeCapacity: 15000, readCapacity: 10000, writeMs: 2 }],
      ],
      [
        ['m', 'lb'],
        ['lb', 'chat'],
        ['chat', 'hist'],
        ['chat', 'msgs'],
        ['chat', 'q'],
        ['q', 'w'],
        ['w', 'inbox', 25],
      ],
    ),
  'video-upload': () =>
    build(
      'ref',
      [
        ['p', 'client', 0, 1],
        ['cdn', 'cdn', 1, 1, 'CDN', { hitRate: 0.95 }],
        ['lb', 'loadBalancer', 2, 1, 'LB', { instances: 2 }],
        ['api', 'service', 3, 1, 'Video API', { instances: 4, capacityRps: 800, p50Ms: 15, p99Ms: 60 }],
        ['s3', 'objectStorage', 4, 0, 'Video store', { storageTb: 50 }],
        ['q', 'queue', 4, 2, 'Jobs', { engine: 'sqs', partitions: 256 }],
        ['tc', 'worker', 5, 2, 'Transcoders', { instances: 180, capacityRps: 1, p50Ms: 4000, p99Ms: 9000 }],
        ['meta', 'database', 6, 2, 'Metadata', { replicas: 1 }],
      ],
      [
        ['p', 'cdn'],
        ['cdn', 'lb'],
        ['lb', 'api'],
        ['api', 's3'],
        ['api', 'q'],
        ['q', 'tc'],
        ['tc', 's3'],
        ['tc', 'meta'],
      ],
    ),
  'public-api': () =>
    build(
      'ref',
      [
        ['i', 'client', 0, 1],
        ['gw', 'apiGateway', 1, 1, 'Gateway', { instances: 3, rateLimitRps: 18000 }],
        ['api', 'service', 2, 1, 'API', { instances: 30, capacityRps: 1000, p50Ms: 10, p99Ms: 50 }],
        ['cache', 'cache', 3, 0, 'Response cache', { hitRate: 0.8 }],
        ['partner', 'externalApi', 3, 1, 'Partner', { latencyMs: 60, p99Ms: 250, errorRate: 0.002, rateLimitRps: 9000 }],
      ],
      [
        ['i', 'gw'],
        ['gw', 'api'],
        ['api', 'cache'],
        ['api', 'partner'],
      ],
    ),
  'flash-sale': () =>
    build(
      'ref',
      [
        ['fans', 'client', 0, 1],
        ['cdn', 'cdn', 1, 1, 'CDN', { hitRate: 0.6 }],
        ['lb', 'loadBalancer', 2, 1, 'LB', { instances: 2 }],
        ['shop', 'service', 3, 1, 'Ticket service', { instances: 20, capacityRps: 800, p50Ms: 20, p99Ms: 80, autoscale: true, minInstances: 20, maxInstances: 40, scaleDelaySec: 60 }],
        ['cache', 'cache', 4, 0, 'Event cache', { hitRate: 0.9 }],
        ['q', 'queue', 4, 2, 'Orders', { partitions: 16 }],
        ['w', 'worker', 5, 2, 'Order workers', { instances: 10, capacityRps: 250, autoscale: false }],
        ['inventory', 'database', 6, 1, 'Inventory DB', { replicas: 1, shards: 2, readCapacity: 5000, writeCapacity: 1500 }],
      ],
      [
        ['fans', 'cdn'],
        ['cdn', 'lb'],
        ['lb', 'shop'],
        ['shop', 'cache'],
        ['shop', 'inventory', 1, 'read'],
        ['shop', 'q'],
        ['q', 'w'],
        ['w', 'inventory'],
      ],
    ),
}

