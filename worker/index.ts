// One Worker: the Vue SPA is served from static assets; this handles /api/* only.
//   POST /api/designs      store a design, return its short read-only id
//   GET  /api/designs/:id  fetch a shared design
// Designs are content-addressed (id = hash of the normalised JSON), so sharing the same design
// twice returns the same link and a stored design can never change under a link.

import { Hono } from 'hono'
import { DesignError, MAX_DESIGN_BYTES, normaliseDesign } from '../shared/design'

const app = new Hono<{ Bindings: Env }>()

/** Shared designs live for a year after they were last shared. */
const TTL_SECONDS = 365 * 24 * 3600
const ID_RE = /^[0-9A-Za-z]{10}$/
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

async function contentId(json: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json)))
  let id = ''
  for (let i = 0; i < 10; i++) id += ALPHABET[digest[i] % 62]
  return id
}

app.use('/api/*', async (c, next) => {
  await next()
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('X-Robots-Tag', 'noindex')
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
})

app.post('/api/designs', async (c) => {
  const declared = Number(c.req.header('Content-Length') ?? 0)
  if (declared > MAX_DESIGN_BYTES) return c.json({ error: `Design too large (max ${MAX_DESIGN_BYTES / 1024} KB)` }, 413)
  const ip = c.req.header('CF-Connecting-IP') ?? 'local'
  const { success } = await c.env.SHARE_LIMITER.limit({ key: ip })
  if (!success) return c.json({ error: 'Too many shares, try again in a minute' }, 429)

  const text = await c.req.text()
  if (text.length > MAX_DESIGN_BYTES) return c.json({ error: `Design too large (max ${MAX_DESIGN_BYTES / 1024} KB)` }, 413)
  let design
  try {
    design = normaliseDesign(JSON.parse(text))
  } catch (e) {
    return c.json({ error: e instanceof DesignError ? e.message : 'Invalid JSON' }, 400)
  }
  if (design.nodes.length === 0) return c.json({ error: 'Add at least one component before sharing' }, 400)
  const json = JSON.stringify(design)
  const id = await contentId(json)
  await c.env.DESIGNS.put(`d:${id}`, json, { expirationTtl: TTL_SECONDS, metadata: { createdAt: Date.now(), name: design.name } })
  return c.json({ id, path: `/d/${id}` }, 201)
})

app.get('/api/designs/:id', async (c) => {
  const id = c.req.param('id')
  if (!ID_RE.test(id)) return c.json({ error: 'Not found' }, 404)
  const json = await c.env.DESIGNS.get(`d:${id}`)
  if (!json) return c.json({ error: 'This design does not exist or has expired' }, 404)
  return new Response(json, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // content-addressed, so it never changes
      'Cache-Control': 'public, max-age=3600',
    },
  })
})

app.get('/api/health', (c) => c.json({ ok: true }))
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))
app.notFound((c) => c.json({ error: 'Not found' }, 404))

export default app
