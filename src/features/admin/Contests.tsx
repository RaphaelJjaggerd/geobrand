// The Contests screen (PRD §3.15, §3.9): list, create, edit, and the partner logo. A logo is
// uploaded to a saved contest, so a new one is saved first and then stays open.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'

import { countryName } from '~/core/countries'
import { Button } from '~/shared/ui/Button'

import {
  adminContestResults,
  adminDisqualifyMember,
  adminSetWinnerPrize,
  adminSaveContest,
  adminUploadContestLogo,
} from './functions'
import { LOGO_MAX_BYTES } from './inputs'

const route = getRouteApi('/admin/_panel/contests')
const field = 'h-10 w-full min-w-0 rounded-xl border-3 border-ink bg-paper px-2 font-normal'
const area = 'w-full rounded-xl border-3 border-ink bg-paper p-2 font-normal'
const label = 'grid content-start gap-1 text-sm font-bold'
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
type LogoType = (typeof LOGO_TYPES)[number]

type Contest = Awaited<ReturnType<(typeof route)['useLoaderData']>>[number]

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('The file could not be read'))
    reader.readAsDataURL(file)
  })

export function Contests() {
  const list: Contest[] = route.useLoaderData()
  // the open form: a contest's id, 'new', or none
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [resultsOf, setResultsOf] = useState<number | null>(null)
  const open = list.find((c) => c.id === editing)

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight">Challenges</h1>
        <Button look="lime" className="h-10" onClick={() => setEditing('new')}>
          New challenge
        </Button>
      </div>
      {list.length === 0 && <p className="mt-4 text-faded">No challenges yet.</p>}
      <ul className="mt-4 flex flex-col gap-3">
        {list.map((contest) => (
          <li
            key={contest.id}
            className="flex flex-wrap items-center gap-3 rounded-xl border-3 border-ink bg-paper p-3"
          >
            {contest.logoKey && <Logo contest={contest} />}
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <p className="font-extrabold">
                {contest.partnerName} · {contest.code}
              </p>
              <p className="text-sm text-faded">
                {contest.city}, {countryName(contest.country) ?? contest.country} ·{' '}
                <span className="whitespace-nowrap">{contest.firstDay}</span> to{' '}
                <span className="whitespace-nowrap">{contest.lastDay}</span> ·{' '}
                {contest.winnersPerDay} {contest.winnersPerDay === 1 ? 'winner' : 'winners'} a day
              </p>
            </div>
            <Button
              className="h-10"
              aria-label={`Edit ${contest.code}`}
              onClick={() => setEditing(contest.id)}
            >
              Edit
            </Button>
            <Button
              className="h-10"
              aria-label={`Results of ${contest.code}`}
              onClick={() => setResultsOf(contest.id)}
            >
              Results
            </Button>
          </li>
        ))}
      </ul>
      {resultsOf !== null && (
        <Results key={resultsOf} contest={list.find((c) => c.id === resultsOf)} />
      )}
      {editing !== null && (
        // keyed, so the fields are filled afresh for each contest
        <Editor key={editing} contest={open} onSaved={setEditing} />
      )}
    </>
  )
}

type ContestResults = Awaited<ReturnType<typeof adminContestResults>>

/** The settled days of a contest with their winners, and a disqualify form for each winner. */
function Results({ contest }: { contest?: Contest }) {
  const [results, setResults] = useState<ContestResults | null>(null)
  const [problem, setProblem] = useState('')
  const contestId = contest?.id
  const load = useCallback(async () => {
    if (contestId) setResults(await adminContestResults({ data: { contestId } }))
  }, [contestId])
  useEffect(() => {
    load().catch((error: unknown) => setProblem(error instanceof Error ? error.message : 'Failed'))
  }, [load])

  async function savePrize(event: FormEvent<HTMLFormElement>, userId: string) {
    event.preventDefault()
    if (!contestId) return
    const prize = String(new FormData(event.currentTarget).get('prize') ?? '')
    setProblem('')
    try {
      await adminSetWinnerPrize({ data: { contestId, userId, prize } })
      await load()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  async function disqualify(event: FormEvent<HTMLFormElement>, userId: string) {
    event.preventDefault()
    if (!contestId) return
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '')
    setProblem('')
    try {
      await adminDisqualifyMember({ data: { contestId, userId, reason } })
      await load()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  if (!contest) return null
  return (
    <section
      aria-label={`Results of ${contest.code}`}
      className="mt-6 grid gap-3 rounded-xl border-3 border-ink p-3"
    >
      <h2 className="text-xl font-extrabold">Results of {contest.code}</h2>
      {problem && (
        <p role="alert" className="font-bold">
          {problem}
        </p>
      )}
      {results?.days.length === 0 && (
        <p className="text-faded">
          No day is settled yet. A day settles after it ends in{' '}
          {countryName(contest.country) ?? contest.country}.
        </p>
      )}
      {results?.days.map((day) => (
        <div key={day.day} className="grid gap-2">
          <h3 className="font-extrabold">{day.day}</h3>
          {day.winners.length === 0 && <p className="text-sm text-faded">No winner.</p>}
          {day.winners.map((w) => (
            <div key={w.userId} className="grid gap-2">
              <form
                onSubmit={(event) => disqualify(event, w.userId)}
                className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]"
              >
                <span className="min-w-0 flex-1">
                  Place {w.place}: {w.nickname ?? 'Player'} ({w.email}) · {w.total}
                </span>
                <input
                  name="reason"
                  required
                  maxLength={300}
                  placeholder="Reason"
                  aria-label={`Reason to disqualify ${w.nickname ?? w.userId}`}
                  className={`${field} sm:w-64`}
                />
                <Button type="submit" className="h-10">
                  Disqualify
                </Button>
              </form>
              <form
                onSubmit={(event) => savePrize(event, w.userId)}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  name="prize"
                  required
                  maxLength={500}
                  defaultValue={w.prize ?? ''}
                  placeholder="Voucher or instruction"
                  aria-label={`Prize for ${w.nickname ?? w.userId}`}
                  className={`${field} min-w-0 flex-1`}
                />
                <Button type="submit" className="h-10">
                  Save prize
                </Button>
              </form>
            </div>
          ))}
        </div>
      ))}
      {results && results.disqualified.length > 0 && (
        <div>
          <h3 className="font-extrabold">Disqualified</h3>
          <ul className="text-sm [overflow-wrap:anywhere]">
            {results.disqualified.map((d) => (
              <li key={d.userId}>
                {d.nickname ?? d.userId}: {d.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** The partner's logo; a new upload gets a new key, which steps around the browser's cache. */
function Logo({ contest }: { contest: Contest }) {
  return (
    <img
      src={`/api/contest-logo/${contest.id}?v=${contest.logoKey}`}
      alt={`${contest.partnerName} logo`}
      className="size-13 flex-none rounded-[14px] border-3 border-ink bg-paper object-contain"
    />
  )
}

function Editor({ contest, onSaved }: { contest?: Contest; onSaved: (id: number) => void }) {
  const router = useRouter()
  const [problem, setProblem] = useState('')
  const [done, setDone] = useState('')
  const [country, setCountry] = useState(contest?.country ?? 'KE')

  async function run(change: () => Promise<string>) {
    setProblem('')
    setDone('')
    try {
      const message = await change()
      await router.invalidate()
      setDone(message)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '')
    if (countryName(country.toUpperCase()) === null) return setProblem('Not a country code')
    return run(async () => {
      const { id } = await adminSaveContest({
        data: {
          id: contest?.id,
          code: text('code'),
          partnerName: text('partnerName'),
          prize: text('prize'),
          country: text('country'),
          city: text('city'),
          firstDay: text('firstDay'),
          lastDay: text('lastDay'),
          winnersPerDay: Number(text('winnersPerDay')) as 1 | 2,
          claimDays: Number(text('claimDays')),
          terms: text('terms'),
        },
      })
      // the list is read before the form turns to the saved contest
      await router.invalidate()
      onSaved(id)
      return 'Saved'
    })
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !contest) return
    if (!LOGO_TYPES.includes(file.type as LogoType))
      return setProblem('A logo must be a PNG, JPEG or WebP')
    if (file.size > LOGO_MAX_BYTES)
      return setProblem(`A logo must be at most ${LOGO_MAX_BYTES / 1000} KB`)
    await run(async () => {
      await adminUploadContestLogo({
        data: { id: contest.id, contentType: file.type as LogoType, data: await toBase64(file) },
      })
      return 'Logo uploaded'
    })
  }

  return (
    <form
      onSubmit={save}
      aria-label={contest ? `Edit ${contest.code}` : 'New challenge'}
      className="mt-6 grid gap-3 rounded-xl border-3 border-ink p-3 sm:grid-cols-2"
    >
      <h2 className="text-xl font-extrabold sm:col-span-2">
        {contest ? `Edit ${contest.code}` : 'New challenge'}
      </h2>
      <label className={label}>
        Partner name
        <input
          name="partnerName"
          required
          maxLength={80}
          defaultValue={contest?.partnerName}
          className={field}
        />
      </label>
      <label className={label}>
        Join code (3 to 20 letters and numbers)
        <input
          name="code"
          required
          pattern="\s*[A-Za-z0-9]{3,20}\s*"
          defaultValue={contest?.code}
          className={field}
        />
      </label>
      <label className={`${label} sm:col-span-2`}>
        Prize
        <textarea
          name="prize"
          required
          maxLength={500}
          rows={2}
          defaultValue={contest?.prize}
          className={area}
        />
      </label>
      <label className={label}>
        <span>
          Country code
          <span className="font-normal text-faded">
            {' '}
            ({countryName(country.toUpperCase()) ?? 'two letters, such as KE'})
          </span>
        </span>
        <input
          name="country"
          required
          maxLength={2}
          value={country}
          onChange={(event) => setCountry(event.target.value)}
          className={field}
        />
      </label>
      <label className={label}>
        City
        <input name="city" required maxLength={60} defaultValue={contest?.city} className={field} />
      </label>
      <label className={label}>
        First day
        <input
          name="firstDay"
          type="date"
          required
          defaultValue={contest?.firstDay}
          className={field}
        />
      </label>
      <label className={label}>
        Last day
        <input
          name="lastDay"
          type="date"
          required
          defaultValue={contest?.lastDay}
          className={field}
        />
      </label>
      <label className={label}>
        Winners per day
        <select name="winnersPerDay" defaultValue={contest?.winnersPerDay ?? 1} className={field}>
          <option value={1}>1</option>
          <option value={2}>2</option>
        </select>
      </label>
      <label className={label}>
        Claim window (days)
        <input
          name="claimDays"
          type="number"
          required
          min={1}
          max={365}
          defaultValue={contest?.claimDays ?? 14}
          className={field}
        />
      </label>
      <label className={`${label} sm:col-span-2`}>
        Terms
        <textarea
          name="terms"
          required
          maxLength={5000}
          rows={5}
          defaultValue={contest?.terms}
          className={area}
        />
      </label>
      {contest ? (
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          {contest.logoKey && <Logo contest={contest} />}
          <label className={label}>
            Partner logo (PNG, JPEG or WebP, up to {LOGO_MAX_BYTES / 1000} KB)
            <input type="file" accept={LOGO_TYPES.join()} onChange={upload} />
          </label>
        </div>
      ) : (
        <p className="text-sm text-faded sm:col-span-2">
          Save the challenge to add the partner logo.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button look="lime" type="submit" className="h-10">
          Save challenge
        </Button>
        {done && (
          <p role="status" className="font-bold">
            {done}
          </p>
        )}
        {problem && (
          <p role="alert" className="font-bold">
            {problem}
          </p>
        )}
      </div>
    </form>
  )
}
