<script setup lang="ts">
import { TEMPLATES, type TemplateDef } from '@shared/templates'
import { KIND_ICON, KIND_TINT } from '@/lib/icons'
import Modal from '@/components/ui/Modal.vue'

const emit = defineEmits<{ close: []; pick: [t: TemplateDef] }>()
const previews = TEMPLATES.map((t) => {
  const d = t.build()
  return { t, kinds: d.nodes.map((n) => n.kind), count: d.nodes.length }
})
</script>

<template>
  <Modal title="Start from a template" wide @close="emit('close')">
    <p class="mt-2 text-sm text-muted">Reference architectures to play with. Loading one replaces the canvas (undo brings yours back).</p>
    <div class="mt-5 grid gap-3 sm:grid-cols-2">
      <button
        v-for="p in previews"
        :key="p.t.id"
        class="group rounded-[20px] border border-line bg-surface-2 p-4 text-left transition hover:-translate-y-0.5 hover:border-line-strong"
        @click="emit('pick', p.t)"
      >
        <div class="flex items-center gap-1">
          <span v-for="(k, i) in p.kinds.slice(0, 8)" :key="i" class="grid size-6 place-items-center rounded-lg" :style="{ color: KIND_TINT[k], background: `color-mix(in oklab, ${KIND_TINT[k]} 14%, var(--c-surface))` }">
            <component :is="KIND_ICON[k]" class="size-3.5" />
          </span>
        </div>
        <div class="mt-3 font-display text-base font-semibold">{{ p.t.name }}</div>
        <p class="mt-1 text-[0.8125rem] leading-relaxed text-muted">{{ p.t.description }}</p>
        <div class="mt-3 flex flex-wrap gap-1.5">
          <span v-for="tag in p.t.tags" :key="tag" class="chip !py-0.5 !text-[0.5625rem]">{{ tag }}</span>
        </div>
      </button>
    </div>
  </Modal>
</template>
