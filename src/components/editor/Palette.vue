<script setup lang="ts">
import { computed, ref } from 'vue'
import { Search } from 'lucide-vue-next'
import { CATALOG, CATEGORIES, KINDS } from '@shared/sim/catalog'
import type { ComponentKind } from '@shared/sim/types'
import { KIND_ICON, KIND_TINT } from '@/lib/icons'
import { useEditor } from '@/composables/editor'

const editor = useEditor()
const q = ref('')

const groups = computed(() =>
  CATEGORIES.map((cat) => ({
    cat,
    items: KINDS.filter((k) => CATALOG[k].category === cat).filter((k) => {
      const s = q.value.trim().toLowerCase()
      if (!s) return true
      const d = CATALOG[k]
      return d.name.toLowerCase().includes(s) || d.short.toLowerCase().includes(s) || d.description.toLowerCase().includes(s)
    }),
  })).filter((g) => g.items.length),
)

function onDragStart(e: DragEvent, kind: ComponentKind) {
  e.dataTransfer?.setData('application/x-sysdesign', kind)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'
}

/** Click adds the component next to the current selection, or in the middle of the view. */
function add(kind: ComponentKind) {
  const sel = editor.flow.getSelectedNodes.value[0]
  const vp = editor.flow.viewport.value
  const el = document.querySelector('.canvas-wrap') as HTMLElement | null
  let pos = { x: 0, y: 0 }
  if (sel) pos = { x: sel.position.x + 270, y: sel.position.y }
  else if (el) pos = { x: (el.clientWidth / 2 - vp.x) / vp.zoom - 107, y: (el.clientHeight / 2 - vp.y) / vp.zoom - 30 }
  const id = editor.addNode(kind, pos)
  if (sel && id) editor.connect(sel.id, id)
  // keep the new component in view
  if (id) setTimeout(() => editor.flow.fitView({ padding: 0.25, duration: 300, maxZoom: 1 }), 120)
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="relative px-3 pt-3">
      <Search class="pointer-events-none absolute left-6 top-1/2 mt-1.5 size-4 -translate-y-1/2 text-faint" />
      <input v-model="q" class="field field-sm !pl-9" placeholder="Search components" aria-label="Search components" />
    </div>
    <div class="scroll-thin flex-1 overflow-y-auto px-3 pb-4">
      <div v-for="g in groups" :key="g.cat" class="mt-4">
        <div class="eyebrow mb-2 px-1 !text-[0.625rem]">{{ g.cat }}</div>
        <div class="grid gap-1">
          <button
            v-for="k in g.items"
            :key="k"
            class="palette-item group flex items-center gap-2.5 rounded-2xl border border-transparent px-2 py-1.5 text-left transition hover:border-line hover:bg-surface-2"
            draggable="true"
            :title="CATALOG[k].description"
            @dragstart="onDragStart($event, k)"
            @click="add(k)"
          >
            <span class="grid size-8 shrink-0 place-items-center rounded-xl" :style="{ color: KIND_TINT[k], background: `color-mix(in oklab, ${KIND_TINT[k]} 14%, var(--c-surface-2))` }">
              <component :is="KIND_ICON[k]" class="size-4" />
            </span>
            <span class="min-w-0">
              <span class="block truncate text-[0.8125rem] font-semibold text-fg">{{ CATALOG[k].name }}</span>
              <span class="block truncate text-[0.6875rem] text-faint">{{ CATALOG[k].description }}</span>
            </span>
          </button>
        </div>
      </div>
      <p class="mt-5 px-1 text-[0.6875rem] leading-relaxed text-faint">Drag onto the canvas, or click to add next to the selected component (and connect to it).</p>
    </div>
  </div>
</template>

<style scoped>
.palette-item {
  cursor: grab;
}
.palette-item:active {
  cursor: grabbing;
}
</style>
