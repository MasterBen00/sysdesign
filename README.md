# System Design Playground

**design.baniamin.com** · Design system architectures on a canvas, then stress-test them with a live queueing simulation.

Drag in clients, DNS, CDNs, load balancers, gateways, services, caches, databases, queues, workers, object storage, search and third-party APIs. Wire the request flow, pick a traffic shape and press play: edges animate with flow, nodes fill green → amber → red, and a metrics dock charts throughput, p50/p95/p99 latency, error rate and an estimated monthly cost. Bottleneck insights explain what broke in plain English. Six challenges are graded by the same simulator.

No accounts. Designs autosave in the browser; share links are read-only snapshots anyone can remix.

## Features

- **Canvas editor** (Vue Flow): infinite pan/zoom, 24px snap grid, minimap, drag from the palette or click to add next to the selection (auto-connected), drag between handles to connect, box select (Shift+drag), multi-select, copy/paste/duplicate, delete, undo/redo, keyboard shortcuts.
- **13 components** with editable properties; edges have a **fan-out** (calls per request, e.g. 25 inbox writes per message, or 0.01 for batching) and can carry **all / reads only / writes only** (send reads to a DB and writes to a queue).
- **Simulation** with steady, spike, daily and ramp traffic, 1×–8× playback, step, reset, and **live edits while running** (instances, backlogs and the clock carry over).
- **Outage comparison** runs a healthy baseline and a timed component failure against identical seeded traffic. Compare successful-request p99, dropped requests and time to recover after the component returns.
- **Metrics**: throughput (offered vs served), latency percentiles, errors vs throttled, estimated monthly cost, a per-component table, and an editable price table.
- **Insights**: saturated read/write paths, autoscaling hitting its max or booting too slowly, low cache hit rates and thundering herds, queue lag and consumer slots, third-party rate limits and error leakage, what drives p99, single points of failure, idle spend, cycles and orphans.
- **Challenges**: URL shortener, news feed, group chat, video upload pipeline, rate-limited public API and flash sale. Each has a brief, goals, hints, a starting design that doesn't cope, and a "Check my design" screen with a score, stars and per-goal feedback. Progress is kept in `localStorage`.
- **Templates**: classic web app, read-heavy content site, async write pipeline, e-commerce checkout, fragile monolith.
- **Save and share**: autosave, JSON export/import, PNG/SVG export of the whole graph, Mermaid flowchart export (`.mmd`), share by link (`/d/<id>`, read-only) with Remix.
- Dark and light themes ("Midnight Signal"), desktop-first; tablets work; phones can view and run shared designs and read challenge briefs.

## How the simulation works

The engine (`shared/sim/`) is pure TypeScript with no DOM, deterministic for a given design and seed (mulberry32 PRNG), and unit-tested. It advances in ticks of one simulated second, each with two passes.

### 1. Fluid pass (load, queues, errors)

Request rates, split into reads and writes, flow from clients through the graph in topological order (back edges of cycles are ignored and reported).

- **Every component is an M/M/c station.** Capacity μ·c comes from its properties (instances × per-instance capacity, nodes × ops/node, shards × replicas × reads/node, and so on). The number of servers c is capacity × mean service time, so a 500 rps instance with a 20 ms service time behaves like about 10 parallel workers.
- **Queueing delay** uses Sakasegawa's approximation of Erlang C:
  `Wq ≈ S · ρ^(√(2(c+1)) − 1) / (c · (1 − ρ))`. It is exact for c = 1 and steep near ρ = 1. The probability of waiting at all is the same ρ term, and the conditional wait is exponential with rate c(1 − ρ)/S.
- **Overload** builds a fluid backlog, `backlog += (λ − μc) · dt`, capped at what can be served within the client timeout (default 3 s). Arrivals beyond that time out and count as errors. Near (but below) saturation, the steady-state probability that the wait exceeds the timeout also fails a small fraction.
- **Routing.** Clients, DNS, CDNs, load balancers and gateways *split* traffic across their targets. Load balancers split evenly (round robin), by capacity (least connections), with per-tick noise (random), or with a fixed per-target skew (IP hash). Services and workers *call* every dependency, grouped by kind: two DB shards connected to one service share the load, while a DB plus a search cluster are both called. Stores and external APIs are leaves.
- **Caches and CDNs** short-circuit reads at their hit rate; writes pass through. Cache lookups that time out on an overloaded cache fall through to the store as misses (a thundering herd). A cache reached from a service sits in front of all of that service's read dependencies; a cache with its own outgoing edge acts as read-through.
- **Databases.** Writes go to each shard's primary. With read replicas, reads are served only by the replicas (separate read/write pools). Without replicas, one pool serves both, with writes weighted by the read/write capacity ratio. Shards divide everything.
- **Queues** accept publishes up to their max rate and buffer up to a max backlog (more fails). They are drained by consumers at the consumers' own capacity, so workers never overload. Consumer slots (partitions) cap how many consumer instances work in parallel. Messages whose processing fails downstream are retried (at-least-once). Publishing adds only publish latency to the request; processing is async and shows up as **lag**.
- **Rate limits.** An API gateway's limit *throttles* (429, reported separately from errors). An external API's limit and its error rate are errors you inherit.
- **Autoscaling** (services and workers) targets a utilisation; new instances join after the boot delay. Workers also size for their queue's backlog (clear it in about 30 s). Scale-down is gradual after 30 s below target.
- **End-to-end success and throttle rates** are folded up the call tree analytically, including fan-out (k calls all have to succeed).

### 2. Monte Carlo pass (latency percentiles)

About 240 synthetic requests per tick walk the same call tree using the pass-1 probabilities. Each component adds a log-normal service time fitted to its p50/p99, plus an exponential queue wait (when the request waits) and the deterministic backlog wait. Client network round trips are added: short to a CDN edge, longer and region-dependent to the origin. Fan-out calls run in parallel, so the slowest sampled call counts. Percentiles come from a 5-tick sliding window. Time spent per component in the slowest 1% gives the "p99 driven by …" attribution.

### Cost

`DEFAULT_PRICES` in `shared/sim/cost.ts`: a monthly price per billable unit (instance, node, broker, TB stored) plus a price per million requests, using the current instance counts and request rates. These are rough on-demand, single-region ballparks, clearly labelled as estimates and editable in the Cost tab (per design).

### Assumptions and limits

- Fluid approximation: rates, not individual requests, drive load; one-second ticks smooth sub-second bursts.
- Poisson arrivals and exponential-ish service (M/M/c) everywhere; real systems have heavier tails and correlated load.
- Callers don't hold threads while waiting on dependencies, so a slow DB doesn't exhaust app-server concurrency (it does add latency).
- Read/write mix only; no per-endpoint modelling, payload sizes, bandwidth, connection pools or retries with backoff from clients. The outage comparison models one timed component failure with load-balancer failover. Single points of failure are also flagged structurally.
- Cache hit rates are inputs, not derived from memory size and key distribution.
- A "daily" curve compresses a day into one cycle, so boot delays feel relatively long.

## Architecture

```
shared/                 pure TS, used by the app, the Worker and the tests
  sim/types.ts          Design / tick result types
  sim/catalog.ts        components, properties, defaults
  sim/queueing.ts       M/M/c maths (Sakasegawa), log-normal helpers
  sim/engine.ts         Simulation: fluid + Monte Carlo passes, autoscaling, live-edit adopt()
  sim/summary.ts        RunRecorder, runSimulation() (headless)
  sim/insights.ts       structural + runtime insights
  sim/cost.ts, traffic.ts, rng.ts
  challenges.ts         6 challenges, goals, checkChallenge()
  templates.ts          reference architectures
  design.ts             validation/normalisation of untrusted designs
  mermaid.ts            design to Mermaid flowchart
worker/index.ts         Hono: POST /api/designs, GET /api/designs/:id (KV)
src/                    Vue 3 SPA
  composables/editor.ts Vue Flow store + design meta, undo/redo, autosave
  composables/sim.ts    playback loop, chart history, sliding-window insights
  components/editor/    canvas, nodes, edges, palette, inspector, metrics dock, modals
  pages/                landing (live demo), playground, challenges, shared view
test/                   Vitest: engine, challenges (with reference solutions), insights, validation
```

One Cloudflare Worker serves the SPA from static assets (SPA fallback for `/play`, `/challenges/*`, `/d/*`) and runs only `/api/*`. Shared designs are validated and normalised server-side, content-addressed (id = hash of the normalised JSON, so sharing the same design twice gives the same link), capped at 256 KB, rate limited to 10 shares per minute per IP, and stored in KV for a year. The simulation runs entirely in the browser.

## Local development

Requires Node 22+ and npm.

```bash
npm install
npm run dev        # Vite + the Worker (KV and rate limiter emulated locally) on http://localhost:5173
npm test           # unit tests
npm run typecheck  # vue-tsc
npm run build      # typecheck + client + Worker build into dist/
```

`npm run cf-typegen` regenerates `worker-configuration.d.ts` after changing `wrangler.jsonc`.

## Deploy to Cloudflare (Workers Free plan)

In the Cloudflare dashboard: **Workers & Pages → Create → Import a repository** (deploy as a **Worker**, not Pages):

- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Environment variable: `NODE_VERSION=22`

`wrangler.jsonc` already declares:

- the custom domain `design.baniamin.com` (`routes` with `custom_domain: true`; Cloudflare creates DNS and the certificate);
- the `DESIGNS` KV namespace **without an id**, so the first deploy creates it automatically. If your wrangler version doesn't provision it, run `npx wrangler kv namespace create DESIGNS` and paste the id into `kv_namespaces`;
- a Rate Limiting binding (`SHARE_LIMITER`, 10/min), available on the Free plan;
- `build.command: npm run build:only`, so a bare `npx wrangler deploy` from a clean checkout also builds first.

From your machine instead: `npx wrangler login`, then `npm run deploy`.

---

Made by [Baniamin Shams](https://baniamin.com).

## Licence

The code is open source under the [MIT licence](LICENSE).
