// The Analytics screen (PRD §3.9).
import { getRouteApi, Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'

import type { Device } from '~/core/device'
import { PLAY_MODES, type PlayMode } from '~/core/play-mode'
import { roundTag, shownNumber } from '~/core/preview'

import type { analyticsActions } from './analytics.server'
import { RANGES } from './inputs'

type Dashboard = Awaited<ReturnType<typeof analyticsActions.analytics>>['dashboard']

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

const DEVICE_NAMES: Record<Device, string> = {
  phone: 'Phone',
  tablet: 'Tablet',
  desktop: 'Desktop',
}
/** The flag emoji of a country code: two regional indicator letters. */
const flag = (code: string | null) =>
  code && /^[A-Z]{2}$/i.test(code)
    ? String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)))
    : '🌍'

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

/** A figure and how it moved against the range before. */
function Headline({ h }: { h: Dashboard['headlines'][number] }) {
  const percent = h.key === 'returningShare'
  const text = h.value === null ? 'No one yet' : `${number.format(h.value)}${percent ? '%' : ''}`
  return (
    <div className="rounded-xl border-3 border-ink bg-paper p-3">
      <dt className="text-sm font-bold text-faded">{h.name}</dt>
      <dd className="text-2xl font-extrabold">{text}</dd>
      <dd className="text-sm text-faded">
        {h.change === null
          ? 'No change to show'
          : `${h.change > 0 ? '+' : ''}${h.change}${percent ? ' points' : '%'} on the range before`}
      </dd>
    </div>
  )
}

/** Rows with a bar behind the label, as long as the row's share of the largest. */
function Panel({
  title,
  rows,
}: {
  title: string
  rows: { key: string; label: ReactNode; count: number; share: number }[]
}) {
  return (
    <section aria-label={title} className="rounded-xl border-3 border-ink bg-paper p-3">
      <h3 className="text-sm font-bold text-faded">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-1">Nothing to show yet.</p>
      ) : (
        <ul className="mt-2 grid gap-1">
          {rows.map((row) => (
            <li key={row.key} className="relative flex justify-between gap-3 rounded px-2 py-1">
              <span
                aria-hidden
                data-testid="bar"
                className="absolute inset-y-0 left-0 rounded bg-mist"
                style={{ width: `${Math.round(row.share * 100)}%` }}
              />
              <span className="relative">{row.label}</span>
              <span className="relative font-bold tabular-nums">{number.format(row.count)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Daily players as columns, with the day's plays as a mark above each. */
function MainChart({ daily }: { daily: Dashboard['daily'] }) {
  const [picked, setPicked] = useState(daily.length - 1)
  const top = Math.max(1, ...daily.map((d) => d.plays))
  const day = daily[picked]!
  return (
    <figure className="mt-3 rounded-xl border-3 border-ink bg-paper p-3">
      <figcaption>
        <h3 className="text-sm font-bold text-faded">Players and plays each day</h3>
        <p className="font-extrabold">
          {day.date}: {number.format(day.players)} players, {number.format(day.plays)} plays
        </p>
      </figcaption>
      <div className="mt-2 flex h-32 gap-0.5 border-b border-faded">
        {daily.map((d, i) => (
          <div
            key={d.date}
            data-testid="day"
            onPointerEnter={() => setPicked(i)}
            onPointerDown={() => setPicked(i)}
            className={`relative flex flex-1 items-end justify-center ${i === picked ? 'bg-mist' : ''}`}
          >
            <div
              className={`absolute w-full max-w-6 rounded-t ${d.plays ? 'border-2 border-ink' : ''}`}
              style={{ height: `${(d.plays / top) * 100}%` }}
            />
            <div
              className={`w-full max-w-6 rounded-t ${i === picked ? 'bg-ink' : 'bg-ocean'}`}
              style={{ height: `${(d.players / top) * 100}%` }}
            />
          </div>
        ))}
      </div>
      <p className="mt-1 flex justify-between text-xs text-faded">
        <span>{daily[0]!.date}</span>
        <span>{daily.at(-1)!.date}</span>
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer font-bold">Show as a table</summary>
        <div className="mt-1 max-h-64 overflow-auto">
          <table className="text-left whitespace-nowrap tabular-nums">
            <thead>
              <tr>
                {['Day', 'Players', 'Plays'].map((head) => (
                  <th key={head} scope="col" className="pr-6 text-sm text-faded">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date}>
                  <th scope="row" className="pr-6">
                    {d.date}
                  </th>
                  <td className="pr-6">{number.format(d.players)}</td>
                  <td className="pr-6">{number.format(d.plays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}

export function Analytics() {
  const a = route.useLoaderData()
  const d = a.dashboard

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
      <nav aria-label="Range" className="mt-3 flex flex-wrap gap-2">
        {RANGES.map((days) => (
          <Link
            key={days}
            to="/admin/analytics"
            search={{ mode: a.mode, days }}
            aria-current={d.days === days ? 'page' : undefined}
            className={`rounded-xl border-3 border-ink px-3 py-1 font-bold ${d.days === days ? 'bg-ink text-paper' : 'bg-paper'}`}
          >
            {days} days
          </Link>
        ))}
      </nav>
      <p className="mt-2 text-sm text-faded">
        {d.from} to {d.to} (UTC), every kind of play. <strong>{number.format(d.playingNow)}</strong>{' '}
        {d.playingNow === 1 ? 'player is' : 'players are'} in a round now.
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {d.headlines.map((h) => (
          <Headline key={h.key} h={h} />
        ))}
      </dl>
      <MainChart key={d.days} daily={d.daily} />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Panel
          title="Countries"
          rows={d.countries.map((c) => ({
            key: c.code ?? 'none',
            label: `${flag(c.code)} ${countryName(c.code)}`,
            count: c.count,
            share: c.share,
          }))}
        />
        <Panel
          title="Devices"
          rows={d.devices.map((x) => ({
            key: x.device ?? 'none',
            label: x.device ? DEVICE_NAMES[x.device] : 'Not known',
            count: x.count,
            share: x.share,
          }))}
        />
        <Panel
          title="Kinds of play"
          rows={d.modes.map((m) => ({
            key: m.mode,
            label: MODE_NAMES[m.mode],
            count: m.count,
            share: m.share,
          }))}
        />
        <Panel
          title="Challenges joined"
          rows={d.contests.map((c) => ({
            key: String(c.id),
            label: c.name,
            count: c.count,
            share: c.share,
          }))}
        />
      </div>

      <Section
        title="Promoters"
        note="What each ?ref= link brought in these days: accounts on the list that signed up, and plays of every kind."
      >
        <Table
          heads={['Ref', 'Sign-ups', 'Plays']}
          rows={d.promoters.map((p) => [
            p.ref ?? '',
            p.ref ?? 'no ref',
            number.format(p.signUps),
            number.format(p.plays),
          ])}
        />
      </Section>

      <h2 className="mt-8 text-2xl font-extrabold">Entries, rounds and returns by kind of play</h2>
      <nav aria-label="Kind of play" className="mt-3 flex flex-wrap gap-2">
        {PLAY_MODES.map((mode) => (
          <Link
            key={mode}
            to="/admin/analytics"
            search={{ mode, days: d.days }}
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
