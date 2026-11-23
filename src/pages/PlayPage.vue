<script setup lang="ts">
import { useRoute } from 'vue-router'
import { templateById } from '@shared/templates'
import EditorShell from '@/components/editor/EditorShell.vue'
import { PLAY_KEY, loadDesign } from '@/lib/storage'

// ?template=<id> opens a template; otherwise the autosaved design, or the classic web app on a first visit.
const route = useRoute()
const fromQuery = typeof route.query.template === 'string' ? templateById(route.query.template) : undefined
const initial = fromQuery?.build() ?? loadDesign(PLAY_KEY) ?? templateById('web-app')!.build()
</script>

<template>
  <EditorShell mode="play" :initial="initial" :storage-key="PLAY_KEY" />
</template>
