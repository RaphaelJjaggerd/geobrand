// CSV export and import on the Entries screen (PRD §3.9): choose a file, read the preview
// and the row errors, then save. A file with an error saves nothing.
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '~/shared/ui/Button'

import type { ImportReport } from './csv.server'
import { adminExportEntries, adminImportEntries } from './functions'

export function EntriesCsv() {
  const router = useRouter()
  const [csv, setCsv] = useState('')
  const [report, setReport] = useState<ImportReport | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (save: boolean, text = csv) => {
    setBusy(true)
    setProblem('')
    try {
      const result = await adminImportEntries({ data: { csv: text, save } })
      setReport(result)
      if (result.saved) {
        setCsv('')
        await router.invalidate()
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The import failed')
    } finally {
      setBusy(false)
    }
  }

  const download = async () => {
    const text = await adminExportEntries()
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'entries.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section aria-label="CSV" className="mt-6 grid gap-3 rounded-xl border-3 border-ink p-3">
      <h2 className="text-xl font-extrabold">CSV</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Button className="h-10" onClick={() => void download()}>
          Export CSV
        </Button>
        <label className="grid gap-1 text-sm font-bold">
          Import CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (event) => {
              const file = event.target.files?.[0]
              if (!file) return
              const text = await file.text()
              setCsv(text)
              await run(false, text)
            }}
          />
        </label>
        <Button
          look="lime"
          className="h-10"
          disabled={busy || !report || report.errors.length > 0 || report.rows.length === 0 || !csv}
          onClick={() => void run(true)}
        >
          Save {report?.rows.length ?? 0} {report?.rows.length === 1 ? 'row' : 'rows'}
        </Button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {report && report.errors.length > 0 && (
        <ul role="alert" className="list-disc pl-5">
          {report.errors.map((error, i) => (
            <li key={i}>
              Line {error.row}: {error.message}
            </li>
          ))}
        </ul>
      )}
      {report && report.errors.length === 0 && (
        <p role="status">
          {report.saved ? 'Saved' : 'Ready to save'}:{' '}
          {report.rows.filter((r) => r.action === 'create').length} new,{' '}
          {report.rows.filter((r) => r.action === 'update').length} changed.
        </p>
      )}
    </section>
  )
}
