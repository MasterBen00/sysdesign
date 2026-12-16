<script setup lang="ts">
import { ref } from 'vue'

type Theme = 'dark' | 'light'
const theme = ref<Theme>((document.documentElement.dataset.theme as Theme) || 'dark')

function toggle() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme.value
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.value === 'dark' ? '#07080d' : '#f5f6fb')
  try {
    localStorage.setItem('sysdesign-theme', theme.value)
  } catch {
    /* private mode */
  }
}
</script>

<template>
  <button
    type="button"
    class="btn btn-ghost btn-sm !px-3"
    :aria-label="theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
    :title="theme === 'dark' ? 'Light theme' : 'Dark theme'"
    @click="toggle"
  >
    <svg v-if="theme === 'dark'" viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
    <svg v-else viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
    </svg>
    <span class="hidden sm:inline font-mono text-[0.6875rem] uppercase tracking-[0.14em]">{{ theme === 'dark' ? 'Light' : 'Dark' }}</span>
  </button>
</template>
