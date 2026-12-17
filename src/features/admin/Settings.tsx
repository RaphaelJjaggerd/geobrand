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

import { adminSaveSettings } from './functions'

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
  ...Object.fromEntries(numbers),
}

/** The form's fields as settings. An empty number is not a zero; an empty rate is not set. */
function read(form: FormData) {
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
    preview: form.has('preview'),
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

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaved(false)
    setProblem('')
    const parsed = settingsValues.safeParse(read(new FormData(event.currentTarget)))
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
            <label className="flex items-center gap-2 font-bold">
              <input
                name="preview"
                type="checkbox"
                defaultChecked={settings.preview}
                className="size-5"
              />
              Preview
            </label>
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
    </>
  )
}
