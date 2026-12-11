import { defineConfig } from 'vitest/config'

import { testDatabaseUrl } from './tests/setup/test-database-url.ts'

const integration = '**/*.int.test.{ts,tsx}'

// Kept apart from vite.config.ts: tests do not need the Start or Nitro plugins.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    testTimeout: 20000,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/**/*.test.ts', 'src/**/*.test.{ts,tsx}'],
          exclude: [integration],
        },
      },
      {
        // Need the Compose Postgres. One file at a time: they share a database.
        extends: true,
        test: {
          name: 'integration',
          include: [`tests/${integration}`, `src/${integration}`],
          globalSetup: ['tests/setup/database.ts'],
          setupFiles: ['tests/setup/settings-cache.ts'],
          env: { DATABASE_URL: testDatabaseUrl },
          fileParallelism: false,
        },
      },
    ],
  },
})
