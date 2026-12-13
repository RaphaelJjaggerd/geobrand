// What a legal page shows (PRD §3.12): the text saved on the Settings screen, or the draft
// when none is saved, with the contact address filled in. Blocks of plain strings, never markup.
import { DEFAULT_LEGAL_TEXTS, legalBlocks, type LegalBlock, type LegalPage } from '~/core/legal'
import { readSettings } from './settings'

type Db = Parameters<typeof readSettings>[0]

export async function legalPage(db: Db, page: LegalPage): Promise<LegalBlock[]> {
  const { legal } = await readSettings(db)
  return legalBlocks(legal[page].trim() || DEFAULT_LEGAL_TEXTS[page], legal.contact)
}
