// Monthly cost estimate. Deliberately simple: a price per unit (instance/node/broker) per month
// plus a price per million requests, from an editable table. These are rough on-demand,
// single-region list-price ballparks, not quotes.

import type { ComponentKind, Design, DesignNode, PriceEntry, PriceTable } from './types'

export const SECONDS_PER_MONTH = 30 * 24 * 3600

export const DEFAULT_PRICES: PriceTable = {
  client: { unit: 0, perMillion: 0 },
  dns: { unit: 1, perMillion: 0.004 }, // lookups are cached by clients: ~1% of requests resolve
  cdn: { unit: 0, perMillion: 0.1 }, // committed-volume request pricing
  loadBalancer: { unit: 25, perMillion: 0.01 },
  apiGateway: { unit: 40, perMillion: 0.05 }, // self-hosted gateway (Kong / Envoy)
  service: { unit: 70, perMillion: 0 },
  cache: { unit: 12, perMillion: 0 },
  database: { unit: 260, perMillion: 0 },
  queue: { unit: 150, perMillion: 0.05 },
  worker: { unit: 60, perMillion: 0 },
  objectStorage: { unit: 23, perMillion: 0.5 },
  search: { unit: 180, perMillion: 0 },
  externalApi: { unit: 0, perMillion: 1 },
}

/** Extra monthly cost per GB of cache memory. */
export const CACHE_GB_PRICE = 6

export const PRICE_UNIT_LABEL: Record<ComponentKind, string> = {
  client: 'n/a',
  dns: 'zone',
  cdn: 'n/a',
  loadBalancer: 'instance',
  apiGateway: 'instance',
  service: 'instance',
  cache: 'node (+$6/GB)',
  database: 'node',
  queue: 'broker',
  worker: 'instance',
  objectStorage: 'TB stored',
  search: 'node',
  externalApi: 'n/a',
}

export function priceTable(design: Pick<Design, 'prices'>): PriceTable {
  const out = { ...DEFAULT_PRICES }
  for (const [k, v] of Object.entries(design.prices ?? {})) {
    const kind = k as ComponentKind
    if (out[kind] && v) out[kind] = { ...out[kind], ...(v as Partial<PriceEntry>) }
  }
  return out
}

/** Number of billable units for a node at a given instance count. */
export function billableUnits(node: DesignNode, instances: number): number {
  const n = (k: string) => Number(node.props[k] ?? 0)
  switch (node.kind) {
    case 'client':
    case 'cdn':
    case 'externalApi':
      return 0
    case 'dns':
      return 1
    case 'database':
      return n('shards') * (1 + n('replicas'))
    case 'cache':
    case 'search':
      return n('nodes')
    case 'queue':
      // one broker per ~25k msg/s of provisioned throughput, at least 3 for durability; SQS has none
      return node.props.engine === 'sqs' ? 0 : Math.max(3, Math.ceil(n('throughput') / 25000))
    case 'objectStorage':
      return n('storageTb')
    default:
      return instances
  }
}

/** Monthly cost of one node, given its instance count and the request rate it handles. */
export function nodeMonthlyCost(node: DesignNode, instances: number, rps: number, prices: PriceTable): number {
  const price = prices[node.kind]
  let cost = billableUnits(node, instances) * price.unit
  if (node.kind === 'cache') cost += Number(node.props.nodes ?? 1) * Number(node.props.memoryGb ?? 0) * CACHE_GB_PRICE
  // SQS has no brokers; bill it per request instead
  const perMillion = node.kind === 'queue' && node.props.engine === 'sqs' ? 0.4 : price.perMillion
  cost += ((rps * SECONDS_PER_MONTH) / 1e6) * perMillion
  return cost
}
