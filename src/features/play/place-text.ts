// What a places card and its reveal say (PRD §3.12), for places practice and for places rooms.
import type { PlaceKind } from '~/core/places'
import type { Answer } from '~/core/scoring'

export const CARD_TAG: Record<PlaceKind, string> = {
  country: 'Country',
  region: 'Region',
  city: 'City',
}
export const CARD_LINE: Record<PlaceKind, string> = {
  country: 'Pin this country',
  region: 'Pin this region',
  city: 'Pin this city',
}

/** The countries of a place's answers, once each. */
export const distinctCountries = (answers: Answer[]) =>
  answers.map((a) => a.c).filter((c, i, all) => all.indexOf(c) === i)

type PlaceResult = {
  kind: PlaceKind
  name: string
  answers: Answer[]
  /** which answer the score is against */
  ai: number
  /** the pin's right country and right region */
  country: boolean
  region: boolean
  km: number | null
}

/** What the reveal says of one place; `km` is null when there was no pin. */
export function placeRevealText({ kind, name, answers, ai, country, region, km }: PlaceResult) {
  const answer = answers[ai]!
  const whole = kind !== 'city'
  const status =
    km === null
      ? 'Out of time'
      : region
        ? whole
          ? 'Got it!'
          : km <= 25
            ? 'Spot on!'
            : 'Right region!'
        : country
          ? 'Right country'
          : 'Wrong country'
  const from = { country: 'The country shaded', region: 'A region of', city: 'A city in' }[kind]
  const where = answer.r && answer.r !== answer.city ? `${answer.r}, ${answer.c}` : answer.c
  const place =
    kind === 'country' ? name : kind === 'region' ? distinctCountries(answers).join(' or ') : where
  const away =
    km === null
      ? 'No pin'
      : whole && region
        ? 'Inside'
        : km < 1
          ? 'Under 1 km away'
          : `${Math.round(km).toLocaleString('en-US')} km away`
  return { status, from, place, region: '', away }
}
