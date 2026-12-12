// A secret is read from the environment in one place, `src/shared/platform/secrets.ts`, where an
// empty string counts as absent. This fails, in src/, rooms/ and scripts/, on a read of a
// name containing SECRET, KEY or TOKEN by `process.env.NAME`, `process.env['NAME']` or a
// destructure (`const { NAME } = process.env`), and on `process.env[...]` with a computed name
// (a variable or a template), outside the helper, the test files and the short list below.
import { globSync, readFileSync } from 'node:fs'

const HELPER = 'src/shared/platform/secrets.ts'
const SELF = 'scripts/check-secrets.ts'
// Outside src/, a file may read the secrets named here, each with its reason. The Stripe and
// Paystack setup commands read their keys through src/shared/platform, so they need no entry.
const ALLOWED: Record<string, { names: string[]; why: string }> = {
  'rooms/main.ts': {
    names: ['ROOMS_SECRET'],
    why: 'the rooms service may not import shared/platform',
  },
}

const SECRETISH = /[A-Za-z0-9_]*(?:SECRET|KEY|TOKEN)[A-Za-z0-9_]*/
const NAMED = new RegExp(`process\\.env(?:\\.|\\[\\s*['"\`])(${SECRETISH.source})`, 'g')
const COMPUTED = /process\.env\[\s*(?!['"][A-Za-z0-9_]*['"]\s*\])/g
const DESTRUCTURED = /\{([^{}]*)\}\s*=\s*process\.env\b/g

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length

let found = 0
for (const file of globSync('{src,rooms,scripts}/**/*.{ts,tsx}')) {
  const path = file.replaceAll('\\', '/')
  if (path === HELPER || path === SELF || /\.test\.tsx?$/.test(path)) continue
  const text = readFileSync(file, 'utf8')
  const allowed = ALLOWED[path]?.names ?? []
  const fail = (index: number, what: string) => {
    found++
    console.log(`error: ${path}:${lineOf(text, index)} ${what}`)
  }
  for (const match of text.matchAll(NAMED)) {
    if (!allowed.includes(match[1]!)) {
      fail(match.index, `reads ${match[1]} directly; use secret('${match[1]}')`)
    }
  }
  for (const match of text.matchAll(DESTRUCTURED)) {
    for (const part of match[1]!.split(',')) {
      const name = part.split(/[:=]/)[0]!.trim()
      if (SECRETISH.test(name) && !allowed.includes(name)) {
        fail(match.index, `destructures ${name} from process.env; use secret('${name}')`)
      }
    }
  }
  for (const match of text.matchAll(COMPUTED)) {
    fail(match.index, 'reads process.env by a computed name; use secret(name) for a secret')
  }
}
if (found > 0) {
  console.log(`error: secrets: ${found} direct read(s); read secrets through ${HELPER}`)
  process.exit(1)
}
