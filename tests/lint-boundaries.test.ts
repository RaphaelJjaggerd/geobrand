import path from 'node:path'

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
  ['src/shared/ui/x.tsx', "import '~/shared/db'"],
  ['src/shared/ui/x.tsx', "import 'drizzle-orm'"],
  ['src/shared/ui/x.tsx', "import 'postgres'"],
  ['src/shared/ui/x.tsx', "import '~/core/score'"],
  ['src/shared/ui/x.tsx', "import '~/routes/index'"],
  ['src/shared/ui/x.tsx', "import '~/shared/platform/mail'"],
  ['src/routes/x.tsx', "import 'drizzle-orm'"],
  ['src/routes/x.tsx', "import 'postgres'"],
  ['src/routes/x.tsx', "import '~/shared/ui/button'"],
  ['src/routes/x.tsx', "import '~/core/score'"],
  ['src/routes/api/x.ts', "import '../../shared/db'"],
  ['src/features/play/functions.ts', "import '~/shared/geo/view/skin'"],
  ['src/features/play/x.server.ts', "import '~/shared/geo/view/skin'"],
  ['src/features/play/schema.ts', "import '~/shared/geo/view/skin'"],
  ['src/shared/db/x.ts', "import '../geo/view/skin'"],
  ['src/shared/platform/x.ts', "import '~/shared/geo/view/skin'"],
  ['rooms/x.ts', "import '../src/features/rooms'"],
  ['rooms/x.ts', "import '../src/shared/db'"],
  ['rooms/x.ts', "import 'react'"],
]

const allowed: [string, string][] = [
  ['src/core/x.ts', "import '~/shared/geo/engine/hit'"],
  ['src/shared/geo/view/x.ts', "import '../engine/hit'"],
  ['src/shared/ui/x.tsx', "import '~/shared/geo/view/globe'"],
  ['src/shared/ui/x.tsx', "import '~/shared/geo/engine/hit'"],
  ['src/shared/ui/x.tsx', "import './chip'"],
  ['src/shared/ui/x.tsx', "import 'react'"],
  ['src/shared/ui/x.tsx', "import './sheet.css'"],
  ['src/routes/__root.tsx', "import '../styles.css?url'"],
  ['src/routes/x.tsx', "import '@tanstack/react-router'"],
  ['src/features/play/x.ts', "import '~/features/archive'"],
  ['src/features/play/x.ts', "import './timer'"],
  ['src/features/play/x.ts', "import '~/shared/db'"],
  ['src/routes/x.tsx', "import '~/features/play'"],
  ['src/features/play/Screen.tsx', "import '~/shared/geo/view/skin'"],
  ['src/features/play/x.server.ts', "import '~/shared/geo/engine/geo'"],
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

describe('import boundaries from a subfolder', () => {
  it('still applies when ESLint runs with src as its working directory', async () => {
    const fromSrc = new ESLint({ cwd: path.resolve('src') })
    const [result] = await fromSrc.lintText("import 'react'", { filePath: 'core/x.ts' })
    expect(result!.messages.map((m) => m.ruleId)).toContain('local/boundaries')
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
