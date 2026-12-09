// CSV (RFC 4180): commas, double quotes for fields holding a comma, quote or line break.

/** Splits CSV text into rows of cells. A leading byte order mark and blank lines are skipped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let started = false // anything seen on this line
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text

  const endCell = () => {
    row.push(cell)
    cell = ''
  }
  const endRow = () => {
    endCell()
    if (started) rows.push(row)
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
      } else cell += c
      continue
    }
    if (c === '"') {
      quoted = true
      started = true
    } else if (c === ',') {
      endCell()
      started = true
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i++
      endRow()
    } else {
      cell += c
      started = true
    }
  }
  if (quoted) throw new Error('The file has a quote that is never closed')
  if (started) endRow()
  return rows
}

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
