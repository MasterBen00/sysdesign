// Turns a design into a Mermaid flowchart. Pure text, no DOM.

import { CATALOG } from './sim/catalog'
import type { ComponentKind, Design, DesignEdge } from './sim/types'

/** Shapes for the kinds that have a conventional one; everything else is a rectangle. */
const SHAPES: Partial<Record<ComponentKind, [open: string, close: string]>> = {
  client: ['([', '])'],
  cache: ['[(', ')]'],
  database: ['[(', ')]'],
  objectStorage: ['[(', ')]'],
  queue: ['[[', ']]'],
  externalApi: ['{{', '}}'],
}

/**
 * Makes user text safe inside a quoted Mermaid label. Letters, digits and a little punctuation stay
 * readable; everything else becomes an entity code, so text cannot end the label or start a directive.
 */
export function escapeLabel(text: string): string {
  return (
    text
      .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
      .trim()
      .replace(/[^\p{L}\p{M}\p{N} ._,()/+-]/gu, (c) => `#${c.codePointAt(0)};`)
      // Mermaid rejects labels that look like a Markdown list ("1. API"). A no-break space avoids that.
      .replace(/^(\d+[.)]|[-+]) /, '$1\u00a0')
  )
}

function edgeLabel(edge: DesignEdge): string {
  const parts: string[] = []
  if (edge.only) parts.push(edge.only === 'read' ? 'reads' : 'writes')
  if (edge.fanout && edge.fanout !== 1) parts.push(`×${edge.fanout}`)
  return parts.join(' · ')
}

export function toMermaid(design: Design): string {
  const lines: string[] = []
  const title = design.name.trim()
  // JSON strings are valid YAML, so any title is safe here.
  if (title) lines.push('---', `title: ${JSON.stringify(title)}`, '---')
  lines.push('flowchart LR')

  // Design ids can be any text (or a reserved word such as "end"), so number the nodes instead.
  const ids = new Map<string, string>()
  const kinds = new Map<string, ComponentKind>()
  design.nodes.forEach((node, i) => {
    const id = `n${i + 1}`
    ids.set(node.id, id)
    kinds.set(node.id, node.kind)
    const kindName = CATALOG[node.kind].name
    const label = escapeLabel(node.label)
    const text = !label || label.toLowerCase() === kindName.toLowerCase() ? kindName : `${label}<br/>${kindName}`
    const [open, close] = SHAPES[node.kind] ?? ['[', ']']
    lines.push(`  ${id}${open}"${text}"${close}`)
  })

  for (const edge of design.edges) {
    const source = ids.get(edge.source)
    const target = ids.get(edge.target)
    if (!source || !target) continue
    // Dotted into a queue: publishing is asynchronous, as on the canvas.
    const arrow = kinds.get(edge.target) === 'queue' ? '-.->' : '-->'
    const label = edgeLabel(edge)
    lines.push(`  ${source} ${arrow}${label ? `|"${label}"|` : ''} ${target}`)
  }
  return `${lines.join('\n')}\n`
}
