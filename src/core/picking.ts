// Picking a round's five entries (PRD §3.4).
import { daysBetween } from './dates.ts'
import { RULES } from './scoring.ts'

const MIX = [1, 1, 2, 2, 3] as const
const NO_REPEAT_DAYS = 180

export type PickEntry = { id: number; tier: 1 | 2 | 3; kind: 'brand' | 'athlete' }
export type UsedRound = { date: string; entryIds: number[] }

/**
 * Picks the round for `date`. `pool` holds the entries that may be picked,
 * `rounds` the other rounds, before or after it. The tier mix and the athlete
 * cap always hold. `flagged` means an entry repeats within 180 days.
 */
export function pickRound(
  date: string,
  pool: PickEntry[],
  rounds: UsedRound[],
  random: () => number,
) {
  // days between `date` and the nearest round that holds the entry
  const gaps = new Map<number, number>()
  for (const round of rounds) {
    const gap = Math.abs(daysBetween(round.date, date))
    for (const id of round.entryIds) gaps.set(id, Math.min(gap, gaps.get(id) ?? gap))
  }
  const gapOf = (e: PickEntry) => gaps.get(e.id) ?? Infinity

  const picked: PickEntry[] = []
  let flagged = false
  for (const tier of MIX) {
    const full = picked.filter((e) => e.kind === 'athlete').length >= RULES.MAX_SPORT
    const allowed = pool.filter(
      (e) => e.tier === tier && !picked.includes(e) && !(full && e.kind === 'athlete'),
    )
    if (allowed.length === 0) throw new Error(`no entry of tier ${tier} can keep the round's mix`)

    let choices = allowed.filter((e) => gapOf(e) >= NO_REPEAT_DAYS)
    if (choices.length === 0) {
      const longest = Math.max(...allowed.map(gapOf))
      choices = allowed.filter((e) => gapOf(e) === longest)
      flagged = true
    }
    picked.push(choices[Math.floor(random() * choices.length)]!)
  }
  return { entryIds: picked.map((e) => e.id), flagged }
}
