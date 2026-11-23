// localStorage helpers. Every access is guarded: private mode or blocked storage must not break the app.

import { normaliseDesign } from '@shared/design'
import type { Design } from '@shared/sim/types'

const PREFIX = 'sysdesign:'

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    /* storage full or blocked */
  }
}

export function removeKey(key: string) {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    /* ignore */
  }
}

export function loadDesign(key: string): Design | null {
  const raw = readJson<unknown>(key, null)
  if (!raw) return null
  try {
    return normaliseDesign(raw)
  } catch {
    return null
  }
}

export const PLAY_KEY = 'design:play'
export const challengeKey = (id: string) => `design:challenge:${id}`

export interface ChallengeProgress {
  best: number
  stars: number
  passed: boolean
  attempts: number
  lastAt: number
}

export function loadProgress(): Record<string, ChallengeProgress> {
  return readJson<Record<string, ChallengeProgress>>('progress', {})
}

export function recordAttempt(id: string, score: number, stars: number, passed: boolean): ChallengeProgress {
  const all = loadProgress()
  const prev = all[id]
  const next: ChallengeProgress = {
    best: Math.max(prev?.best ?? 0, score),
    stars: Math.max(prev?.stars ?? 0, stars),
    passed: (prev?.passed ?? false) || passed,
    attempts: (prev?.attempts ?? 0) + 1,
    lastAt: Date.now(),
  }
  all[id] = next
  writeJson('progress', all)
  return next
}
