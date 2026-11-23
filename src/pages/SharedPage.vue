<script setup lang="ts">
import { onMounted, shallowRef, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { Design } from '@shared/sim/types'
import EditorShell from '@/components/editor/EditorShell.vue'
import LogoMark from '@/components/ui/LogoMark.vue'
import { fetchShared } from '@/lib/api'

const props = defineProps<{ id: string }>()
const design = shallowRef<Design | null>(null)
const error = ref('')

onMounted(async () => {
  try {
    design.value = await fetchShared(props.id)
    document.title = `${design.value.name} · System Design Playground`
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load this design'
  }
})
</script>

<template>
  <EditorShell v-if="design" mode="shared" :initial="design" :storage-key="null" />
  <div v-else class="grid min-h-dvh place-items-center p-6">
    <div class="card card-glow max-w-sm p-8 text-center">
      <LogoMark class="mx-auto size-12" :class="{ 'spin-slow': !error }" />
      <template v-if="error">
        <h1 class="mt-4 font-display text-xl font-semibold">Design not found</h1>
        <p class="mt-2 text-sm text-muted">{{ error }}</p>
        <RouterLink to="/play" class="btn btn-primary btn-sm mt-5">Open the playground</RouterLink>
      </template>
      <p v-else class="mt-4 text-sm text-muted">Loading shared design…</p>
    </div>
  </div>
</template>
