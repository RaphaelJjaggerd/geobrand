import { describe, expect, it } from 'vitest'
import { addDays } from './dates.ts'
import { pickRound, type PickEntry, type UsedRound } from './picking.ts'

let nextId = 1
const entry = (tier: 1 | 2 | 3, kind: PickEntry['kind'] = 'brand'): PickEntry => ({
  id: nextId++,
  tier,
  kind,
})
const spares = () => [entry(1), entry(1), entry(2), entry(2), entry(3)]

const DAY = '2026-12-09'
const used = (daysAgo: number, ...entries: PickEntry[]): UsedRound => ({
  date: addDays(DAY, -daysAgo),
  entryIds: entries.map((e) => e.id),
})

describe('picking a round', () => {
  it('does not repeat an entry used 179 days ago, and does at 180', () => {
    const [old, fresh] = [entry(3), entry(3)]
    const pool = [...spares().filter((e) => e.tier !== 3), old, fresh]

    const early = pickRound(DAY, pool, [used(179, old)], () => 0)
    expect(early.entryIds).toContain(fresh.id)
    expect(early.entryIds).not.toContain(old.id)

    const due = pickRound(DAY, pool, [used(180, old), used(1, fresh)], () => 0)
    expect(due.entryIds).toContain(old.id)
    expect(due.flagged).toBe(false)
  })

  it('counts a later round as a use too', () => {
    const [soon, fresh] = [entry(3), entry(3)]
    const pool = [...spares().filter((e) => e.tier !== 3), soon, fresh]
    const round = pickRound(DAY, pool, [used(-10, soon)], () => 0)
    expect(round.entryIds).toContain(fresh.id)

    const farOff = pickRound(DAY, pool, [used(-180, soon), used(1, fresh)], () => 0)
    expect(farOff.entryIds).toContain(soon.id)
    expect(farOff.flagged).toBe(false)
  })

  it('falls back to the longest-unused entry of an empty tier pool, and flags', () => {
    const [recent, oldest] = [entry(3), entry(3)]
    const pool = [...spares().filter((e) => e.tier !== 3), recent, oldest]
    const rounds = [used(100, oldest), used(20, recent), used(150, recent)]

    for (const random of [() => 0, () => 0.999]) {
      const round = pickRound(DAY, pool, rounds, random)
      expect(round.entryIds).toContain(oldest.id)
      expect(round.entryIds).not.toContain(recent.id)
      expect(round.flagged).toBe(true)
    }
  })

  it('takes the longest-unused brand when only athletes are fresh and the round has two', () => {
    const athletes = [entry(1, 'athlete'), entry(1, 'athlete')]
    const freshAthlete = entry(3, 'athlete')
    const [recent, oldest] = [entry(3), entry(3)]
    const pool = [...athletes, entry(2), entry(2), freshAthlete, recent, oldest]

    const round = pickRound(DAY, pool, [used(50, oldest), used(10, recent)], () => 0)

    expect(round.entryIds).toContain(oldest.id)
    expect(round.entryIds).not.toContain(freshAthlete.id)
    expect(round.flagged).toBe(true)
  })

  it('throws when no entry can keep the mix', () => {
    const pool = spares().filter((e) => e.tier !== 3)
    expect(() => pickRound(DAY, pool, [], () => 0)).toThrow(/tier 3/)
  })
})
