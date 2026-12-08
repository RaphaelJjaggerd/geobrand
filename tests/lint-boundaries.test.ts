import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint()

async function ruleIds(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath })
  return result!.messages.map((m) => m.ruleId)
}

const refused: [string, string][] = [
  ['src/core/x.ts', "import 'react'"],
  ['src/core/x.ts', "import 'drizzle-orm/pg-core'"],
  ['src/core/x.ts', "import '@tanstack/react-start'"],
  ['src/core/x.ts', "import '../shared/db'"],
  ['src/core/x.ts', "export * from '~/shared/geo/view/globe'"],
  ['src/core/x.ts', "export const load = () => import('react-dom/client')"],
  ['src/shared/geo/engine/x.ts', "import '~/core/score'"],
  ['src/shared/geo/view/x.ts', "import 'react'"],
  ['src/shared/geo/view/x.ts', "import '../../db'"],
  ['src/shared/ui/x.tsx', "import '~/features/play'"],
  ['src/features/play/x.ts', "import '../archive/list'"],
  ['src/features/play/x.ts', "import '~/features/archive/list'"],
  ['src/routes/x.tsx', "import '~/shared/db'"],
  ['rooms/x.ts', "import '../src/features/rooms'"],
  ['rooms/x.ts', "import '../src/shared/db'"],
  ['rooms/x.ts', "import 'react'"],
]

const allowed: [string, string][] = [
  ['src/core/x.ts', "import '~/shared/geo/engine/hit'"],
  ['src/shared/geo/view/x.ts', "import '../engine/hit'"],
  ['src/shared/ui/x.tsx', "import '~/shared/geo/view/globe'"],
  ['src/features/play/x.ts', "import '~/features/archive'"],
  ['src/features/play/x.ts', "import './timer'"],
  ['src/features/play/x.ts', "import '~/shared/db'"],
  ['src/routes/x.tsx', "import '~/features/play'"],
  ['rooms/x.ts', "import '../src/core/score'"],
]

describe('import boundaries (PRD section 4)', () => {
  it.each(refused)('%s refuses %s', async (file, code) => {
    expect(await ruleIds(file, code)).toContain('local/boundaries')
  })

  it.each(allowed)('%s allows %s', async (file, code) => {
    expect(await ruleIds(file, code)).toEqual([])
  })
})

describe('other lint rules', () => {
  it.each(['src/core/x.ts', 'src/shared/geo/engine/x.ts', 'rooms/x.ts'])(
    '%s refuses DOM globals',
    async (file) => {
      expect(await ruleIds(file, 'export const w = () => window.innerWidth')).toContain(
        'no-restricted-globals',
      )
    },
  )

  it('refuses dangerouslySetInnerHTML', async () => {
    const code = 'export const A = () => <div dangerouslySetInnerHTML={{ __html: "" }} />'
    expect(await ruleIds('src/shared/ui/x.tsx', code)).toContain('no-restricted-syntax')
  })
})
