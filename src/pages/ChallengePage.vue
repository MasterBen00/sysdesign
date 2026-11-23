<script setup lang="ts">
import { applyChallengeTraffic, type ChallengeDef } from '@shared/challenges'
import EditorShell from '@/components/editor/EditorShell.vue'
import { challengeKey, loadDesign } from '@/lib/storage'

const props = defineProps<{ challenge: ChallengeDef }>()
// The canvas plays the challenge traffic too, so what you watch is what gets checked.
const initial = applyChallengeTraffic(props.challenge, loadDesign(challengeKey(props.challenge.id)) ?? props.challenge.starter())
</script>

<template>
  <EditorShell mode="challenge" :initial="initial" :storage-key="challengeKey(challenge.id)" :challenge="challenge" />
</template>
