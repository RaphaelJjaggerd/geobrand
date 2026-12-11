// What the entry card and the reveal say (PRD §3.12).
import { RULES, type Answer } from '~/core/scoring'

type Kind = 'brand' | 'athlete'

type Result = {
  answers: Answer[]
  grade: 'good' | 'close' | 'bad'
  km: number | null
  matched: 'base' | 'origin' | null
  timedOut: boolean
}

export const entryLine = (kind: Kind, label: string, year: number) =>
  `${label} · ${kind === 'athlete' ? 'born' : 'founded'} ${year}`

/** The answer the score is against: the reveal names it and the line runs to it. */
export const scoredAnswer = ({ answers, matched }: Pick<Result, 'answers' | 'matched'>) =>
  answers[matched === 'origin' ? 1 : 0]!

const regionLine = ({ city, r, c }: Answer) => (r && r !== city ? `${r}, ${c}` : c)

/** How other players did on this entry. */
export const crowdLine = ({ countryPct, regionPct }: { countryPct: number; regionPct: number }) =>
  `${countryPct}% of players found the country, ${regionPct}% the region.`

export function revealText(kind: Kind, result: Result) {
  const { answers, grade, km, matched, timedOut } = result
  const answer = scoredAnswer(result)
  const other = answers[matched === 'origin' ? 0 : 1]
  const from =
    kind === 'athlete'
      ? 'Born in'
      : !other
        ? 'From'
        : matched === 'origin'
          ? `Based in ${other.city}, founded in`
          : `Founded in ${other.city}, based in`

  const status = timedOut
    ? 'Out of time'
    : grade === 'good'
      ? km !== null && km <= RULES.NEAR_KM
        ? 'Spot on!'
        : 'Right region!'
      : grade === 'close'
        ? 'Right country'
        : 'Wrong country'

  const away =
    km === null
      ? 'No pin'
      : km < 1
        ? 'Under 1 km away'
        : `${Math.round(km).toLocaleString('en-US')} km away`

  return { status, from, place: answer.city, region: regionLine(answer), away }
}
