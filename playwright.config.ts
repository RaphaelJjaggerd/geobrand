// Run through scripts/smoke.sh, which creates the database first.
import { defineConfig, devices } from '@playwright/test'

import { standInSettings } from './src/shared/platform/r2-stand-in'

const port = 3100
const baseURL = `http://localhost:${port}`
const livePort = 3101
export const liveURL = `http://localhost:${livePort}`
const kenyaPort = 3102
// a server whose requests all come from Kenya (the IP-country override), in test mode
export const kenyaURL = `http://localhost:${kenyaPort}`

const r2Port = 3103
// a server whose files go to the local S3-compatible store (docker compose --profile r2)
export const r2URL = `http://localhost:${r2Port}`
export const r2Settings = standInSettings()

export const edgeSecret = 'edge_smoke_only'

const env = (at: number) => ({
  PORT: String(at),
  DATABASE_URL: process.env.DATABASE_URL!,
  BETTER_AUTH_URL: `http://localhost:${at}`,
  BETTER_AUTH_SECRET: 'smoke-only-secret-not-for-production-use',
  ADMIN_EMAILS: 'owner@example.com',
  // logos are uploaded here; LOGO_DEV_TOKEN is deliberately not set
  UPLOAD_DIR: '.data/e2e-uploads',
  // a queued factcheck is never run here, so nothing reaches the real Wikidata
  FACTCHECK_WORKER: 'off',
  // empty, so that keys in a local .env do not reach the tests
  RESEND_API_KEY: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  FACEBOOK_CLIENT_ID: '',
  FACEBOOK_CLIENT_SECRET: '',
  // no key, so checkout is the stub; the secret is a made-up one the specs sign with
  STRIPE_SECRET_KEY: '',
  STRIPE_WEBHOOK_SECRET: 'whsec_smoke_only',
  // likewise for Paystack: no key, so checkout is the stub
  PAYSTACK_SECRET_KEY: '',
  PAYSTACK_WEBHOOK_SECRET: 'paystack_smoke_only',
  // empty, so that R2 settings in a local .env do not reach the tests; the fifth server sets them
  R2_ENDPOINT: '',
  R2_BUCKET: '',
  R2_ACCESS_KEY_ID: '',
  R2_SECRET_ACCESS_KEY: '',
  // the secret the edge puts on requests; the edge spec sends it with a made-up country header
  EDGE_SECRET: edgeSecret,
  ROOMS_SECRET: 'rooms_smoke_only',
  ROOMS_WS_URL: 'ws://localhost:3200',
  ROOMS_URL: 'http://localhost:3200',
})

export default defineConfig({
  testDir: 'e2e',
  workers: 1, // one server and one database
  // a failure that does not repeat still shows which page was on screen (10C.G)
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'phone',
      use: { viewport: { width: 390, height: 844 }, hasTouch: true },
      testIgnore: /logos-phones/,
    },
    { name: 'web', use: { viewport: { width: 1366, height: 800 } }, testIgnore: /logos-phones/ },
    // real phone browsers (9B.5): WebKit as on an iPhone, Chromium as on a Samsung with Chrome
    { name: 'iphone', use: devices['iPhone 13'], testMatch: /logos-phones/ },
    { name: 'android', use: devices['Galaxy S9+'], testMatch: /logos-phones/ },
  ],
  // started in this order: the second server runs what the first one built
  webServer: [
    {
      command: 'pnpm build && pnpm start',
      url: `${baseURL}/api/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: { ...env(port), TEST_MODE: '1' },
    },
    {
      // the rooms service the app's rooms screens connect to (ROOMS_WS_URL above)
      command: 'pnpm rooms:build && pnpm rooms:start',
      url: 'http://localhost:3200/health',
      reuseExistingServer: false,
      env: {
        ROOMS_SECRET: 'rooms_smoke_only',
        APP_URL: baseURL,
        PORT: '3200',
        ROOMS_REVEAL_MS: '1500',
      },
    },
    {
      // as production runs it, without test mode
      command: 'pnpm start',
      url: `${liveURL}/api/health`,
      reuseExistingServer: false,
      env: {
        ...env(livePort),
        TEST_MODE: '',
        // made up: enough for the Google button, and the Facebook one when its flag is on
        GOOGLE_CLIENT_ID: 'smoke-client-id',
        GOOGLE_CLIENT_SECRET: 'smoke-client-secret',
        FACEBOOK_CLIENT_ID: 'smoke-app-id',
        FACEBOOK_CLIENT_SECRET: 'smoke-app-secret',
      },
    },
    {
      command: 'pnpm start',
      url: `${kenyaURL}/api/health`,
      reuseExistingServer: false,
      env: { ...env(kenyaPort), TEST_MODE: '1', DEV_IP_COUNTRY: 'KE' },
    },
    {
      command: 'pnpm start',
      url: `${r2URL}/api/health`,
      reuseExistingServer: false,
      env: {
        ...env(r2Port),
        TEST_MODE: '1',
        // a key the bucket takes from `put`, which refuses folders
        BACKUP_PREFIX: 'backup-',
        R2_ENDPOINT: r2Settings.endpoint,
        R2_BUCKET: r2Settings.bucket,
        R2_ACCESS_KEY_ID: r2Settings.accessKeyId,
        R2_SECRET_ACCESS_KEY: r2Settings.secretAccessKey,
      },
    },
  ],
})
