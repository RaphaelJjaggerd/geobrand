import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig, loadEnv } from 'vite'

import { CACHED_PREFIXES } from './src/shared/platform/cloudflare'

const LONG = 'public, max-age=31536000, immutable'

export default defineConfig(({ command, mode }) => {
  // Server code reads process.env, which Vite does not fill from .env by itself.
  // Variables already set in the shell win.
  if (command === 'serve') Object.assign(process.env, loadEnv(mode, process.cwd(), ''))

  return {
    resolve: { tsconfigPaths: true },
    plugins: [
      tailwindcss(),
      tanstackStart(),
      nitro({
        preset: 'node-server',
        // gzip and brotli copies made at build time and sent to browsers that accept them (the origin served
        // the 655 KB script and the map uncompressed; only Cloudflare compressed them)
        compressPublicAssets: { gzip: true, brotli: true },
        plugins: ['./src/jobs-plugin.ts'],
        // built files carry a hash in their name, so they never change (PRD §3.13)
        routeRules: Object.fromEntries(
          CACHED_PREFIXES.map((p) => [`${p}**`, { headers: { 'cache-control': LONG } }]),
        ),
      }),
      react(),
    ],
  }
})
