// Picking a round's five entries (PRD §3.4).
import { daysBetween } from './dates.ts'

export const MIX = [1, 1, 2, 2, 3] as const
export const MAX_ATHLETES = 2
export const NO_REPEAT_DAYS = 180

export type PickEntry = { id: number; tier: 1 | 2 | 3; kind: 'brand' | 'athlete' }
export type UsedRound = { date: string; entryIds: number[] }

/**
 * Picks the round for `date`. `pool` holds the entries that may be picked,
 * `rounds` the other rounds, before or after it. The tier mix and the athlete
 * cap always hold. `flagged` means an entry repeats within 180 days.
 *
 * `slots` re-picks part of a round: an entry in it stays in its place, and each
 * gap takes a tier the mix still lacks.
 */
export function pickRound(
  date: string,
  pool: PickEntry[],
  rounds: UsedRound[],
  random: () => number,
  slots: (PickEntry | undefined)[] = Array.from(MIX, () => undefined),
) {
  // days between `date` and the nearest round that holds the entry
  const gaps = new Map<number, number>()
  for (const round of rounds) {
    const gap = Math.abs(daysBetween(round.date, date))
    for (const id of round.entryIds) gaps.set(id, Math.min(gap, gaps.get(id) ?? gap))
  }
  const gapOf = (e: PickEntry) => gaps.get(e.id) ?? Infinity

  const picked = slots.filter((e) => e !== undefined)
  const missing: number[] = [...MIX]
  for (const e of picked) {
    const at = missing.indexOf(e.tier)
    if (at >= 0) missing.splice(at, 1)
  }

  const added: PickEntry[] = []
  let flagged = picked.some((e) => gapOf(e) < NO_REPEAT_DAYS)
  for (const tier of missing.slice(0, MIX.length - picked.length)) {
    const full = picked.filter((e) => e.kind === 'athlete').length >= MAX_ATHLETES
    const allowed = pool.filter(
      (e) =>
        e.tier === tier && !picked.some((p) => p.id === e.id) && !(full && e.kind === 'athlete'),
    )
    if (allowed.length === 0) throw new Error(`no entry of tier ${tier} can keep the round's mix`)

    let choices = allowed.filter((e) => gapOf(e) >= NO_REPEAT_DAYS)
    if (choices.length === 0) {
      const longest = Math.max(...allowed.map(gapOf))
      choices = allowed.filter((e) => gapOf(e) === longest)
      flagged = true
    }
    const choice = choices[Math.floor(random() * choices.length)]!
    picked.push(choice)
    added.push(choice)
  }

  let next = 0
  return { entryIds: slots.map((e) => (e ?? added[next++]!).id), flagged }
}
