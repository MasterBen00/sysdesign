// Bottleneck insights: plain-English explanations of what broke and what to try.
// Structural checks work on the design alone; runtime checks read a RunSummary.

import { CATALOG } from './catalog'
import { analyseGraph } from './engine'
import { fmtMs, fmtNum, fmtPct, fmtSec, fmtUsd } from '../format'
import type { RunSummary } from './summary'
import type { Design, DesignNode } from './types'

export type Severity = 'critical' | 'warning' | 'info' | 'good'

export interface Insight {
  id: string
  severity: Severity
  title: string
  detail: string
  nodeId?: string
}

const ORDER: Record<Severity, number> = { critical: 0, warning: 1, info: 2, good: 3 }

function n(node: DesignNode, key: string): number {
  return Number(node.props[key] ?? 0)
}

export function analyseDesign(design: Design, summary: RunSummary | null): Insight[] {
  const out: Insight[] = []
  const add = (i: Insight) => out.push(i)
  const byId = new Map(design.nodes.map((x) => [x.id, x]))
  const graph = analyseGraph(design)
  const reachable = new Set([...graph.reachable].map((i) => design.nodes[i].id))
  const outs = (id: string) => design.edges.filter((e) => e.source === id)
  const ins = (id: string) => design.edges.filter((e) => e.target === id)
  const label = (x: DesignNode) => x.label || CATALOG[x.kind].name

  // ---- structure -----------------------------------------------------------
  const clients = design.nodes.filter((x) => x.kind === 'client')
  if (design.nodes.length === 0) {
    add({ id: 'empty', severity: 'info', title: 'Start by dragging Clients onto the canvas', detail: 'Then add the components requests flow through and connect them from left to right.' })
    return out
  }
  if (clients.length === 0) add({ id: 'no-client', severity: 'critical', title: 'No traffic source', detail: 'Add a Clients node: that is where requests start.' })
  for (const c of clients) {
    if (outs(c.id).length === 0) add({ id: `client-alone-${c.id}`, severity: 'critical', title: `${label(c)} is not connected`, detail: 'Drag from its right handle to the first component requests hit (DNS, CDN or a load balancer).', nodeId: c.id })
  }
  if (graph.backEdges.size > 0) add({ id: 'cycle', severity: 'warning', title: 'Cycle in the request flow', detail: `${graph.backEdges.size} connection(s) loop back upstream and are ignored by the simulator. Requests should flow one way.` })
  for (const x of design.nodes) {
    if (x.kind !== 'client' && !reachable.has(x.id)) add({ id: `orphan-${x.id}`, severity: 'info', title: `${label(x)} receives no traffic`, detail: 'Nothing upstream connects to it, so it is idle (but still costs money).', nodeId: x.id })
  }
  for (const x of design.nodes) {
    if (!reachable.has(x.id)) continue
    if ((x.kind === 'database' || x.kind === 'search' || x.kind === 'externalApi' || x.kind === 'objectStorage') && outs(x.id).length > 0)
      add({ id: `leaf-out-${x.id}`, severity: 'info', title: `Connections out of ${label(x)} are ignored`, detail: 'Stores and external APIs are end points in this model. Have a service or worker call the next component instead.', nodeId: x.id })
    if (x.kind === 'queue' && outs(x.id).length === 0)
      add({ id: `queue-no-consumer-${x.id}`, severity: 'critical', title: `${label(x)} has no consumers`, detail: 'Messages pile up forever. Connect it to Workers that process them.', nodeId: x.id })
  }

  // single points of failure
  for (const x of design.nodes) {
    if (!reachable.has(x.id) || ins(x.id).length === 0) continue
    if ((x.kind === 'loadBalancer' || x.kind === 'apiGateway') && n(x, 'instances') <= 1)
      add({ id: `spof-${x.id}`, severity: 'warning', title: `Single point of failure: one ${x.kind === 'loadBalancer' ? 'load balancer' : 'gateway'}`, detail: `If ${label(x)} goes down, everything behind it does too. Run at least 2 instances.`, nodeId: x.id })
    if (x.kind === 'service' && (x.props.autoscale ? n(x, 'minInstances') : n(x, 'instances')) <= 1)
      add({ id: `spof-${x.id}`, severity: 'warning', title: `Single point of failure: ${label(x)} runs one instance`, detail: 'A deploy or crash takes it offline. Run 2+ instances behind a load balancer.', nodeId: x.id })
    if (x.kind === 'database' && n(x, 'replicas') === 0)
      add({ id: `spof-${x.id}`, severity: 'warning', title: `Single point of failure: ${label(x)} has no replica`, detail: 'A primary failure means downtime and possible data loss. Add at least one replica for failover (it also serves reads).', nodeId: x.id })
  }

  // read-heavy without any cache
  const readHeavy = clients.some((c) => n(c, 'readRatio') >= 0.8)
  const hasCache = design.nodes.some((x) => (x.kind === 'cache' || x.kind === 'cdn') && reachable.has(x.id))
  const hasDb = design.nodes.some((x) => x.kind === 'database' && reachable.has(x.id))
  if (readHeavy && !hasCache && hasDb) add({ id: 'no-cache', severity: 'info', title: 'Read-heavy traffic with no cache', detail: 'Most requests are reads. A Redis cache in front of the database (or a CDN for public content) would take most of that load off.' })

  if (!summary) return sortInsights(out)

  // ---- runtime --------------------------------------------------------------
  const agg = summary.nodes
  let problems = 0
  for (const x of design.nodes) {
    const a = agg[x.id]
    if (!a || a.ticks === 0) continue
    const avgLoad = a.sumLoad / a.ticks
    const failing = a.peakErrorRate > 0.01 || a.peakLoad >= 1
    const L = label(x)
    switch (x.kind) {
      case 'database': {
        const shards = n(x, 'shards')
        const reps = n(x, 'replicas')
        if (a.peakWriteLoad >= 0.9) {
          problems++
          const writeCap = shards * n(x, 'writeCapacity')
          add({
            id: `db-writes-${x.id}`,
            severity: a.peakWriteLoad >= 1 ? 'critical' : 'warning',
            title: `${L} writes saturated at ${fmtNum(writeCap * Math.min(1, a.peakWriteLoad))} rps`,
            detail: `Writes peaked at ${fmtPct(a.peakWriteLoad, 0)} of primary capacity (${shards} shard${shards > 1 ? 's' : ''} × ${fmtNum(n(x, 'writeCapacity'))}/s). Replicas don't help writes: put a queue in front to absorb bursts, or shard to spread them.`,
            nodeId: x.id,
          })
        }
        if (a.peakReadLoad >= 0.9 && reps > 0) {
          problems++
          add({
            id: `db-reads-${x.id}`,
            severity: a.peakReadLoad >= 1 ? 'critical' : 'warning',
            title: `${L} read replicas saturated`,
            detail: `Reads peaked at ${fmtPct(a.peakReadLoad, 0)} of ${reps} replica${reps > 1 ? 's' : ''} × ${shards} shard(s). Add replicas, or a cache to stop reads reaching the database.`,
            nodeId: x.id,
          })
        } else if (reps === 0 && a.peakLoad >= 0.9 && a.peakWriteLoad < 0.9) {
          problems++
          add({
            id: `db-primary-${x.id}`,
            severity: a.peakLoad >= 1 ? 'critical' : 'warning',
            title: `${L} saturated at ${fmtNum(a.arrivalAtPeak / Math.max(1, a.peakLoad))} rps`,
            detail: `The single primary serves every read and write and peaked at ${fmtPct(a.peakLoad, 0)} load. Add read replicas or a cache for reads; a queue or sharding for writes.`,
            nodeId: x.id,
          })
        }
        break
      }
      case 'service':
      case 'loadBalancer':
      case 'apiGateway':
      case 'search':
      case 'objectStorage': {
        if (failing) {
          problems++
          const cap = x.kind === 'search' ? n(x, 'nodes') * n(x, 'capacityRps') : x.kind === 'objectStorage' ? n(x, 'capacityRps') : a.maxInstances * n(x, 'capacityRps')
          let advice = 'Add capacity.'
          if (x.kind === 'service') {
            if (x.props.autoscale && a.maxInstances >= n(x, 'maxInstances')) advice = `Autoscaling hit its max of ${n(x, 'maxInstances')} instances. Raise the max, or cut work per request with a cache.`
            else if (x.props.autoscale) advice = `Autoscaling reacted, but new instances take ${n(x, 'scaleDelaySec')} s to boot. Keep more warm headroom (higher min, lower target) or buffer with a queue.`
            else advice = 'Add instances or turn on autoscaling. A cache in front of slow dependencies also frees capacity.'
          } else if (x.kind === 'objectStorage') advice = 'Spread keys over more prefixes or serve reads through a CDN.'
          else if (x.kind === 'search') advice = 'Add search nodes, or cache popular queries.'
          else advice = 'Add instances.'
          add({
            id: `sat-${x.id}`,
            severity: 'critical',
            title: `${L} saturated at ${fmtNum(Math.min(a.arrivalAtPeak, cap))} rps`,
            detail: `Load peaked at ${fmtPct(a.peakLoad, 0)} of capacity and ${fmtPct(a.peakErrorRate)} of its requests failed (timeouts once the queue grew past the ${fmtMs(design.settings.timeoutMs)} client timeout). ${advice}`,
            nodeId: x.id,
          })
        } else if (a.peakLoad >= 0.85) {
          add({ id: `hot-${x.id}`, severity: 'warning', title: `${L} is running hot`, detail: `Peak load ${fmtPct(a.peakLoad, 0)}: queueing delay climbs steeply above ~80%, and there's no headroom for a spike or a lost instance.`, nodeId: x.id })
        }
        break
      }
      case 'cache': {
        if (failing) {
          problems++
          add({ id: `cache-sat-${x.id}`, severity: 'critical', title: `${L} overloaded: misses fall through`, detail: `Lookups that time out are treated as misses and hit the store behind it, a thundering herd. Add cache nodes (peak ${fmtPct(a.peakLoad, 0)} load).`, nodeId: x.id })
        }
        const hr = n(x, 'hitRate')
        if (hr < 0.6) {
          add({ id: `cache-hit-${x.id}`, severity: 'warning', title: `Cache hit rate too low (${fmtPct(hr, 0)})`, detail: `${fmtPct(1 - hr, 0)} of reads still reach the database. Cache more of the working set (more memory, longer TTLs) or cache at a coarser grain.`, nodeId: x.id })
        }
        break
      }
      case 'queue': {
        if (a.peakErrorRate > 0.005) {
          problems++
          add({ id: `queue-full-${x.id}`, severity: 'critical', title: `${L} rejected publishes`, detail: `Publishes beyond the max rate (${fmtNum(n(x, 'throughput'))}/s) or a full buffer fail. Raise throughput or add consumers.`, nodeId: x.id })
        }
        if (a.peakLagSec > 30) {
          problems++
          const consumers = outs(x.id).map((e) => byId.get(e.target)).filter((c): c is DesignNode => !!c)
          const consumerInstances = consumers.reduce((acc, c) => acc + (agg[c.id]?.maxInstances ?? n(c, 'instances')), 0)
          const slots = n(x, 'partitions')
          const capped = consumerInstances > slots
          add({
            id: `queue-lag-${x.id}`,
            severity: summary.finalLagSec > 30 ? 'critical' : 'warning',
            title: `Consumers can't keep up: lag peaked at ${fmtSec(a.peakLagSec)}`,
            detail: capped
              ? `${consumerInstances} consumer instances but only ${slots} consumer slots (partitions): the rest sit idle. Add partitions.`
              : `The backlog grows faster than ${L}'s consumers drain it. Add worker instances or autoscale them on queue depth.`,
            nodeId: x.id,
          })
        }
        break
      }
      case 'externalApi': {
        if (a.peakLoad >= 1) {
          problems++
          add({ id: `ext-limit-${x.id}`, severity: 'critical', title: `${L} rate limit exceeded`, detail: `You called it at up to ${fmtNum(a.peakArrival)} rps against a ${fmtNum(n(x, 'rateLimitRps'))} rps limit. Cache its responses, batch calls, or move them behind a queue.`, nodeId: x.id })
        } else if (n(x, 'errorRate') >= 0.01 && summary.errorRate > 0.002) {
          add({ id: `ext-errors-${x.id}`, severity: 'warning', title: `${L} errors leak to your users`, detail: `It fails ${fmtPct(n(x, 'errorRate'))} of calls and every failure becomes yours. Add retries with backoff, a fallback, or call it asynchronously.`, nodeId: x.id })
        }
        break
      }
      case 'worker': {
        if (a.peakLoad >= 0.99 && x.props.autoscale && a.maxInstances >= n(x, 'maxInstances'))
          add({ id: `worker-max-${x.id}`, severity: 'warning', title: `${L} pinned at max instances`, detail: `Autoscaling reached ${n(x, 'maxInstances')} instances and the workers are busy 100% of the time.`, nodeId: x.id })
        break
      }
    }
    // idle and expensive
    const avgCost = a.sumCost / a.ticks
    const loadless = x.kind === 'externalApi' || x.kind === 'cdn' || x.kind === 'dns' || x.kind === 'client' || x.kind === 'queue'
    if (avgLoad < 0.1 && avgCost > 300 && a.peakLoad < 0.3 && !loadless)
      add({ id: `idle-${x.id}`, severity: 'info', title: `${L} is mostly idle`, detail: `Average load ${fmtPct(avgLoad, 0)} for about ${fmtUsd(avgCost)}/month. You could scale it down.`, nodeId: x.id })
  }

  // p99 driver
  if (summary.p99Driver && summary.p99 > 0) {
    const d = byId.get(summary.p99Driver.nodeId)
    if (d && summary.p99Driver.share > 0.3) {
      const share = fmtPct(summary.p99Driver.share, 0)
      let advice = ''
      switch (d.kind) {
        case 'externalApi':
          advice = 'Call it asynchronously, cache its responses, or set a tight timeout with a fallback.'
          break
        case 'client':
          advice = 'That is network round trip. A CDN (or more regions) moves responses closer to users.'
          break
        case 'database':
          advice = 'Queueing at the database dominates. Cache reads, add replicas, or shard.'
          break
        case 'service':
        case 'worker':
          advice = 'Lower its p99 (slow code paths, GC) or add instances to cut queueing.'
          break
        default:
          advice = 'Look at its latency and load.'
      }
      add({ id: 'p99-driver', severity: summary.p99 > 500 ? 'warning' : 'info', title: `p99 (${fmtMs(summary.p99)}) driven by ${d.kind === 'client' ? 'network round trips' : label(d)}`, detail: `${share} of the time in the slowest 1% of requests is spent there. ${advice}`, nodeId: d.id })
    }
  }

  // throttling
  if (summary.throttledRate > 0.005)
    add({ id: 'throttled', severity: 'info', title: `${fmtPct(summary.throttledRate)} of requests were rate limited (429)`, detail: 'The gateway shed load on purpose to protect the backend. Clients should back off and retry.' })

  if (problems === 0 && summary.errorRate < 0.001 && !out.some((i) => i.severity === 'critical'))
    add({ id: 'healthy', severity: 'good', title: 'Healthy under this load', detail: `Error rate ${fmtPct(summary.errorRate)}, p99 ${fmtMs(summary.p99)}, about ${fmtUsd(summary.avgCost)}/month. Try a spike or more traffic to find the next bottleneck.` })

  return sortInsights(out)
}

function sortInsights(list: Insight[]): Insight[] {
  const seen = new Set<string>()
  return list.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true))).sort((a, b) => ORDER[a.severity] - ORDER[b.severity])
}
