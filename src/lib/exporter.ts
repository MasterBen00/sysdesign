// Export the canvas as PNG / SVG and the design as JSON or Mermaid; import JSON back.

import { getRectOfNodes, getTransformForBounds, type GraphNode } from '@vue-flow/core'
import { normaliseDesign } from '@shared/design'
import { toMermaid } from '@shared/mermaid'
import type { Design } from '@shared/sim/types'

function slug(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'design'
  )
}

export function download(filename: string, href: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function exportJson(design: Design) {
  const blob = new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  download(`${slug(design.name)}.json`, url)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportMermaid(design: Design) {
  const blob = new Blob([toMermaid(design)], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  download(`${slug(design.name)}.mmd`, url)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function pickJsonFile(): Promise<Design> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return reject(new Error('No file chosen'))
      if (file.size > 512 * 1024) return reject(new Error('File is too large for a design'))
      try {
        resolve(normaliseDesign(JSON.parse(await file.text())))
      } catch (e) {
        reject(e instanceof Error ? e : new Error('Not a valid design file'))
      }
    }
    input.click()
  })
}

/**
 * Renders the graph (not the screen viewport) to an image: fits every node into a fixed-size
 * frame, so the export is the same whatever the current pan / zoom.
 */
export async function exportImage(format: 'png' | 'svg', nodes: GraphNode[], name: string) {
  const { toPng, toSvg } = await import('html-to-image')
  const el = document.querySelector<HTMLElement>('.vue-flow__transformationpane')
  if (!el || nodes.length === 0) throw new Error('Nothing to export yet')
  const bounds = getRectOfNodes(nodes)
  const pad = 48
  const width = Math.min(4000, Math.max(800, Math.round(bounds.width + pad * 2)))
  const height = Math.min(3000, Math.max(500, Math.round(bounds.height + pad * 2)))
  const t = getTransformForBounds(bounds, width, height, 0.2, 2, 0.08)
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--c-ink').trim() || '#07080d'
  const opts = {
    backgroundColor: bg,
    width,
    height,
    pixelRatio: 2,
    style: { width: `${width}px`, height: `${height}px`, transform: `translate(${t.x}px, ${t.y}px) scale(${t.zoom})` },
    filter: (node: HTMLElement) => !node.classList?.contains('no-export'),
  }
  const url = format === 'png' ? await toPng(el, opts) : await toSvg(el, opts)
  download(`${slug(name)}.${format}`, url)
}
