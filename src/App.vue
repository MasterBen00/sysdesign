<script setup lang="ts">
import { RouterView } from 'vue-router'
import Toasts from '@/components/ui/Toasts.vue'
</script>

<template>
  <RouterView v-slot="{ Component, route }">
    <component :is="Component" :key="route.path" />
  </RouterView>
  <Toasts />
</template>
