// The Settings screen (PRD §3.9). A save applies at once, without a deploy.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'

import { CURRENCIES, settingsValues, type Settings as Values } from '~/core/settings'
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

const labels: Record<string, string> = Object.fromEntries(numbers)

/** The form's fields as settings. An empty number is not a zero; an empty rate is not set. */
function read(form: FormData) {
  const value = (name: string) => {
    const text = String(form.get(name) ?? '').trim()
    return text === '' ? undefined : Number(text)
  }
  return {
    ...Object.fromEntries(numbers.map(([name]) => [name, value(name)])),
    flags: Object.fromEntries(flags.map(([name]) => [name, form.has(name)])),
    exchangeRates: Object.fromEntries(CURRENCIES.map((code) => [code, value(code)])),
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
