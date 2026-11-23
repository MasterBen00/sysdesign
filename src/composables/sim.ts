// Live playback of the simulation: steps the engine on animation frames at the chosen speed,
// keeps a rolling history for the charts, and recomputes insights over a sliding window.

import { computed, inject, onBeforeUnmount, provide, ref, shallowRef, watch, type InjectionKey } from 'vue'
import { Simulation } from '@shared/sim/engine'
import { analyseDesign, type Insight } from '@shared/sim/insights'
import { RunRecorder } from '@shared/sim/summary'
import type { TickResult } from '@shared/sim/types'
import type { Editor } from './editor'

export const HISTORY_TICKS = 240
const INSIGHT_WINDOW = 30
export const SPEEDS = [1, 2, 4, 8] as const

export function createSimRunner(editor: Editor) {
  const playing = ref(false)
  const speed = ref<number>(4)
  const tick = shallowRef<TickResult | null>(null)
  const history = shallowRef<TickResult[]>([])
  const insights = shallowRef<Insight[]>([])
  let sim: Simulation | null = null
  let simSig = ''
  let timer: ReturnType<typeof setInterval> | null = null
  let lastFrame = 0
  let acc = 0
  let sinceInsights = 0

  function structuralInsights() {
    insights.value = analyseDesign(editor.toDesign(), null)
  }

  function windowInsights() {
    const h = history.value
    if (!h.length) return structuralInsights()
    const rec = new RunRecorder()
    for (const r of h.slice(-INSIGHT_WINDOW)) rec.add(r)
    const last = h[h.length - 1]
    insights.value = analyseDesign(editor.toDesign(), rec.summary({ p50: last.p50, p95: last.p95, p99: last.p99 }, last.p99Driver))
  }

  function ensureSim() {
    const sig = editor.simSignature.value
    if (!sim) {
      sim = new Simulation(editor.toDesign())
      simSig = sig
    } else if (sig !== simSig) {
      // edited while running: rebuild and carry state over by node id
      const d = editor.toDesign()
      const next = new Simulation(d, { seed: d.settings.seed + Math.round(sim.t) })
      next.adopt(sim)
      sim = next
      simSig = sig
    }
    return sim
  }

  function stepOnce() {
    const r = ensureSim().step()
    tick.value = r
    const h = history.value
    history.value = h.length >= HISTORY_TICKS ? [...h.slice(h.length - HISTORY_TICKS + 1), r] : [...h, r]
    if (++sinceInsights >= 2) {
      sinceInsights = 0
      windowInsights()
    }
  }

  // A short timer rather than requestAnimationFrame: ticks are discrete (≤ 8 per second) and
  // the visuals animate in CSS, and a timer keeps running in background tabs.
  function frame() {
    if (!playing.value) return
    const now = performance.now()
    const dtReal = lastFrame ? Math.min(0.5, (now - lastFrame) / 1000) : 0
    lastFrame = now
    acc += dtReal * speed.value
    let steps = 0
    while (acc >= 1 && steps < 8) {
      stepOnce()
      acc -= 1
      steps++
    }
  }

  function play() {
    if (playing.value) return
    playing.value = true
    lastFrame = 0
    acc = 1 // first tick right away
    frame()
    timer = setInterval(frame, 40)
  }
  function pause() {
    playing.value = false
    if (timer) clearInterval(timer)
    timer = null
    if (history.value.length) windowInsights()
  }
  function toggle() {
    if (playing.value) pause()
    else play()
  }
  function step() {
    pause()
    stepOnce()
    windowInsights()
  }
  function reset() {
    pause()
    sim = null
    tick.value = null
    history.value = []
    structuralInsights()
  }

  // Insights for the design alone, when nothing has run yet.
  let insightTimer: ReturnType<typeof setTimeout> | null = null
  watch(
    () => editor.simSignature.value,
    () => {
      if (insightTimer) clearTimeout(insightTimer)
      insightTimer = setTimeout(() => {
        if (!history.value.length) structuralInsights()
        else if (!playing.value) windowInsights()
      }, 200)
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    if (timer) clearInterval(timer)
    if (insightTimer) clearTimeout(insightTimer)
    timer = null
    playing.value = false
  })

  const simTime = computed(() => tick.value?.t ?? 0)
  const running = computed(() => tick.value !== null)

  return { playing, speed, tick, history, insights, simTime, running, play, pause, toggle, step, reset }
}

export type SimRunner = ReturnType<typeof createSimRunner>
const RUNNER: InjectionKey<SimRunner> = Symbol('sim')

export function provideSim(r: SimRunner) {
  provide(RUNNER, r)
}
export function useSim(): SimRunner {
  const r = inject(RUNNER)
  if (!r) throw new Error('useSim() outside an editor')
  return r
}
