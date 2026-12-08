// Run through scripts/smoke.sh, which creates the database first.
import { defineConfig } from '@playwright/test'

const port = 3100
const baseURL = `http://localhost:${port}`

export default defineConfig({
  testDir: 'e2e',
  workers: 1, // one server and one database
  use: { baseURL },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'web', use: { viewport: { width: 1366, height: 800 } } },
  ],
  webServer: {
    command: 'pnpm build && pnpm start',
    url: `${baseURL}/api/health`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      TEST_MODE: '1',
      PORT: String(port),
      DATABASE_URL: process.env.DATABASE_URL!,
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: 'smoke-only-secret-not-for-production-use',
    },
  },
})
