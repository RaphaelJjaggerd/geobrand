import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command, mode }) => {
  // Server code reads process.env, which Vite does not fill from .env by itself.
  // Variables already set in the shell win.
  if (command === 'serve') Object.assign(process.env, loadEnv(mode, process.cwd(), ''))

  return {
    resolve: { tsconfigPaths: true },
    plugins: [
      tailwindcss(),
      tanstackStart(),
      nitro({ preset: 'node-server', plugins: ['./src/jobs-plugin.ts'] }),
      react(),
    ],
  }
})
