<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronDown, Download, FileCode2, FileJson, FilePlus2, GitFork, Image, LayoutTemplate, Lock, PanelLeft, PanelRight, Redo2, Share2, Target, Undo2, Upload } from 'lucide-vue-next'
import LogoMark from '@/components/ui/LogoMark.vue'
import ThemeToggle from '@/components/ui/ThemeToggle.vue'
import { useEditor } from '@/composables/editor'

const props = defineProps<{ mode: 'play' | 'challenge' | 'shared'; leftOpen: boolean; rightOpen: boolean; checking?: boolean }>()
const emit = defineEmits<{
  templates: []
  share: []
  check: []
  remix: []
  newDesign: []
  importJson: []
  exportJson: []
  exportImage: [format: 'png' | 'svg']
  exportMermaid: []
  'update:leftOpen': [boolean]
  'update:rightOpen': [boolean]
}>()
const editor = useEditor()

const menu = ref(false)
const menuEl = ref<HTMLElement | null>(null)
function onDoc(e: MouseEvent) {
  if (menuEl.value && !menuEl.value.contains(e.target as Node)) menu.value = false
}
onMounted(() => document.addEventListener('mousedown', onDoc))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))
function act(fn: () => void) {
  menu.value = false
  fn()
}
</script>

<template>
  <header class="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-[color-mix(in_oklab,var(--c-surface)_80%,transparent)] px-3 backdrop-blur-xl">
    <RouterLink to="/" class="flex shrink-0 items-center gap-2 rounded-full pr-2" title="System Design Playground home">
      <LogoMark class="size-8" />
      <span class="hidden font-display text-[0.9375rem] font-semibold tracking-tight xl:inline">System Design Playground</span>
    </RouterLink>

    <nav class="ml-1 hidden items-center gap-1 md:flex">
      <RouterLink to="/play" class="rounded-full px-3 py-1.5 text-[0.8125rem] font-semibold text-muted hover:text-fg" active-class="!text-fg bg-raised">Playground</RouterLink>
      <RouterLink to="/challenges" class="rounded-full px-3 py-1.5 text-[0.8125rem] font-semibold text-muted hover:text-fg" :class="{ '!text-fg bg-raised': mode === 'challenge' }">Challenges</RouterLink>
    </nav>

    <div class="mx-2 hidden h-6 w-px bg-line md:block" />

    <button v-if="mode !== 'shared'" class="icon-btn lg:hidden" :class="{ on: leftOpen }" :title="mode === 'challenge' ? 'Brief & components' : 'Components'" aria-label="Toggle left panel" @click="emit('update:leftOpen', !leftOpen)">
      <PanelLeft class="size-4" />
    </button>

    <div class="flex min-w-0 items-center gap-1">
      <span v-if="mode === 'shared'" class="chip !hidden shrink-0 sm:!inline-flex"><Lock class="size-3" />Read-only</span>
      <span v-if="mode === 'challenge'" class="chip !hidden shrink-0 text-cyan sm:!inline-flex"><Target class="size-3" />Challenge</span>
      <input
        v-model="editor.meta.name"
        class="min-w-0 max-w-[16rem] truncate rounded-full bg-transparent px-2 py-1 text-[0.875rem] font-semibold outline-none hover:bg-surface-2 focus:bg-surface-2"
        :disabled="editor.readOnly.value"
        aria-label="Design name"
        maxlength="80"
      />
    </div>

    <div v-if="!editor.readOnly.value" class="ml-1 hidden items-center sm:flex">
      <button class="icon-btn" :disabled="!editor.canUndo.value" title="Undo (Ctrl+Z)" aria-label="Undo" @click="editor.undo()"><Undo2 class="size-4" /></button>
      <button class="icon-btn" :disabled="!editor.canRedo.value" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" @click="editor.redo()"><Redo2 class="size-4" /></button>
    </div>

    <div class="ml-auto flex items-center gap-1.5">
      <div ref="menuEl" class="relative">
        <button class="btn btn-ghost btn-sm" aria-haspopup="menu" :aria-expanded="menu" @click="menu = !menu">
          <span class="hidden sm:inline">File</span><Download class="size-3.5 sm:hidden" /><ChevronDown class="size-3.5" />
        </button>
        <div v-if="menu" class="menu right-0 top-11" role="menu">
          <template v-if="mode === 'play'">
            <button class="menu-item" role="menuitem" @click="act(() => emit('newDesign'))"><FilePlus2 class="size-4" />New empty design</button>
            <button class="menu-item" role="menuitem" @click="act(() => emit('templates'))"><LayoutTemplate class="size-4" />Load a template…</button>
            <button class="menu-item" role="menuitem" @click="act(() => emit('importJson'))"><Upload class="size-4" />Import JSON…</button>
            <div class="my-1 h-px bg-line" />
          </template>
          <button class="menu-item" role="menuitem" @click="act(() => emit('exportJson'))"><FileJson class="size-4" />Export JSON</button>
          <button class="menu-item" role="menuitem" @click="act(() => emit('exportImage', 'png'))"><Image class="size-4" />Export PNG</button>
          <button class="menu-item" role="menuitem" @click="act(() => emit('exportImage', 'svg'))"><Image class="size-4" />Export SVG</button>
          <button class="menu-item" role="menuitem" @click="act(() => emit('exportMermaid'))"><FileCode2 class="size-4" />Export Mermaid</button>
        </div>
      </div>

      <button v-if="mode !== 'shared'" class="btn btn-ghost btn-sm" title="Share a read-only link" @click="emit('share')"><Share2 class="size-3.5" /><span class="hidden sm:inline">Share</span></button>
      <button v-if="mode === 'challenge'" class="btn btn-primary btn-sm" :disabled="checking" @click="emit('check')"><Target class="size-3.5" />{{ checking ? 'Checking…' : 'Check my design' }}</button>
      <button v-if="mode === 'shared'" class="btn btn-primary btn-sm" title="Copy into your own playground" @click="emit('remix')"><GitFork class="size-3.5" />Remix</button>

      <ThemeToggle class="hidden sm:inline-flex" />
      <button class="icon-btn lg:hidden" :class="{ on: rightOpen }" title="Inspector" aria-label="Toggle inspector" @click="emit('update:rightOpen', !rightOpen)"><PanelRight class="size-4" /></button>
    </div>
  </header>
</template>
