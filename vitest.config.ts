import { defineConfig } from 'vitest/config'

// Kept apart from vite.config.ts: tests do not need the Start or Nitro plugins.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.{ts,tsx}'], testTimeout: 20000 },
})
