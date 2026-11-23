// Core data types shared by the editor, the simulation engine, the challenge checker and the Worker.

export type ComponentKind =
  | 'client'
  | 'dns'
  | 'cdn'
  | 'loadBalancer'
  | 'apiGateway'
  | 'service'
  | 'cache'
  | 'database'
  | 'queue'
  | 'worker'
  | 'objectStorage'
  | 'search'
  | 'externalApi'

export type PropValue = number | string | boolean
export type Props = Record<string, PropValue>

export interface DesignNode {
  id: string
  kind: ComponentKind
  label: string
  position: { x: number; y: number }
  props: Props
}

export interface DesignEdge {
  id: string
  source: string
  target: string
  /** Calls made on this edge per request that crosses it (fan-out). Default 1. */
  fanout?: number
  /** Restrict the edge to one request class (e.g. reads to the DB, writes to a queue). */
  only?: 'read' | 'write'
}

export type TrafficPattern = 'steady' | 'spike' | 'daily' | 'ramp'

export interface TrafficConfig {
  pattern: TrafficPattern
  /** Multiplier applied at the top of a spike (spike pattern only). */
  spikeMultiplier: number
  /** Length of one pattern cycle in simulated seconds (the live run loops it). */
  durationSec: number
}

export interface SimSettings {
  /** Client-side request timeout. Requests waiting longer than this fail. */
  timeoutMs: number
  seed: number
}

export interface PriceEntry {
  /** USD per month per unit (instance, node, broker…). */
  unit: number
  /** USD per million requests handled. */
  perMillion: number
}
export type PriceTable = Record<ComponentKind, PriceEntry>

export interface Design {
  version: 1
  name: string
  nodes: DesignNode[]
  edges: DesignEdge[]
  traffic: TrafficConfig
  settings: SimSettings
  /** Optional overrides of the default price table. */
  prices?: Partial<Record<ComponentKind, Partial<PriceEntry>>>
}

export type RequestClass = 'read' | 'write'

export type NodeStatus = 'idle' | 'ok' | 'warn' | 'hot' | 'overload'

export interface NodeStats {
  /** Requests (or messages) arriving per second. */
  arrivalRps: number
  /** Requests successfully processed per second. */
  servedRps: number
  /** Capacity in requests per second at the current instance count. */
  capacityRps: number
  /** Load ÷ capacity, uncapped (values above 1 mean overload). */
  load: number
  /** min(load, 1): what the ring shows. */
  utilisation: number
  /** Fraction of arrivals that failed here (timeouts, rejections, injected errors). */
  errorRate: number
  /** Fraction of arrivals rejected on purpose by a rate limiter. */
  throttledRate: number
  /** Mean queueing delay in ms. */
  queueMs: number
  /** Requests waiting (sync backlog) or messages buffered (queue). */
  backlog: number
  instances: number
  /** Instances booting because of autoscaling. */
  pendingInstances: number
  status: NodeStatus
  /** Effective cache/CDN hit rate (after overload fall-through). */
  hitRate?: number
  /** Queue consumer lag in seconds. */
  lagSec?: number
  /** Read and write share of the load for databases. */
  readLoad?: number
  writeLoad?: number
  /** Estimated monthly cost of this component at the current size and traffic. */
  costMonthly: number
}

export interface EdgeStats {
  rps: number
  /** Error rate of the target node, for colouring. */
  errorRate: number
  async: boolean
}

export interface TickResult {
  t: number
  offeredRps: number
  /** Successful end-to-end requests per second. */
  throughput: number
  errorRate: number
  throttledRate: number
  p50: number
  p95: number
  p99: number
  costMonthly: number
  /** Largest queue consumer lag across queues (s). */
  maxLagSec: number
  nodes: Record<string, NodeStats>
  edges: Record<string, EdgeStats>
  /** Node id that dominates the slowest 1% of requests in the recent window. */
  p99Driver: { nodeId: string; share: number } | null
}
