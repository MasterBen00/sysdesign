import { normaliseDesign } from '@shared/design'
import type { Design } from '@shared/sim/types'

async function errorOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string }
    return body.error ?? `Request failed (${res.status})`
  } catch {
    return `Request failed (${res.status})`
  }
}

export async function shareDesign(design: Design): Promise<{ id: string; url: string }> {
  const res = await fetch('/api/designs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(design) })
  if (!res.ok) throw new Error(await errorOf(res))
  const { id, path } = (await res.json()) as { id: string; path: string }
  return { id, url: `${location.origin}${path}` }
}

export async function fetchShared(id: string): Promise<Design> {
  const res = await fetch(`/api/designs/${encodeURIComponent(id)}`)
  if (!res.ok) throw new Error(await errorOf(res))
  return normaliseDesign(await res.json())
}
