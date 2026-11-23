<script setup lang="ts">
import { useId } from 'vue'
const gid = `sd-g-${useId()}`
</script>

<template>
  <svg viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <linearGradient :id="gid" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#7c6cff" />
        <stop offset=".5" stop-color="#5b8cff" />
        <stop offset="1" stop-color="#22d3ee" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="18" :fill="`url(#${gid})`" />
    <g fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round">
      <path d="M21 32h8M29 32c3 0 3-9.5 6-9.5h7M29 32c3 0 3 9.5 6 9.5h7" />
    </g>
    <g fill="#fff">
      <circle cx="17" cy="32" r="5" />
      <circle cx="46" cy="22.5" r="5" />
      <circle cx="46" cy="41.5" r="5" />
    </g>
  </svg>
</template>
