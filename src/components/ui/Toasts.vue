<script setup lang="ts">
import { CircleAlert, CircleCheck, Info } from 'lucide-vue-next'
import { toasts } from '@/lib/toast'
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 bottom-6 z-[200] flex flex-col items-center gap-2 px-4" aria-live="polite">
    <TransitionGroup name="toast">
      <div v-for="t in toasts" :key="t.id" class="panel pointer-events-auto flex items-center gap-2 !rounded-full px-4 py-2.5 text-sm">
        <CircleCheck v-if="t.tone === 'ok'" class="size-4 text-s-ok" />
        <CircleAlert v-else-if="t.tone === 'error'" class="size-4 text-s-bad" />
        <Info v-else class="size-4 text-cyan" />
        {{ t.text }}
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.25s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.98);
}
</style>
