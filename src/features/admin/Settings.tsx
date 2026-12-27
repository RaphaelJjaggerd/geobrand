// The Settings screen (PRD §3.9). A save applies at once, without a deploy.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'

import { DEFAULT_LEGAL_TEXTS, LEGAL_PAGES, type LegalPage } from '~/core/legal'
import {
  CURRENCIES,
  PLANS,
  PRICE_CURRENCIES,
  settingsValues,
  type Plan,
  type Settings as Values,
} from '~/core/settings'
import { Button } from '~/shared/ui/Button'

import { adminClearTestData, adminGoLiveNow, adminSaveSettings } from './functions'

const route = getRouteApi('/admin/_panel/settings')
const field = 'h-10 w-full rounded-xl border-3 border-ink bg-paper px-2'
const group = 'rounded-xl border-3 border-ink bg-paper p-3'
const grid = 'grid gap-3 sm:grid-cols-2'

const numbers = [
  ['timerSeconds', 'Timer, seconds per entry'],
  ['practicePerDay', 'Free practice rounds a day'],
  ['adHintsPerDay', 'Ad hints a day'],
  ['reportsPerDay', 'Reports a day, per player'],
  ['roomSizeFree', 'Players in a free room'],
  ['roomSizePlus', 'Players in a Plus room'],
] as const

const flags = [
  ['logos', 'Logos'],
  ['ads', 'Ads'],
  ['rooms', 'Rooms'],
  ['paystack', 'Paystack'],
  ['facebook', 'Facebook sign-in'],
] as const

const planNames: Record<Plan, string> = {
  monthly: 'Plus monthly',
  yearly: 'Plus yearly',
  lifetime: 'Plus lifetime',
  pass30: 'M-Pesa pass, 30 days',
  pass365: 'M-Pesa pass, 365 days',
}

// the M-Pesa passes are Kenya's, in shillings only; the Plus plans take every currency, KES
// included, because which currency each Paystack country is charged in is card 6.1's finding
const priceCurrencies = (plan: Plan) =>
  plan === 'pass30' || plan === 'pass365' ? (['KES'] as const) : PRICE_CURRENCIES

const legalNames: Record<LegalPage, string> = {
  privacy: 'Privacy',
  terms: 'Terms',
  refunds: 'Refunds',
}

const labels: Record<string, string> = {
  round1Date: 'Round 1 date',
  goLiveAt: 'Go-live time',
  goLiveSignups: 'Go-live sign-ups',
  ...Object.fromEntries(numbers),
}

// Kenya is UTC+3 all year (the zone the server reads Round 1's date in, capitalZone('KE')), so a
// Kenya wall-clock time is the instant three hours earlier
const KENYA_MS = 3 * 3_600_000
const toKenyaInput = (iso?: string) =>
  iso ? new Date(Date.parse(iso) + KENYA_MS).toISOString().slice(0, 16) : ''
const fromKenyaInput = (text: string) =>
  text === '' ? undefined : new Date(Date.parse(`${text}:00Z`) - KENYA_MS).toISOString()

const several = (n: number, word: string) =>
  `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`

/** Wipes the test players before real ones arrive (card 11.0f). Its own form, outside Settings'. */
function ClearTestData() {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [problem, setProblem] = useState('')

  async function clear(event: FormEvent) {
    event.preventDefault()
    // Enter in the field submits too, whatever the button says
    if (word !== 'CLEAR' || busy) return
    setBusy(true)
    setProblem('')
    try {
      const counts = await adminClearTestData({ data: { confirm: word } })
      await router.invalidate()
      setDone(
        `Cleared ${several(counts.accounts, 'account')} and ${several(counts.plays, 'play')}.`,
      )
      setConfirming(false)
      setWord('')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
    setBusy(false)
  }

  return (
    <form onSubmit={clear} className={`${group} mt-4 max-w-2xl`}>
      <h2 className="font-extrabold">Test data</h2>
      <p className="my-2 text-sm">
        Deletes every account that is not an admin, every play (yours too), room results, challenge
        joins and winners, and the analytics. Entries, rounds, settings, challenges, payments and
        the audit log stay. There is no undo.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        {confirming ? (
          <>
            <label className="grid gap-1 text-sm font-bold">
              Type CLEAR to confirm
              <input
                value={word}
                onChange={(event) => setWord(event.target.value)}
                autoComplete="off"
                className={field}
              />
            </label>
            <Button type="submit" className="h-10" disabled={word !== 'CLEAR' || busy}>
              Delete test data
            </Button>
            <Button
              type="button"
              className="h-10"
              onClick={() => {
                setConfirming(false)
                setWord('')
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <Button
            type="button"
            className="h-10"
            onClick={() => {
              setDone('')
              setConfirming(true)
            }}
          >
            Clear test data
          </Button>
        )}
      </div>
      {done && <p className="mt-2 font-bold">{done}</p>}
      {problem && (
        <p role="alert" className="mt-2 font-bold">
          {problem}
        </p>
      )}
    </form>
  )
}

/** The form's fields as settings. An empty number is not a zero; an empty rate is not set. */
function read(form: FormData, preview: boolean) {
  const value = (name: string) => {
    const text = String(form.get(name) ?? '').trim()
    return text === '' ? undefined : Number(text)
  }
  return {
    round1Date: String(form.get('round1Date') ?? ''),
    ...Object.fromEntries(numbers.map(([name]) => [name, value(name)])),
    legal: {
      contact: String(form.get('legal.contact') ?? '').trim(),
      ...Object.fromEntries(
        LEGAL_PAGES.map((page) => {
          const text = String(form.get(`legal.${page}`) ?? '')
          // an untouched draft is not saved, so it follows the draft if the draft changes
          return [page, text.trim() === DEFAULT_LEGAL_TEXTS[page] ? '' : text]
        }),
      ),
    },
    // not on the form: Admin cannot turn the preview on or off, only go live
    preview,
    goLiveAt: fromKenyaInput(String(form.get('goLiveAt') ?? '')),
    goLiveSignups: value('goLiveSignups'),
    flags: Object.fromEntries(flags.map(([name]) => [name, form.has(name)])),
    exchangeRates: Object.fromEntries(CURRENCIES.map((code) => [code, value(code)])),
    prices: Object.fromEntries(
      PLANS.map((plan) => [
        plan,
        Object.fromEntries(priceCurrencies(plan).map((c) => [c, value(`price.${plan}.${c}`)])),
      ]),
    ),
  }
}

export function Settings() {
  const settings: Values = route.useLoaderData()
  const router = useRouter()
  const [saved, setSaved] = useState(false)
  const [problem, setProblem] = useState('')
  const [confirming, setConfirming] = useState(false)

  async function goLive() {
    setProblem('')
    try {
      await adminGoLiveNow()
      await router.invalidate()
      setConfirming(false)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaved(false)
    setProblem('')
    const parsed = settingsValues.safeParse(
      read(new FormData(event.currentTarget), settings.preview),
    )
    if (!parsed.success) {
      const { path, message } = parsed.error.issues[0]!
      const at = String(path.at(-1))
      setProblem(`${labels[at] ?? at}: ${message}`)
      return
    }
    try {
      await adminSaveSettings({ data: parsed.data })
      await router.invalidate()
      setSaved(true)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Settings</h1>
      <form onSubmit={save} noValidate className="mt-4 flex max-w-2xl flex-col gap-4">
        <fieldset className={group}>
          <legend className="px-1 font-extrabold">Game and limits</legend>
          <div className={grid}>
            <label className="grid gap-1 text-sm font-bold">
              Round 1 date
              <input
                name="round1Date"
                type="date"
                defaultValue={settings.round1Date}
                className={field}
              />
            </label>
            {numbers.map(([name, label]) => (
              <label key={name} className="grid gap-1 text-sm font-bold">
                {label}
                <input name={name} type="number" defaultValue={settings[name]} className={field} />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className={group}>
          <legend className="px-1 font-extrabold">Features</legend>
          <div className={grid}>
            {flags.map(([name, label]) => (
              <label key={name} className="flex items-center gap-2 font-bold">
                <input
                  name={name}
                  type="checkbox"
                  defaultChecked={settings.flags[name]}
                  className="size-5"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className={group}>
          <legend className="px-1 font-extrabold">Go live</legend>
          {settings.preview ? (
            <>
              <p className="mb-2 text-sm">
                The site is in preview. It goes live at the first condition met, and that Kenya date
                becomes Round 1. Going live cannot be undone from here. Plus and ads stay their own
                switches.
              </p>
              <div className={grid}>
                <label className="grid gap-1 text-sm font-bold">
                  Go-live time (Kenya time)
                  <input
                    name="goLiveAt"
                    type="datetime-local"
                    defaultValue={toKenyaInput(settings.goLiveAt)}
                    className={field}
                  />
                </label>
                <label className="grid gap-1 text-sm font-bold">
                  Go live at this many sign-ups
                  <input
                    name="goLiveSignups"
                    type="number"
                    defaultValue={settings.goLiveSignups ?? ''}
                    className={field}
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {confirming ? (
                  <>
                    <span className="font-bold">Take the site live now?</span>
                    <Button look="lime" type="button" className="h-10" onClick={goLive}>
                      Yes, go live
                    </Button>
                    <Button type="button" className="h-10" onClick={() => setConfirming(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button type="button" className="h-10" onClick={() => setConfirming(true)}>
                    Go live now
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm font-bold">The site is live.</p>
          )}
        </fieldset>
        <fieldset className={group}>
          <legend className="px-1 font-extrabold">Exchange rates</legend>
          <div className={grid}>
            {CURRENCIES.map((code) => (
              <label key={code} className="grid gap-1 text-sm font-bold">
                US dollars for 1 {code}
                <input
                  name={code}
                  type="number"
                  step="any"
                  defaultValue={settings.exchangeRates[code] ?? ''}
                  className={field}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className={group}>
          <legend className="px-1 font-extrabold">Prices</legend>
          <p className="mb-2 text-sm">
            In the currency's smallest unit (cents for dollars). A change applies to new purchases;
            running subscriptions keep their price. Empty is not on sale.
          </p>
          <div className={grid}>
            {PLANS.flatMap((plan) =>
              priceCurrencies(plan).map((code) => (
                <label key={`${plan}${code}`} className="grid gap-1 text-sm font-bold">
                  {planNames[plan]}, {code}
                  <input
                    name={`price.${plan}.${code}`}
                    type="number"
                    defaultValue={settings.prices[plan][code] ?? ''}
                    className={field}
                  />
                </label>
              )),
            )}
          </div>
        </fieldset>
        <fieldset className={group}>
          <legend className="px-1 font-extrabold">Legal pages</legend>
          <p className="mb-2 text-sm">
            Plain text. A blank line starts a paragraph, a line that begins with "## " is a heading,
            and {'{contact}'} is replaced by the contact address. An empty text shows the draft.
          </p>
          <div className="grid gap-3">
            <label className="grid gap-1 text-sm font-bold">
              Contact address
              <input
                name="legal.contact"
                type="text"
                defaultValue={settings.legal.contact}
                className={field}
              />
            </label>
            {LEGAL_PAGES.map((page) => (
              <label key={page} className="grid gap-1 text-sm font-bold">
                {legalNames[page]} text
                <textarea
                  name={`legal.${page}`}
                  rows={10}
                  defaultValue={settings.legal[page] || DEFAULT_LEGAL_TEXTS[page]}
                  className="w-full rounded-xl border-3 border-ink bg-paper p-2 font-mono text-xs"
                />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button look="lime" type="submit" className="h-10">
            Save settings
          </Button>
          {saved && (
            <p role="status" className="font-bold">
              Saved.
            </p>
          )}
          {problem && (
            <p role="alert" className="font-bold">
              {problem}
            </p>
          )}
        </div>
      </form>
      {settings.preview && <ClearTestData />}
    </>
  )
}
