// CSV (RFC 4180): commas, double quotes for fields holding a comma, quote or line break.

export type CsvRow = {
  /** The line in the file where the row starts (the first line is 1). */
  line: number
  cells: string[]
}

/**
 * Splits CSV text into rows of cells, each with the line it starts on. A leading byte order
 * mark and blank lines are skipped; a line break inside quotes still counts as a line.
 */
export function parseCsvRows(text: string): CsvRow[] {
  const rows: CsvRow[] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let started = false // anything seen on this line
  let line = 1
  let startLine = 1
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text

  const begin = () => {
    if (!started) startLine = line
    started = true
  }
  const endCell = () => {
    row.push(cell)
    cell = ''
  }
  const endRow = () => {
    endCell()
    if (started) rows.push({ line: startLine, cells: row })
    row = []
    started = false
  }

  for (let i = 0; i < body.length; i++) {
    const c = body[i]!
    if (quoted) {
      if (c === '"') {
        if (body[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else {
        if (c === '\n' || (c === '\r' && body[i + 1] !== '\n')) line++
        cell += c
      }
      continue
    }
    if (c === '"') {
      begin()
      quoted = true
    } else if (c === ',') {
      begin()
      endCell()
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i++
      endRow()
      line++
    } else {
      begin()
      cell += c
    }
  }
  if (quoted) throw new Error('The file has a quote that is never closed')
  if (started) endRow()
  return rows
}

/** Splits CSV text into rows of cells. */
export const parseCsv = (text: string): string[][] => parseCsvRows(text).map((r) => r.cells)

const field = (value: string | number | null | undefined) => {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Writes a header and rows as CSV text, one line per row. */
export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const line = (cells: readonly unknown[]) =>
    cells.map((c) => field(c as string | number | null | undefined)).join(',')
  return [line(header), ...rows.map(line)].join('\n') + '\n'
}
