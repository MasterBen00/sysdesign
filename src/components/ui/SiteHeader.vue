<script setup lang="ts">
import { RouterLink } from 'vue-router'
import LogoMark from './LogoMark.vue'
import ThemeToggle from './ThemeToggle.vue'
</script>

<template>
  <header class="relative z-20">
    <div class="mx-auto flex max-w-6xl items-center gap-2 px-3 py-4 sm:gap-3 sm:px-5 sm:py-5">
      <RouterLink to="/" class="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <LogoMark class="size-7 shrink-0 sm:size-9" />
        <span class="font-display text-sm leading-tight font-semibold tracking-tight sm:text-base">System Design <span class="text-gradient">Playground</span></span>
      </RouterLink>
      <nav class="ml-auto flex shrink-0 items-center gap-1">
        <RouterLink to="/challenges" class="hidden rounded-full px-3.5 py-2 text-sm font-semibold text-muted hover:text-fg sm:inline-flex" active-class="!text-fg">Challenges</RouterLink>
        <RouterLink to="/play" class="btn btn-primary btn-sm" aria-label="Open playground"><span class="hidden sm:inline">Open playground</span><span class="sm:hidden">Open</span></RouterLink>
        <ThemeToggle class="ml-1" />
      </nav>
    </div>
  </header>
</template>
