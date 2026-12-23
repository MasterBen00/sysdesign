import { describe, expect, it } from 'vitest'
import { emptyDesign, makeEdge, makeNode } from '../shared/design'
import { escapeLabel, toMermaid } from '../shared/mermaid'
import { TEMPLATES, build } from '../shared/templates'

describe('Mermaid export', () => {
  it('writes nodes, edge direction, and read/write and fan-out labels', () => {
    const design = build(
      'Orders',
      [
        ['users', 'client', 0, 0, 'Users'],
        ['app', 'service', 1, 0, 'Order API'],
        ['db', 'database', 2, 0, 'Postgres'],
        ['q', 'queue', 2, 1, 'Events'],
      ],
      [
        ['users', 'app'],
        ['app', 'db', 3, 'read'],
        ['app', 'q', 0.01, 'write'],
        ['app', 'users', 2],
      ],
    )
    expect(toMermaid(design).split('\n')).toEqual([
      '---',
      'title: "Orders"',
      '---',
      'flowchart LR',
      '  n1(["Users<br/>Clients"])',
      expect.stringMatching(/^ {2}n2\["Order API<br\/>.+"\]$/),
      expect.stringMatching(/^ {2}n3\[\("Postgres<br\/>.+"\)\]$/),
      expect.stringMatching(/^ {2}n4\[\["Events<br\/>.+"\]\]$/),
      '  n1 --> n2',
      '  n2 -->|"reads · ×3"| n3',
      '  n2 -.->|"writes · ×0.01"| n4',
      '  n2 -->|"×2"| n1',
      '',
    ])
  })

  it('escapes labels', () => {
    expect(escapeLabel('Order API (v2), user_db/eu-1')).toBe('Order API (v2), user_db/eu-1')
    expect(escapeLabel('Café 東京')).toBe('Café 東京')
    expect(escapeLabel('a "b" <i> & #1; `c`')).toBe('a #34;b#34; #60;i#62; #38; #35;1#59; #96;c#96;')
    expect(escapeLabel('x"]\n  n1 --> n9\u2028')).toBe('x#34;#93; n1 --#62; n9')
    expect(escapeLabel('%%{init: {}}%%')).not.toMatch(/[%{}:]/)
    expect(escapeLabel('🚀')).toBe('#128640;')
    expect(escapeLabel('1. API')).toBe('1.\u00a0API')
  })

  it('never uses design ids, and keeps odd names on one line', () => {
    const design = emptyDesign('A "quoted"\n---\ntitle')
    design.nodes = [makeNode('service', 0, 0, {}, 'A', 'end'), makeNode('service', 0, 0, {}, '', 'x"] --> y')]
    design.edges = [makeEdge('end', 'x"] --> y'), makeEdge('end', 'missing')]
    const lines = toMermaid(design).split('\n')
    expect(lines[1]).toBe('title: "A \\"quoted\\"\\n---\\ntitle"')
    expect(lines.slice(4).join('\n')).not.toMatch(/end|missing|x"/)
    expect(lines.filter((line) => line.includes('-->'))).toEqual(['  n1 --> n2'])
  })

  it('exports every template and an empty design', () => {
    for (const template of TEMPLATES) {
      const design = template.build()
      const lines = toMermaid(design).trim().split('\n')
      expect(lines).toHaveLength(4 + design.nodes.length + design.edges.length)
    }
    expect(toMermaid(emptyDesign('Empty'))).toBe('---\ntitle: "Empty"\n---\nflowchart LR\n')
  })
})
