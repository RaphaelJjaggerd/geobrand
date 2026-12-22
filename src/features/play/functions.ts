// The play server functions (PRD §3.5): who is asking, then plays.server.ts.
import { createServerFn, createServerOnlyFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'

import { deviceOf } from '~/core/device'
import { cookieRef } from '~/core/ref'
import { adsRunning } from '~/core/settings'
import { auth, caller } from '~/features/account'
import { db } from '~/shared/db/client'
import { shutByPreview, waitlisted } from '~/shared/db/preview'
import { readSettings } from '~/shared/db/settings'
import type { Geo } from '~/shared/geo/engine/geo'
import { loadGeo } from '~/shared/geo/engine/load-file'
import { now } from '~/shared/platform/clock'
import { ipCountry } from '~/shared/platform/ip-country'

import { dayInput, finishPlacesInput, guessInput, hintInput, playInput, startInput } from './inputs'
import { logoDevToken, logosOn } from './logo.server'
import * as places from './places.server'
import * as plays from './plays.server'
import * as stickers from './stickers.server'
import * as waitlist from './waitlist.server'

let geo: Geo | undefined
const map = createServerOnlyFn(() => (geo ??= loadGeo()))

export const startRound = createServerFn({ method: 'POST' })
  .validator(startInput)
  .handler(async ({ data }) =>
    plays.startRound(
      db(),
      {
        ...(await caller()),
        ipCountry: ipCountry(getRequestHeaders()),
        device: deviceOf(getRequestHeaders().get('user-agent')),
        ref: cookieRef(getRequestHeaders().get('cookie')),
      },
      data,
    ),
  )

export const nextEntry = createServerFn({ method: 'POST' })
  .validator(playInput)
  .handler(async ({ data }) =>
    plays.nextEntry(db(), { ...(await caller()), logoDev: logoDevToken() !== undefined }, data),
  )

/** Whether a logo.dev logo can show, which the credits must then say (PRD §3.5). */
export const logoDevCredit = createServerFn({ method: 'GET' }).handler(
  async () => logoDevToken() !== undefined && (await logosOn(db())),
)

/** The seconds each entry gets, which How to play states. */
export const timerSeconds = createServerFn({ method: 'GET' }).handler(
  async () => (await readSettings(db())).timerSeconds,
)

export const guess = createServerFn({ method: 'POST' })
  .validator(guessInput)
  .handler(async ({ data }) => plays.guess(db(), { ...(await caller()), map: map() }, data))

export const hint = createServerFn({ method: 'POST' })
  .validator(hintInput)
  .handler(async ({ data }) => plays.hint(db(), await caller(), data))

export const playResult = createServerFn({ method: 'POST' })
  .validator(playInput)
  .handler(async ({ data }) => plays.playResult(db(), { ...(await caller()), map: map() }, data))

export const homeStickers = createServerFn({ method: 'GET' }).handler(() =>
  stickers.homeStickers(db(), { now: now() }),
)

export const todayStatus = createServerFn({ method: 'POST' })
  .validator(dayInput)
  .handler(async ({ data }) => plays.todayStatus(db(), await caller(), data))

export const practiceLeft = createServerFn({ method: 'POST' })
  .validator(dayInput)
  .handler(async ({ data }) => plays.practiceLeft(db(), await caller(), data))

export const placesSet = createServerFn({ method: 'GET' }).handler(() =>
  places.placesSet(db(), { map: map() }),
)

export const placesPlus = createServerFn({ method: 'GET' }).handler(async () =>
  places.placesPlus(db(), await caller()),
)

export const finishPlaces = createServerFn({ method: 'POST' })
  .validator(finishPlacesInput)
  .handler(async ({ data }) => places.finishPlaces(db(), await caller(), data))

const visitorId = createServerOnlyFn(
  async () => (await auth().api.getSession({ headers: getRequestHeaders() }))?.user.id ?? null,
)

/** Whether Practice, Archive and Places are locked for this visitor until launch (PRD §3.15). */
export const lockedUntilLaunch = createServerFn({ method: 'GET' }).handler(async () =>
  waitlisted(db(), await visitorId()),
)

/**
 * Whether `/` shows the landing page: the preview is on and the visitor has no account. Then also
 * the go-live instant, if one is set, for the countdown; the sign-up count is never sent (PRD §3.15).
 * An account that is not shut out may still be on the waitlist.
 */
export const landingWanted = createServerFn({ method: 'GET' }).handler(async () => {
  const userId = await visitorId()
  const landing = await shutByPreview(db(), userId)
  const goLiveAt = landing ? ((await readSettings(db())).goLiveAt ?? null) : null
  const waitlist = !landing && (await waitlisted(db(), userId))
  return { landing, goLiveAt, waitlist }
})

export const waitlistStatus = createServerFn({ method: 'GET' }).handler(async () =>
  waitlist.waitlistStatus(db(), await caller()),
)

/** Whether ad hints are running, which decides if the out-of-hints sheet offers an ad (PRD §3.4). */
export const adsOn = createServerFn({ method: 'GET' }).handler(async () =>
  adsRunning(await readSettings(db())),
)
