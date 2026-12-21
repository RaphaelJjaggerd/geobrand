// Create and edit an entry (PRD §3.9). The places are picked on the map; the server
// checks each one with `hit` and assigns the region.
import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'

import { FACT_MAX } from '~/core/fact'
import type { Geo } from '~/shared/geo/engine/geo'
import type { MapOptions, MapView } from '~/shared/geo/view/map-view'
import { mapStyle } from '~/shared/geo/view/skin'
import { Button } from '~/shared/ui/Button'
import { Globe } from '~/shared/ui/Globe'

import { FactcheckButton } from './FactcheckButton'
import { adminSaveEntry, adminSetEntryStatus } from './functions'
import { LogoPanel } from './LogoPanel'

declare global {
  interface Window {
    // test hook for the end-to-end checks, as on the globe demo page
    __picker?: MapView
  }
}

const route = getRouteApi('/admin/_panel/entry/$id')
const field = 'h-10 w-full rounded-xl border-3 border-ink bg-paper px-2 font-normal'

type Target = 'base' | 'origin'
type Pin = { lat: number; lon: number }

/** A server function refusal by zod arrives as a JSON list of issues; show the messages. */
function messageOf(error: unknown) {
  if (!(error instanceof Error)) return 'The change failed'
  try {
    const issues: unknown = JSON.parse(error.message)
    if (Array.isArray(issues)) {
      const messages = issues.map((i) => (i as { message?: unknown })?.message).filter(Boolean)
      if (messages.length > 0) return messages.join('. ')
    }
  } catch {
    // not JSON: a plain message
  }
  return error.message
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-sm font-bold">
      {label}
      {children}
    </label>
  )
}

export function EntryEditor() {
  const { entry, choices } = route.useLoaderData()
  const router = useRouter()
  const navigate = route.useNavigate()
  const view = useRef<MapView | null>(null)
  const geo = useRef<Geo | null>(null)

  const [problem, setProblem] = useState('')
  const [saved, setSaved] = useState('')
  const [target, setTarget] = useState<Target>('base')
  const [base, setBase] = useState<Pin | null>(entry ? { lat: entry.lat, lon: entry.lon } : null)
  const [origin, setOrigin] = useState<Pin | null>(
    entry?.originLat != null && entry.originLon != null
      ? { lat: entry.originLat, lon: entry.originLon }
      : null,
  )
  const [country, setCountry] = useState(entry?.country ?? '')
  const [originCountry, setOriginCountry] = useState(entry?.originCountry ?? '')
  const [originCity, setOriginCity] = useState(entry?.originCity ?? '')
  const [found, setFound] = useState('')

  // refs hold what the map's tap handler reads, since the options are read once
  const now = useRef({ target, base, origin, country, originCountry })
  now.current = { target, base, origin, country, originCountry }

  const mark = (b: Pin | null, o: Pin | null) =>
    view.current?.setMarks({ guess: b, answers: o ? [o] : [] })

  const [options] = useState<MapOptions>(() => ({
    style: mapStyle,
    zoomOut: 0.35,
    onTap: (lat, lon) => {
      const pin = { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4 }
      const hit = geo.current?.hit(lat, lon)
      setFound(hit ? `${hit.c}${hit.r ? ` / ${hit.r}` : ''}` : 'Not on land')
      const at = now.current
      if (at.target === 'base') {
        setBase(pin)
        if (!at.country && hit) setCountry(hit.c)
        mark(pin, at.origin)
      } else {
        setOrigin(pin)
        if (!at.originCountry && hit) setOriginCountry(hit.c)
        mark(at.base, pin)
      }
    },
  }))

  const onReady = (map: MapView, loaded: Geo) => {
    view.current = map
    geo.current = loaded
    window.__picker = map
    const at = now.current
    mark(at.base, at.origin)
    // both places in view when there are two (a founding place abroad is not off screen)
    if (at.base && at.origin) map.fit(at.base, at.origin, 0)
    else if (entry?.country) map.jump(entry.country)
  }

  async function run(change: () => Promise<unknown>, done: string) {
    setProblem('')
    setSaved('')
    try {
      await change()
      setSaved(done)
      await router.invalidate()
    } catch (error) {
      setProblem(messageOf(error))
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '')
    const withOrigin = originCountry !== '' || originCity !== '' || origin !== null
    setProblem('')
    setSaved('')
    if (!base) return setProblem('Pick the place on the map')
    try {
      const result = await adminSaveEntry({
        data: {
          id: entry?.id,
          name: text('name'),
          initials: text('initials'),
          kind: text('kind') as 'brand',
          label: text('label'),
          category: text('category'),
          tier: Number(text('tier')) as 1,
          year: Number(text('year')),
          city: text('city'),
          lat: base.lat,
          lon: base.lon,
          country,
          ...(withOrigin
            ? {
                originCity,
                originLat: origin?.lat,
                originLon: origin?.lon,
                originCountry,
              }
            : {}),
          domain: text('domain'),
          notes: text('notes'),
          fact: text('fact'),
        },
      })
      setSaved(`Saved. Region: ${result.region || 'none'}`)
      if (!entry) await navigate({ to: '/admin/entry/$id', params: { id: String(result.id) } })
      else await router.invalidate()
    } catch (error) {
      setProblem(messageOf(error))
    }
  }

  const pinText = (pin: Pin | null) => (pin ? `${pin.lat}, ${pin.lon}` : 'not picked')

  return (
    <>
      <p>
        <Link to="/admin/entries" search={{ page: 1 }} className="font-bold underline">
          ← Entries
        </Link>
      </p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight">
        {entry ? `Edit ${entry.name}` : 'New entry'}
      </h1>
      {entry && (
        <p className="mt-1 text-sm" role="status">
          Status: <strong>{entry.status}</strong>
          {entry.region === '' && ' · no region'}
        </p>
      )}

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <form
          // a saved entry shows its new values; a new form starts empty
          key={entry ? `${entry.id}-${entry.updatedAt}` : 'new'}
          onSubmit={save}
          className="grid content-start gap-3 sm:grid-cols-2"
        >
          <Field label="Name">
            <input name="name" required defaultValue={entry?.name} className={field} />
          </Field>
          <Field label="Initials">
            <input
              name="initials"
              placeholder="from the name"
              maxLength={4}
              defaultValue={entry?.initials}
              className={field}
            />
          </Field>
          <Field label="Kind">
            <select name="kind" defaultValue={entry?.kind ?? 'brand'} className={field}>
              <option value="brand">Brand</option>
              <option value="athlete">Athlete</option>
            </select>
          </Field>
          <Field label="Label">
            <input
              name="label"
              required
              list="labels"
              defaultValue={entry?.label}
              className={field}
            />
          </Field>
          <Field label="Category">
            <select
              name="category"
              required
              defaultValue={entry?.category ?? choices.categories[0]?.slug}
              className={field}
            >
              {choices.categories.map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tier">
            <select name="tier" defaultValue={entry?.tier ?? 3} className={field}>
              {[1, 2, 3].map((tier) => (
                <option key={tier}>{tier}</option>
              ))}
            </select>
          </Field>
          <Field label="Year">
            <input
              name="year"
              type="number"
              required
              defaultValue={entry?.year}
              className={field}
            />
          </Field>
          <Field label="Website domain (brands)">
            <input name="domain" defaultValue={entry?.domain ?? ''} className={field} />
          </Field>

          {entry?.kind === 'brand' && (
            <LogoPanel
              id={entry.id}
              logoKey={entry.logoKey}
              logoHidden={entry.logoHidden}
              domain={entry.domain}
            />
          )}

          <fieldset className="grid gap-3 rounded-xl border-3 border-ink p-3 sm:col-span-2 sm:grid-cols-2">
            <legend className="px-1 font-bold">Based in, or born in</legend>
            <Field label="City">
              <input name="city" required defaultValue={entry?.city} className={field} />
            </Field>
            <Field label="Country">
              <input
                name="country"
                required
                list="countries"
                value={country}
                onChange={(event) => setCountry(event.target.value)}
                className={field}
              />
            </Field>
            <p className="sm:col-span-2" data-testid="base-pin">
              Point: {pinText(base)}
            </p>
          </fieldset>

          <fieldset className="grid gap-3 rounded-xl border-3 border-ink p-3 sm:col-span-2 sm:grid-cols-2">
            <legend className="px-1 font-bold">Founded elsewhere (optional)</legend>
            <Field label="Founding city">
              <input
                name="originCity"
                value={originCity}
                onChange={(event) => setOriginCity(event.target.value)}
                className={field}
              />
            </Field>
            <Field label="Founding country">
              <input
                name="originCountry"
                list="countries"
                value={originCountry}
                onChange={(event) => setOriginCountry(event.target.value)}
                className={field}
              />
            </Field>
            <p className="sm:col-span-2" data-testid="origin-pin">
              Point: {pinText(origin)}
            </p>
            <Button
              type="button"
              className="h-10 sm:col-span-2"
              onClick={() => {
                setOrigin(null)
                setOriginCountry('')
                setOriginCity('')
                mark(base, null)
              }}
            >
              Clear the founding place
            </Button>
          </fieldset>

          <Field label="Fact (shown on the result screen, at most 200 characters)">
            <textarea
              name="fact"
              rows={2}
              maxLength={FACT_MAX}
              defaultValue={entry?.fact ?? ''}
              className={`${field} h-auto py-1`}
            />
          </Field>

          <Field label="Notes">
            <textarea
              name="notes"
              rows={2}
              defaultValue={entry?.notes ?? ''}
              className={`${field} h-auto py-1`}
            />
          </Field>
          <datalist id="labels">
            {choices.labels.map((label) => (
              <option key={label} value={label} />
            ))}
          </datalist>
          <datalist id="countries">
            {choices.countries.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button look="lime" type="submit" className="h-10">
              Save entry
            </Button>
            {entry &&
              (['live', 'review', 'hidden'] as const)
                .filter((status) => status !== entry.status)
                .map((status) => (
                  <Button
                    key={status}
                    type="button"
                    className="h-10"
                    onClick={() =>
                      run(
                        () => adminSetEntryStatus({ data: { id: entry.id, status } }),
                        `Status is now ${status}`,
                      )
                    }
                  >
                    {status === 'live'
                      ? 'Make live'
                      : status === 'review'
                        ? 'Send to review'
                        : 'Hide'}
                  </Button>
                ))}
            {entry && <FactcheckButton id={entry.id} />}
            {entry && <FactcheckButton id={entry.id} facts />}
          </div>
          {problem && (
            <p role="alert" className="font-bold sm:col-span-2">
              {problem}
            </p>
          )}
          {saved && (
            <p role="status" className="font-bold sm:col-span-2">
              {saved}
            </p>
          )}
        </form>

        <div className="grid content-start gap-2 max-lg:order-first">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Pick a place">
            {(['base', 'origin'] as const).map((t) => (
              <Button
                key={t}
                type="button"
                className="h-10"
                aria-pressed={target === t}
                onClick={() => setTarget(t)}
              >
                {t === 'base' ? 'Pick base place' : 'Pick founding place'}
              </Button>
            ))}
            <Button
              type="button"
              className="h-10"
              aria-label="Zoom in"
              onClick={() => view.current?.zoomBy(1.6)}
            >
              +
            </Button>
            <Button
              type="button"
              className="h-10"
              aria-label="Zoom out"
              onClick={() => view.current?.zoomBy(1 / 1.6)}
            >
              −
            </Button>
            <Button
              type="button"
              className="h-10"
              onClick={() =>
                view.current?.setMode(view.current.mode() === 'globe' ? 'flat' : 'globe')
              }
            >
              Globe / flat
            </Button>
          </div>
          <p className="text-sm" data-testid="found">
            Picking the {target === 'base' ? 'base' : 'founding'} place. Tap shows:{' '}
            {found || 'nothing yet'}
          </p>
          <Globe
            className="h-[60dvh] min-h-80 w-full rounded-xl border-3 border-ink"
            options={options}
            onReady={onReady}
          />
        </div>
      </div>
    </>
  )
}
