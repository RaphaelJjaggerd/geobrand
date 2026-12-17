// Rules for scoring a pin (PRD §3.4). The app and the rooms service run this same code.
import { roundTag, type RoundNumber } from './preview.ts'
import type { Geo } from '../shared/geo/engine/geo.ts'

export const RULES = {
  GRACE: 3000,
  HINT_CAP: 500,
  FLOOR: 100,
  NEAR_KM: 25,
}
export const TIER = { 1: 'World famous', 2: 'Well known', 3: 'Local hero' } as const

/** The fields of an `entries` row that scoring reads. */
export type ScoredEntry = {
  kind: 'brand' | 'athlete'
  city: string
  lat: number
  lon: number
  country: string
  region: string
  originCity: string | null
  originLat: number | null
  originLon: number | null
  originCountry: string | null
  originRegion: string | null
}
export type Pin = { lat: number; lon: number }
export type ScoringMap = Pick<Geo, 'hit' | 'km'>
export type Answer = { lat: number; lon: number; c: string; r: string; city: string }
export type Score = {
  pts: number
  km: number | null
  country: boolean
  region: boolean
  /** which of `answers(entry)` the score is against */
  ai: number
}

// every right answer: where it is based, and where it was founded if that is somewhere else. A person has one: their birthplace.
export function answers(e: ScoredEntry): Answer[] {
  const a = [{ lat: e.lat, lon: e.lon, c: e.country, r: e.region, city: e.city }]
  if (e.kind !== 'athlete' && e.originCountry)
    a.push({
      lat: e.originLat!,
      lon: e.originLon!,
      c: e.originCountry,
      r: e.originRegion!,
      city: e.originCity!,
    })
  return a
}

/** The distinct countries of every right answer, the first answer's first. */
export const answerCountries = (e: ScoredEntry) =>
  answers(e)
    .map((a) => a.c)
    .filter((x, i, l) => l.indexOf(x) === i)

export const countries = (e: ScoredEntry) => answerCountries(e).join(' or ')

// wrong country scores nothing; right country scores by distance; right region scores it all
function points(country: boolean, region: boolean, d: number, hinted: boolean) {
  const pts = !country
    ? 0
    : region
      ? 1000
      : Math.max(RULES.FLOOR, Math.min(990, Math.round(1000 * Math.exp(-d / 1500))))
  return hinted ? Math.min(pts, RULES.HINT_CAP) : pts
}

/**
 * Score one pin against every right answer and keep the best. No pin when time ran out.
 * `whole` is a places answer: 'country' or 'region' takes a pin anywhere inside it, with no
 * 25 km rule (PRD §3.4).
 */
export function scoreAnswers(
  list: (Answer & { whole?: 'country' | 'region' })[],
  pin: Pin | null,
  hinted: boolean,
  map: ScoringMap,
): Score {
  let best: Score = { pts: 0, km: null, country: false, region: false, ai: 0 }
  if (!pin) return best
  const under = map.hit(pin.lat, pin.lon)
  list.forEach((a, ai) => {
    const d = map.km(pin.lat, pin.lon, a.lat, a.lon),
      near = !a.whole && d <= RULES.NEAR_KM
    const country = near || under?.c === a.c,
      region = near || (country && (a.whole === 'country' || under?.r === a.r))
    const pts = points(country, region, d, hinted)
    if (best.km === null || pts > best.pts || (pts === best.pts && d < best.km))
      best = { pts, km: d, country, region, ai }
  })
  return best
}

export const scoreGuess = (entry: ScoredEntry, pin: Pin | null, hinted: boolean, map: ScoringMap) =>
  scoreAnswers(answers(entry), pin, hinted, map)

/** Whether a stored guess was in the right region of the answer it was scored against. */
export function inRightRegion(
  entry: ScoredEntry,
  guess: {
    matchedAnswer: 'base' | 'origin' | null
    kmOff: number | null
    pinCountry: string | null
    pinRegion: string | null
  },
) {
  if (guess.matchedAnswer === null || guess.kmOff === null) return false
  const answer = answers(entry)[guess.matchedAnswer === 'base' ? 0 : 1]
  return (
    guess.kmOff <= RULES.NEAR_KM ||
    (guess.pinCountry === answer?.c && guess.pinRegion === answer?.r)
  )
}

/** A guess this late after the entry was shown scores 0: score it with no pin. `timerMs` is the timer setting. */
export const isTimedOut = (shownAt: Date, now: Date, timerMs: number) =>
  now.getTime() - shownAt.getTime() > timerMs + RULES.GRACE

export type Grade = 'good' | 'close' | 'bad'

export const grade = (r: Pick<Score, 'country' | 'region'>): Grade =>
  r.region ? 'good' : r.country ? 'close' : 'bad'

export const title = (t: number) =>
  t >= 4500
    ? 'Brand master!'
    : t >= 3200
      ? 'Sharp eye!'
      : t >= 1800
        ? 'Getting there'
        : 'Tough round'

const SQUARE: Record<Grade, string> = { good: '🟩', close: '🟨', bad: '🟥' }

/** The text a player shares: name, round, total, one square per entry. */
// a practice play has no round number
export const shareText = (
  name: string,
  round: RoundNumber | null,
  total: number,
  grades: Grade[],
) =>
  `${name}${roundTag(round)}  ${total.toLocaleString('en-US')}/5,000\n${grades.map((g) => SQUARE[g]).join('')}`
