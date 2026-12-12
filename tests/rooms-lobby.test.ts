// The rooms lobby (PRD §3.8) driven directly: no sockets, no real time. Many generated sequences
// of join (with and without a host token), drop, leave and handOn, from a fixed seed, and after
// every step the two things the host role must always satisfy.
import { describe, expect, it } from 'vitest'

import { Lobby } from '../rooms/lobby.ts'

/** A small seeded generator (mulberry32), so a failing sequence repeats. */
function random(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('the lobby host role', () => {
  it('keeps one host, and the first host-token seat as host until it leaves or the role is handed on', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    for (let seed = 1; seed <= 300; seed++) {
      const next = random(seed)
      const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]!
      const lobby = new Lobby(1, 'TEST-1', 5)
      const log: string[] = []
      let clock = 0
      // the first seat ever to join with a host token, while it is owed the role
      let owner: string | null = null
      let ownerDone = false

      for (let step = 0; step < 40; step++) {
        const id = pick(ids)
        const op = pick(['host', 'player', 'player', 'drop', 'leave', 'handOn'] as const)
        log.push(`${op} ${id}`)
        if (op === 'host' || op === 'player') {
          if (op === 'host' && !ownerDone && owner === null) owner = id
          lobby.join(id, id, op === 'host')
        } else if (op === 'drop') {
          clock += 10
          lobby.drop(id, clock)
        } else if (op === 'leave') {
          lobby.leave(id)
          if (id === owner) ownerDone = true
        } else {
          clock += 100
          const before = lobby.seated.find((s) => s.host)?.id
          if (lobby.handOn(clock, 50) && before === owner) ownerDone = true
        }

        const where = `seed ${seed}: ${log.join(', ')}`
        const hosts = lobby.seated.filter((s) => s.host)
        if (lobby.seated.length > 0) expect(hosts.length, where).toBe(1)
        else expect(hosts.length, where).toBe(0)
        if (owner !== null && !ownerDone) {
          expect(lobby.seat(owner)?.host, `${where} (owner ${owner})`).toBe(true)
        }
      }
    }
  })
})
