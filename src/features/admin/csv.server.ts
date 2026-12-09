// CSV import and export of entries (PRD §3.9). The import checks every row before it saves
// any: one bad row saves nothing and is reported by its line in the file.
import { asc, eq } from 'drizzle-orm'
import { ZodError } from 'zod'

import { parseCsv, toCsv } from '~/core/csv'
import { categories, entries } from '~/shared/db/schema'

import { checkedEntry, entryState } from './catalog.server'
import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { entriesImport, type EntrySave } from './inputs'

/** The export's columns. Regions are written for reading; an import recomputes them. */
export const ENTRY_COLUMNS = [
  'id',
  'name',
  'initials',
  'kind',
  'label',
  'category',
  'tier',
  'year',
  'city',
  'lat',
  'lon',
  'country',
  'region',
  'originCity',
  'originLat',
  'originLon',
  'originCountry',
  'originRegion',
  'domain',
  'notes',
] as const

const NUMBERS = new Set(['id', 'tier', 'year', 'lat', 'lon', 'originLat', 'originLon'])
const IGNORED = new Set(['region', 'originRegion'])
const REQUIRED = [
  'name',
  'kind',
  'label',
  'category',
  'tier',
  'year',
  'city',
  'lat',
  'lon',
  'country',
]

export type ImportRow = {
  /** The line in the file (the header is line 1; a quoted line break makes lines drift). */
  row: number
  action: 'create' | 'update'
  name: string
  region: string
  originRegion: string | null
}
export type ImportError = { row: number; message: string }
export type ImportReport = {
  /** True once the rows were saved. A preview, or a file with an error, saves nothing. */
  saved: boolean
  rows: ImportRow[]
  errors: ImportError[]
}

const messageOf = (error: unknown) =>
  error instanceof ZodError
    ? error.issues
        .map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message))
        .join('; ')
    : error instanceof Error
      ? error.message
      : String(error)

export const csvActions = {
  /** Every entry as CSV text, oldest id first. */
  async exportEntries(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const rows = await db.select().from(entries).orderBy(asc(entries.id))
    return toCsv(
      ENTRY_COLUMNS,
      rows.map((row) => ENTRY_COLUMNS.map((column) => row[column])),
    )
  },

  /**
   * Reads a CSV file of entries: a row with an `id` saves that entry, a row without one makes
   * a new entry. Every row is checked on the map like the admin form checks one (the region
   * column is never read). With `save` off, or any error, nothing is saved and the report
   * says what would happen.
   */
  async importEntries(db: Db, caller: AdminCaller, input: { csv: string; save?: boolean }) {
    requireAdmin(caller)
    const { csv, save } = entriesImport.parse(input)

    const errors: ImportError[] = []
    const rows: ImportRow[] = []
    const fail = (row: number, message: string) => errors.push({ row, message })

    let table: string[][]
    try {
      table = parseCsv(csv)
    } catch (error) {
      return { saved: false, rows, errors: [{ row: 1, message: messageOf(error) }] }
    }
    const header = (table.shift() ?? []).map((h) => h.trim())
    const known = new Set<string>(ENTRY_COLUMNS)
    const unknown = header.filter((h) => !known.has(h))
    const missing = REQUIRED.filter((h) => !header.includes(h))
    if (unknown.length > 0) fail(1, `Unknown column: ${unknown.join(', ')}`)
    if (missing.length > 0) fail(1, `Missing column: ${missing.join(', ')}`)
    if (errors.length > 0) return { saved: false, rows, errors }
    if (table.length === 0)
      return { saved: false, rows, errors: [{ row: 1, message: 'The file has no rows' }] }

    const slugs = new Set(
      (await db.select({ slug: categories.slug }).from(categories)).map((c) => c.slug),
    )
    const existing = new Set((await db.select({ id: entries.id }).from(entries)).map((r) => r.id))
    const seenIds = new Set<number>()
    const valid: { id: number | undefined; values: ReturnType<typeof checkedEntry>['values'] }[] =
      []

    for (const [index, cells] of table.entries()) {
      const row = index + 2
      if (cells.length !== header.length) {
        fail(row, `The row has ${cells.length} cells, the header has ${header.length}`)
        continue
      }
      const input: Record<string, unknown> = {}
      for (const [i, column] of header.entries()) {
        if (IGNORED.has(column)) continue
        const cell = cells[i]!
        if (cell.trim() === '') continue
        input[column] = NUMBERS.has(column) ? Number(cell) : cell
      }
      try {
        const { e, values, base, origin } = checkedEntry(input as EntrySave, caller.now)
        if (!slugs.has(e.category)) throw new Error(`No such category "${e.category}"`)
        if (e.id !== undefined) {
          if (!existing.has(e.id)) throw new Error(`No entry has the id ${e.id}`)
          if (seenIds.has(e.id)) throw new Error(`The id ${e.id} is in the file twice`)
          seenIds.add(e.id)
        }
        valid.push({ id: e.id, values })
        rows.push({
          row,
          action: e.id === undefined ? 'create' : 'update',
          name: e.name,
          region: base.region,
          originRegion: origin?.region ?? null,
        })
      } catch (error) {
        fail(row, messageOf(error))
      }
    }

    if (errors.length > 0 || !save) return { saved: false, rows, errors }

    const updated = valid.flatMap((v) => (v.id === undefined ? [] : [v.id]))
    const touched = [...updated]
    await audited(db, caller, {
      action: 'entry.import',
      target: 'entries',
      read: async (tx) => {
        const ids = [...touched]
        if (ids.length === 0) return []
        const states = await Promise.all(ids.map((id) => entryState(tx, id)))
        return states.filter((s) => s !== null)
      },
      write: async (tx) => {
        for (const { id, values } of valid) {
          if (id === undefined) {
            const [row] = await tx.insert(entries).values(values).returning({ id: entries.id })
            touched.push(row!.id)
          } else await tx.update(entries).set(values).where(eq(entries.id, id))
        }
      },
    })
    return { saved: true, rows, errors }
  },
}
