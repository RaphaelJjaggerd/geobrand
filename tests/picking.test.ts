// The long run over the real entries. It lives here because src/core may not import data/.
import { describe, expect, it } from 'vitest'
import file from '../data/entries.json'
import { addDays, daysBetween } from '../src/core/dates.ts'
import { pickRound, type PickEntry, type UsedRound } from '../src/core/picking.ts'

// mulberry32: the same picks on every run
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('picking from the seed entries', () => {
  it('keeps the mix and the athlete cap, and flags exactly the repeats, over 1,000 days', () => {
    const pool = file.map((e, i): PickEntry => ({
      id: i + 1,
      tier: e.tier as 1 | 2 | 3,
      kind: e.isPerson ? 'athlete' : 'brand',
    }))
    const byId = new Map(pool.map((e) => [e.id, e]))
    const random = seeded(1)
    const rounds: UsedRound[] = []
    const lastDate = new Map<number, string>()
    let flaggedDays = 0

    for (let i = 0; i < 1000; i++) {
      const date = addDays('2026-12-09', i)
      const round = pickRound(date, pool, rounds, random)
      const picked = round.entryIds.map((id) => byId.get(id)!)

      expect(new Set(round.entryIds).size).toBe(5)
      expect(picked.map((e) => e.tier).sort()).toEqual([1, 1, 2, 2, 3])
      expect(picked.filter((e) => e.kind === 'athlete').length).toBeLessThanOrEqual(2)
      const repeat = round.entryIds.some((id) => {
        const last = lastDate.get(id)
        return last !== undefined && daysBetween(last, date) < 180
      })
      expect(round.flagged).toBe(repeat)

      if (round.flagged) flaggedDays++
      for (const id of round.entryIds) lastDate.set(id, date)
      rounds.push({ date, entryIds: round.entryIds })
    }
    console.log(`1,000 days of picks: ${flaggedDays} flagged`)
  })
})
