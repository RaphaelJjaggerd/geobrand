// The Analytics screen (PRD §3.9).
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { roundTag, shownNumber } from '~/core/preview'

import { PLAY_MODES, type PlayMode } from './inputs'

const route = getRouteApi('/admin/_panel/analytics')
const MODE_NAMES: Record<PlayMode, string> = {
  daily: 'Daily',
  archive: 'Archive',
  practice: 'Practice',
  places: 'Places',
}
const number = new Intl.NumberFormat('en-US')
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' })
// `of` throws on anything that is not shaped like a country code
const countryName = (code: string | null) =>
  code && /^[A-Z]{2}$/i.test(code) ? (countryNames.of(code.toUpperCase()) ?? code) : 'Not known'

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="text-xl font-extrabold">{title}</h2>
      <p className="text-sm text-faded">{note}</p>
      {children}
    </section>
  )
}

/** A table whose first column names the row. */
function Table({ heads, rows }: { heads: string[]; rows: [string | number, ...ReactNode[]][] }) {
  if (rows.length === 0) return <p className="mt-1">Nothing to show yet.</p>
  return (
    <div className="overflow-x-auto">
      <table className="mt-1 text-left">
        <thead>
          <tr>
            {heads.map((head) => (
              <th key={head} scope="col" className="pr-6 text-sm text-faded">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, name, ...cells]) => (
            <tr key={key}>
              <th scope="row" className="pr-6">
                {name}
              </th>
              {cells.map((cell, i) => (
                <td key={i} className="whitespace-nowrap pr-6">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Analytics() {
  const a = route.useLoaderData()

  const entryTable = (list: typeof a.mostRight) => (
    <Table
      heads={['Entry', 'Country', 'Found the country', 'Found the region', 'Guesses']}
      rows={list.map((e) => [
        e.id,
        <Link
          to="/admin/entry/$id"
          params={{ id: String(e.id) }}
          className="underline underline-offset-4"
        >
          {e.name}
        </Link>,
        e.country,
        `${e.countryPct}%`,
        `${e.regionPct}%`,
        number.format(e.guesses),
      ])}
    />
  )
  const roundTable = (list: typeof a.easiestRounds) => (
    <Table
      heads={['Round', 'Date', 'Average score', 'Finished']}
      rows={list.map((r) => [
        r.number,
        roundTag(shownNumber(r.number)).trim(),
        r.date,
        number.format(r.averageScore),
        number.format(r.finished),
      ])}
    />
  )

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Analytics</h1>
      <nav aria-label="Kind of play" className="mt-3 flex flex-wrap gap-2">
        {PLAY_MODES.map((mode) => (
          <Link
            key={mode}
            to="/admin/analytics"
            search={{ mode }}
            aria-current={a.mode === mode ? 'page' : undefined}
            className={`rounded-xl border-3 border-ink px-3 py-1 font-bold ${a.mode === mode ? 'bg-ink text-paper' : 'bg-paper'}`}
          >
            {MODE_NAMES[mode]}
          </Link>
        ))}
      </nav>
      <p className="mt-2 text-sm text-faded">
        Every figure below counts {MODE_NAMES[a.mode].toLowerCase()} plays only.
      </p>

      <Section
        title="Coming back"
        note="Of the players who first played (of this kind) in the last 90 days, those who played again 1 day and 7 days later (UTC days)."
      >
        <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {a.returns.map((r) => (
            <div key={r.day} className="rounded-xl border-3 border-ink bg-paper p-3">
              <dt className="text-sm font-bold text-faded">Day {r.day} return</dt>
              <dd className="text-2xl font-extrabold">
                {r.players ? `${Math.round((100 * r.returned) / r.players)}%` : 'No one yet'}
              </dd>
              {r.players > 0 && (
                <dd className="text-sm text-faded">
                  {number.format(r.returned)} of {number.format(r.players)}
                </dd>
              )}
            </div>
          ))}
        </dl>
      </Section>

      <Section
        title="Entries most players get right"
        note="By the share of guesses that found the country."
      >
        {entryTable(a.mostRight)}
      </Section>
      <Section
        title="Entries most players get wrong"
        note="By the share of guesses that found the country."
      >
        {entryTable(a.mostWrong)}
      </Section>

      <Section
        title="Countries whose entries players know best"
        note="The share of guesses that found the country, by where the entry is based."
      >
        <Table
          heads={['Country', 'Found the country', 'Guesses']}
          rows={a.countries.map((c) => [
            c.country,
            c.country,
            `${c.countryPct}%`,
            number.format(c.guesses),
          ])}
        />
      </Section>

      <Section title="Easiest rounds" note="By the average score of finished plays.">
        {roundTable(a.easiestRounds)}
      </Section>
      <Section title="Hardest rounds" note="By the average score of finished plays.">
        {roundTable(a.hardestRounds)}
      </Section>

      <Section
        title="Where players are from"
        note="By IP address. A player seen in two countries counts in both."
      >
        <Table
          heads={['Country', 'Players']}
          rows={a.playerCountries.map((c) => [
            c.country ?? '',
            countryName(c.country),
            number.format(c.players),
          ])}
        />
      </Section>
    </>
  )
}
