// A secret is read from the environment in one place, `src/shared/platform/secrets.ts`, where an
// empty string counts as absent. This fails on `process.env.<NAME>` (or `process.env['NAME']`) in
// src/ where NAME contains SECRET, KEY or TOKEN, outside that helper and the test files.
import { globSync, readFileSync } from 'node:fs'

const HELPER = 'src/shared/platform/secrets.ts'
const READ = /process\.env(?:\.|\[\s*['"`])([A-Za-z0-9_]*(?:SECRET|KEY|TOKEN)[A-Za-z0-9_]*)/g

let found = 0
for (const file of globSync('src/**/*.{ts,tsx}')) {
  const path = file.replaceAll('\\', '/')
  if (path === HELPER || /\.test\.tsx?$/.test(path)) continue
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, index) => {
      for (const match of line.matchAll(READ)) {
        found++
        console.log(
          `error: ${path}:${index + 1} reads ${match[1]} directly; use secret('${match[1]}')`,
        )
      }
    })
}
if (found > 0) {
  console.log(`error: secrets: ${found} direct read(s); read secrets through ${HELPER}`)
  process.exit(1)
}
