<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { Monitor, X } from 'lucide-vue-next'
import { CHALLENGES, applyChallengeTraffic, checkChallenge, type ChallengeDef, type CheckResult } from '@shared/challenges'
import { emptyDesign } from '@shared/design'
import type { TemplateDef } from '@shared/templates'
import type { Design } from '@shared/sim/types'
import { createEditor, provideEditor } from '@/composables/editor'
import { createSimRunner, provideSim } from '@/composables/sim'
import { PLAY_KEY, loadDesign, loadProgress, recordAttempt, writeJson, type ChallengeProgress } from '@/lib/storage'
import { exportImage, exportJson, exportMermaid, pickJsonFile } from '@/lib/exporter'
import { toast } from '@/lib/toast'
import TopBar from './TopBar.vue'
import Palette from './Palette.vue'
import Canvas from './Canvas.vue'
import Inspector from './Inspector.vue'
import SimDock from './SimDock.vue'
import SimToolbar from './SimToolbar.vue'
import ShareDialog from './ShareDialog.vue'
import TemplatesModal from './TemplatesModal.vue'
import ChallengeBrief from './ChallengeBrief.vue'
import CheckResultModal from './CheckResultModal.vue'
import OutageDialog from './OutageDialog.vue'

const props = defineProps<{ mode: 'play' | 'challenge' | 'shared'; initial: Design; storageKey: string | null; challenge?: ChallengeDef }>()
const router = useRouter()

const editor = createEditor({ initial: props.initial, storageKey: props.storageKey, readOnly: props.mode === 'shared' })
provideEditor(editor)
const sim = createSimRunner(editor)
provideSim(sim)

const wide = window.matchMedia('(min-width: 1024px)').matches
const leftOpen = ref(wide && props.mode !== 'shared')
const rightOpen = ref(wide)
const dockOpen = ref(window.innerHeight > 640)
const dockTab = ref<'metrics' | 'nodes' | 'insights' | 'cost'>('metrics')
const leftTab = ref<'brief' | 'components'>(props.mode === 'challenge' ? 'brief' : 'components')
const phone = ref(window.matchMedia('(max-width: 767px)').matches)
const phoneNote = ref(phone.value && props.mode === 'play')

const showTemplates = ref(false)
const showOutage = ref(false)
const shareDesign = shallowRef<Design | null>(null)
const result = shallowRef<CheckResult | null>(null)
const showResult = ref(false)
const checking = ref(false)
const progress = ref<ChallengeProgress | null>(props.challenge ? (loadProgress()[props.challenge.id] ?? null) : null)
const nextChallenge = computed(() => (props.challenge ? (CHALLENGES.find((c) => c.number === props.challenge!.number + 1) ?? null) : null))

// ---- actions ---------------------------------------------------------------
function loadTemplate(t: TemplateDef) {
  showTemplates.value = false
  sim.reset()
  editor.load(t.build(), false)
  setTimeout(() => editor.flow.fitView({ padding: 0.2, duration: 400 }), 50)
  toast(`Loaded ${t.name}`)
}
function newDesign() {
  sim.reset()
  editor.load(emptyDesign(), false)
}
async function importJson() {
  try {
    const d = await pickJsonFile()
    sim.reset()
    editor.load(d, false)
    setTimeout(() => editor.flow.fitView({ padding: 0.2, duration: 400 }), 50)
    toast(`Imported ${d.name}`)
  } catch (e) {
    if (e instanceof Error && e.message !== 'No file chosen') toast(e.message, 'error')
  }
}
async function onExportImage(format: 'png' | 'svg') {
  try {
    await exportImage(format, editor.flow.getNodes.value, editor.meta.name)
    toast(`Exported ${format.toUpperCase()}`)
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Export failed', 'error')
  }
}
function onExportMermaid() {
  if (!editor.flow.nodes.value.length) return toast('Nothing to export yet', 'error')
  exportMermaid(editor.toDesign())
  toast('Exported Mermaid')
}
function share() {
  if (!editor.flow.nodes.value.length) return toast('Add some components first', 'info')
  shareDesign.value = editor.toDesign()
}
function remix() {
  const existing = loadDesign(PLAY_KEY)
  if (existing && existing.nodes.length && !window.confirm('Replace the design in your playground with this one? (Export yours first if you want to keep it.)')) return
  const d = editor.toDesign()
  d.name = d.name.startsWith('Remix of') ? d.name : `Remix of ${d.name}`
  writeJson(PLAY_KEY, d)
  router.push('/play')
  toast('Remixed into your playground')
}
function check() {
  if (!props.challenge || checking.value) return
  checking.value = true
  // let the button repaint before the (synchronous) run
  setTimeout(() => {
    try {
      const r = checkChallenge(props.challenge!, editor.toDesign())
      result.value = r
      progress.value = recordAttempt(props.challenge!.id, r.score, r.stars, r.passed)
      showResult.value = true
    } finally {
      checking.value = false
    }
  }, 30)
}
function resetChallenge() {
  if (!props.challenge) return
  if (!window.confirm('Reset to the starting design? Your changes will be replaced (undo can bring them back).')) return
  sim.reset()
  editor.load(applyChallengeTraffic(props.challenge, props.challenge.starter()), false)
  setTimeout(() => editor.flow.fitView({ padding: 0.2, duration: 400 }), 50)
}

// ---- keyboard ----------------------------------------------------------------
function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  if (!t) return false
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return true
  // Space/Enter on a focused button or link activates it; don't also toggle playback
  return (e.key === ' ' || e.key === 'Enter') && !!t.closest('button, a[href], [role="button"], [role="tab"], [role="menuitem"]')
}
function onKey(e: KeyboardEvent) {
  if (typing(e) || document.querySelector('[role="dialog"], dialog[open]') || showOutage.value) return
  const mod = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  if (mod && k === 'z' && !e.shiftKey) {
    e.preventDefault()
    editor.undo()
  } else if (mod && ((k === 'z' && e.shiftKey) || k === 'y')) {
    e.preventDefault()
    editor.redo()
  } else if (mod && k === 'd') {
    e.preventDefault()
    editor.duplicateSelected()
  } else if (mod && k === 'c') {
    editor.copySelected()
  } else if (mod && k === 'v') {
    editor.paste()
  } else if (mod && k === 'a') {
    e.preventDefault()
    editor.selectAll()
  } else if (!mod && e.key === ' ') {
    e.preventDefault()
    sim.toggle()
  } else if (!mod && k === '.') {
    sim.step()
  } else if (!mod && k === 'r') {
    sim.reset()
  } else if (!mod && k === 'f') {
    editor.flow.fitView({ padding: 0.2, duration: 300 })
  } else if (e.key === 'Escape') {
    editor.clearSelection()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="fixed inset-0 flex select-none flex-col overflow-hidden bg-ink">
    <TopBar
      v-model:left-open="leftOpen"
      v-model:right-open="rightOpen"
      :mode="mode"
      :checking="checking"
      @templates="showTemplates = true"
      @share="share"
      @check="check"
      @remix="remix"
      @new-design="newDesign"
      @import-json="importJson"
      @export-json="exportJson(editor.toDesign())"
      @export-image="onExportImage"
      @export-mermaid="onExportMermaid"
    />

    <div class="relative flex min-h-0 flex-1">
      <!-- left: palette / brief -->
      <aside
        v-if="mode !== 'shared' || leftOpen"
        class="z-20 flex w-[272px] shrink-0 flex-col border-r border-line bg-[color-mix(in_oklab,var(--c-surface)_88%,transparent)] backdrop-blur-xl max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:shadow-2xl"
        :class="leftOpen ? '' : 'max-lg:hidden lg:flex'"
      >
        <div v-if="mode === 'challenge'" class="flex gap-4 border-b border-line px-4">
          <button class="tab" :class="{ on: leftTab === 'brief' }" @click="leftTab = 'brief'">Brief</button>
          <button class="tab" :class="{ on: leftTab === 'components' }" @click="leftTab = 'components'">Components</button>
        </div>
        <div class="min-h-0 flex-1">
          <ChallengeBrief
            v-if="mode === 'challenge' && challenge && leftTab === 'brief'"
            :challenge="challenge"
            :result="result"
            :progress="progress"
            :checking="checking"
            @check="check"
            @reset="resetChallenge"
            @show-result="showResult = true"
          />
          <Palette v-else-if="mode !== 'shared'" />
        </div>
      </aside>

      <!-- canvas -->
      <main class="relative min-w-0 flex-1">
        <Canvas @templates="showTemplates = true" />
        <div class="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3">
          <SimToolbar class="pointer-events-auto" :lock-traffic="mode === 'challenge'" @outage="showOutage = true" />
        </div>
        <div v-if="phoneNote" class="absolute inset-x-3 bottom-3 z-10">
          <div class="panel flex items-start gap-3 p-3 text-xs text-muted">
            <Monitor class="mt-0.5 size-4 shrink-0 text-cyan" />
            <p class="flex-1">Editing works best on a larger screen. You can still pan, run the simulation and read the metrics here.</p>
            <button class="icon-btn !size-6" aria-label="Dismiss" @click="phoneNote = false"><X class="size-3.5" /></button>
          </div>
        </div>
      </main>

      <!-- right: inspector -->
      <aside
        class="z-20 w-[320px] shrink-0 border-l border-line bg-[color-mix(in_oklab,var(--c-surface)_88%,transparent)] backdrop-blur-xl max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-2xl max-sm:w-[88vw]"
        :class="rightOpen ? '' : 'max-lg:hidden'"
      >
        <Inspector :lock-traffic="mode === 'challenge'" />
      </aside>
    </div>

    <!-- bottom dock -->
    <section class="relative z-20 shrink-0 border-t border-line bg-[color-mix(in_oklab,var(--c-surface)_92%,transparent)] backdrop-blur-xl transition-[height] duration-300" :style="{ height: dockOpen ? 'min(320px, 42vh)' : '42px' }">
      <SimDock v-model:open="dockOpen" v-model:tab="dockTab" />
    </section>

    <TemplatesModal v-if="showTemplates" @close="showTemplates = false" @pick="loadTemplate" />
    <OutageDialog v-if="showOutage" :design="editor.toDesign()" @close="showOutage = false" />
    <ShareDialog v-if="shareDesign" :design="shareDesign" @close="shareDesign = null" />
    <CheckResultModal v-if="showResult && result && challenge" :challenge="challenge" :result="result" :next="nextChallenge" @close="showResult = false" />
  </div>
</template>
