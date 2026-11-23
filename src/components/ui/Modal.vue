<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { X } from 'lucide-vue-next'

const props = withDefaults(defineProps<{ title?: string; wide?: boolean }>(), { wide: false })
const emit = defineEmits<{ close: [] }>()
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-[rgb(7_8_13/0.62)] p-4 backdrop-blur-sm" @mousedown.self="emit('close')">
      <div role="dialog" aria-modal="true" :aria-label="props.title" class="card card-glow rise relative my-8 w-full p-6" :class="props.wide ? 'max-w-2xl' : 'max-w-md'">
        <button class="icon-btn absolute right-4 top-4" aria-label="Close" @click="emit('close')"><X class="size-4" /></button>
        <h2 v-if="props.title" class="pr-10 font-display text-xl font-semibold">{{ props.title }}</h2>
        <slot />
      </div>
    </div>
  </Teleport>
</template>
