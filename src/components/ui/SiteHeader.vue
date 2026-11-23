<script setup lang="ts">
import { RouterLink } from 'vue-router'
import LogoMark from './LogoMark.vue'
import ThemeToggle from './ThemeToggle.vue'
</script>

<template>
  <header class="relative z-20">
    <div class="mx-auto flex max-w-6xl items-center gap-3 px-5 py-5">
      <RouterLink to="/" class="flex items-center gap-2.5">
        <LogoMark class="size-9" />
        <span class="font-display text-base font-semibold tracking-tight">System Design <span class="text-gradient">Playground</span></span>
      </RouterLink>
      <nav class="ml-auto flex items-center gap-1">
        <RouterLink to="/challenges" class="hidden rounded-full px-3.5 py-2 text-sm font-semibold text-muted hover:text-fg sm:inline-flex" active-class="!text-fg">Challenges</RouterLink>
        <RouterLink to="/play" class="btn btn-primary btn-sm">Open playground</RouterLink>
        <ThemeToggle class="ml-1" />
      </nav>
    </div>
  </header>
</template>
