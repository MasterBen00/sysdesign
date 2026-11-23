import { defineConfig } from 'vitest/config'

// Unit tests cover the pure simulation engine and challenge checkers in shared/ (no DOM, no Workers runtime).
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
})
