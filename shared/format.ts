// Number formatting shared by the UI, insights and challenge feedback.

export function fmtNum(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '∞'
  const a = Math.abs(v)
  if (a >= 1e9) return `${+(v / 1e9).toFixed(digits)}B`
  if (a >= 1e6) return `${+(v / 1e6).toFixed(digits)}M`
  if (a >= 1e3) return `${+(v / 1e3).toFixed(digits)}k`
  if (a >= 100 || a === 0) return `${Math.round(v)}`
  return `${+v.toFixed(digits)}`
}

export function fmtRps(v: number): string {
  return `${fmtNum(v)} rps`
}

export function fmtMs(v: number): string {
  if (!Number.isFinite(v)) return '∞'
  if (v >= 10000) return `${+(v / 1000).toFixed(1)} s`
  if (v >= 1000) return `${+(v / 1000).toFixed(2)} s`
  if (v >= 100) return `${Math.round(v)} ms`
  if (v >= 10) return `${+v.toFixed(1)} ms`
  return `${+v.toFixed(2)} ms`
}

export function fmtPct(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—'
  const p = v * 100
  if (p > 0 && p < 0.01) return '<0.01%'
  return `${+p.toFixed(p < 1 ? 2 : digits)}%`
}

export function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return '—'
  if (v >= 1e6) return `$${+(v / 1e6).toFixed(2)}M`
  if (v >= 10000) return `$${+(v / 1000).toFixed(1)}k`
  return `$${Math.round(v).toLocaleString('en-US')}`
}

export function fmtSec(v: number): string {
  if (!Number.isFinite(v) || v >= 9999) return '∞'
  if (v >= 3600) return `${+(v / 3600).toFixed(1)} h`
  if (v >= 120) return `${Math.round(v / 60)} min`
  if (v >= 10) return `${Math.round(v)} s`
  return `${+v.toFixed(1)} s`
}
