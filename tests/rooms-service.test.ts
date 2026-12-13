// The rooms service (PRD §3.8): lobby over a real WebSocket against a fake app, and the image's
// layout: the bundle run from a folder holding only what the Dockerfile copies in.
import { execSync, spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'

import { signCall, signToken } from '../src/core/rooms-signing.ts'
import type { ServerMessage, StandingRow } from '../src/core/rooms-wire.ts'
import type { Place } from '../src/core/places.ts'
import type { App, RoomInfo, RoundEntry } from '../rooms/app.ts'
import { createService } from '../rooms/service.ts'

const secret = 'test-secret'
const room: RoomInfo = { id: 5, code: 'LIME-42', mode: 'brands', size: 4, timerSeconds: 30 }

const opened: { close(): void }[] = []
afterEach(() => {
  for (const thing of opened.splice(0)) thing.close()
})

/** Five entries with answers: London, then four more; a pin on the answer scores 1000. */
const round: RoundEntry[] = [0, 1, 2, 3, 4].map((n) => ({
  id: 100 + n,
  name: `Brand ${n}`,
  initials: `B${n}`,
  kind: 'brand',
  label: 'Test',
  year: 1990,
  tier: 1,
  logo: null,
  city: 'London',
  lat: 51.5,
  lon: -0.12,
  country: 'United Kingdom',
  region: 'England',
  originCity: null,
  originLat: null,
  originLon: null,
  originCountry: null,
  originRegion: null,
}))

function start(
  app: Partial<App> = {},
  options: { now?: () => number; size?: number; emptyMs?: number; awayMs?: number } = {},
) {
  const left: string[] = []
  const results: { id: number; standings: StandingRow[] }[] = []
  const fetched: number[] = []
  const closed: number[] = []
  const service = createService({
    secret,
    revealMs: 50,
    now: options.now,
    emptyMs: options.emptyMs,
    awayMs: options.awayMs,
    app: {
      fetchRoom: async (id) =>
        id === room.id ? { ...room, size: options.size ?? room.size } : null,
      fetchRound: async (id) => {
        fetched.push(id)
        return round
      },
      postLeave: async (_id, user) => void left.push(user),
      postClosed: async (id) => void closed.push(id),
      postResult: async (id, standings) => void results.push({ id, standings }),
      ...app,
    },
  })
  opened.push(service)
  return new Promise<{
    url: string
    left: string[]
    results: typeof results
    fetched: number[]
    closed: number[]
  }>((resolve) =>
    service.listen(0, () =>
      resolve({
        url: `ws://127.0.0.1:${(service.address() as AddressInfo).port}`,
        left,
        results,
        fetched,
        closed,
      }),
    ),
  )
}

const token = (user: string, nickname: string, role: 'host' | 'player', roomId = room.id) =>
  signToken({ room: roomId, user, nickname, role }, secret)

type Names = { nickname: string; connected: boolean }[]

/** A client that keeps what the service last said and the code it was closed with. */
function connect(url: string, token: string) {
  const ws = new WebSocket(`${url}?token=${encodeURIComponent(token)}`)
  ws.setMaxListeners(50)
  opened.push({ close: () => ws.terminate() })
  const client = {
    ws,
    players: [] as Names,
    messages: [] as ServerMessage[],
    you: '',
    code: 0,
    lobby: new Promise<void>(() => {}),
    closed: new Promise<number>((resolve) =>
      ws.on('close', (code) => resolve((client.code = code))),
    ),
    until: (check: (players: Names) => boolean) =>
      new Promise<Names>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`never saw it; last saw ${JSON.stringify(client.players)}`)),
          3000,
        )
        const look = () => {
          if (!check(client.players)) return false
          clearTimeout(timer)
          resolve(client.players)
          return true
        }
        if (!look()) ws.on('message', () => look())
      }),
  }
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString())
    client.messages.push(message)
    if (message.type !== 'lobby') return
    client.players = message.players
    client.you = message.you
  })
  return client
}

describe('the lobby', () => {
  it('shows two browsers the same players, the host marked', async () => {
    const { url } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    await host.until((players) => players.length === 1)
    const friend = connect(url, token('u2', 'Bea', 'player'))
    const seen = await friend.until((players) => players.length === 2)
    expect(seen).toMatchObject([
      { nickname: 'Ann', host: true },
      { nickname: 'Bea', host: false },
    ])
    expect(await host.until((players) => players.length === 2)).toEqual(seen)
  })

  it('tells each browser which seat is its own', async () => {
    const { url } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    await host.until((players) => players.length === 2)
    expect([host.you, friend.you]).toEqual(['u1', 'u2'])
  })

  it('keeps the seat of a dropped connection, and gives it back to the same player', async () => {
    const { url } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    friend.ws.close()
    expect(await host.until((players) => players.some((p) => !p.connected))).toMatchObject([
      { connected: true },
      { nickname: 'Bea', connected: false },
    ])
    const back = connect(url, token('u2', 'Bea', 'player'))
    expect(
      await back.until((players) => players.length === 2 && players.every((p) => p.connected)),
    ).toHaveLength(2)
  })

  it('frees the seat of a player who leaves, through the app', async () => {
    const { url, left } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    friend.ws.send(JSON.stringify({ type: 'leave' }))
    expect(await host.until((players) => players.length === 1)).toMatchObject([{ nickname: 'Ann' }])
    expect(left).toEqual(['u2'])
  })

  it('refuses a token it did not sign, and a room the app does not have', async () => {
    const { url } = await start()
    const forged = signToken({ room: 5, user: 'u9', nickname: 'Eve', role: 'host' }, 'other')
    expect(await connect(url, forged).closed).toBe(4001)
    expect(await connect(url, token('u1', 'Ann', 'host', 99)).closed).toBe(4004)
  })

  it('lets a second connection take over a seat', async () => {
    const { url } = await start()
    const first = connect(url, token('u1', 'Ann', 'host'))
    await first.until((players) => players.length === 1)
    const second = connect(url, token('u1', 'Ann', 'host'))
    expect(await first.closed).toBe(4009)
    expect(
      await second.until((players) => players.length === 1 && players[0]?.connected === true),
    ).toHaveLength(1)
  })
})

/** Waits for a message of this type that passes the check. */
type Client = ReturnType<typeof connect>
const hears = <T extends ServerMessage['type']>(
  client: Client,
  type: T,
  check: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true,
) =>
  new Promise<Extract<ServerMessage, { type: T }>>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`never heard ${type}; heard ${JSON.stringify(client.messages)}`)),
      3000,
    )
    const look = () => {
      const found = client.messages.find(
        (m): m is Extract<ServerMessage, { type: T }> => m.type === type && check(m as never),
      )
      if (!found) return false
      clearTimeout(timer)
      resolve(found)
      return true
    }
    if (!look()) client.ws.on('message', () => look())
  })

const lockAt = (client: Client, idx: number, lat?: number, lon?: number) =>
  client.ws.send(JSON.stringify({ type: 'lock', idx, lat, lon }))
const start_ = (client: Client) => client.ws.send(JSON.stringify({ type: 'start' }))

async function twoInARoom(options: Parameters<typeof start>[1] = {}, app: Partial<App> = {}) {
  const { url, results, fetched } = await start(app, options)
  const host = connect(url, token('u1', 'Ann', 'host'))
  const friend = connect(url, token('u2', 'Bea', 'player'))
  await friend.until((players) => players.length === 2)
  await host.until((players) => players.length === 2)
  return { url, host, friend, results, fetched }
}

describe('a game', () => {
  it('shows both players the same entries, with no answer, and scores a pin on the answer', async () => {
    const { host, friend } = await twoInARoom()
    start_(host)
    const first = await hears(host, 'entry')
    const same = await hears(friend, 'entry')
    expect(same).toEqual({ ...first, msLeft: same.msLeft })
    expect(first).toMatchObject({ idx: 0, entryId: 100, name: 'Brand 0', msTotal: 30000 })
    expect(Object.keys(first)).not.toContain('lat')
    lockAt(host, 0, 51.5, -0.12)
    lockAt(friend, 0, 48.85, 2.35)
    const reveal = await hears(friend, 'reveal')
    expect(reveal.board.map((r) => [r.nickname, r.points, r.total])).toEqual([
      ['Ann', 1000, 1000],
      ['Bea', 0, 0],
    ])
    expect(reveal.board[0]?.pin).toEqual({ lat: 51.5, lon: -0.12 })
    // after the reveal the next entry comes by itself
    expect((await hears(host, 'entry', (m) => m.idx === 1)).name).toBe('Brand 1')
  })

  it('plays a places round: the item has a place kind and no answer, and a pin on the city scores', async () => {
    const places: Place[] = [0, 1].map((n) => ({
      kind: 'city',
      name: `Town ${n}`,
      initials: `T${n}`,
      answers: [{ lat: 51.5, lon: -0.12, c: 'United Kingdom', r: 'England', city: 'London' }],
    }))
    const { host, friend } = await twoInARoom({}, { fetchRound: async () => places })
    start_(host)
    const first = await hears(host, 'entry')
    expect(first).toMatchObject({
      idx: 0,
      name: 'Town 0',
      kind: 'city',
      tier: null,
      msTotal: 30000,
    })
    expect(Object.keys(first)).not.toContain('answers')
    lockAt(host, 0, 51.5, -0.12)
    lockAt(friend, 0, 48.85, 2.35)
    const reveal = await hears(friend, 'reveal')
    expect(reveal.answers).toMatchObject([{ c: 'United Kingdom', city: 'London' }])
    expect(reveal.board.map((r) => [r.nickname, r.points])).toEqual([
      ['Ann', 1000],
      ['Bea', 0],
    ])
  })

  it('plays five entries and ends with the lobby open again', async () => {
    const { host, friend } = await twoInARoom()
    start_(host)
    for (let idx = 0; idx < 5; idx++) {
      await hears(host, 'entry', (m) => m.idx === idx)
      lockAt(host, idx, 51.5, -0.12)
      lockAt(friend, idx, 51.5, -0.12)
      await hears(host, 'reveal', (m) => m.idx === idx)
    }
    const last = await hears(friend, 'reveal', (m) => m.last)
    expect(last.board.map((r) => r.total)).toEqual([5000, 5000])
    await hears(
      host,
      'lobby',
      (m) => m.playing === false && host.messages.some((x) => x.type === 'reveal' && x.last),
    )
  })

  it('ends with the standings, sent to the app once, and plays again from nothing', async () => {
    const { host, friend, results, fetched } = await twoInARoom()
    start_(host)
    for (let idx = 0; idx < 5; idx++) {
      await hears(host, 'entry', (m) => m.idx === idx)
      lockAt(host, idx, 51.5, -0.12)
      // Bea pins France on the last two: no points
      if (idx < 3) lockAt(friend, idx, 51.5, -0.12)
      else lockAt(friend, idx, 48.85, 2.35)
      await hears(host, 'reveal', (m) => m.idx === idx)
    }
    const standings = await hears(friend, 'standings')
    expect(standings.rows).toEqual([
      { id: 'u1', nickname: 'Ann', total: 5000, place: 1 },
      { id: 'u2', nickname: 'Bea', total: 3000, place: 2 },
    ])
    await hears(
      host,
      'lobby',
      (m) => m.playing === false && host.messages.some((x) => x.type === 'standings'),
    )
    await vi.waitFor(() => expect(results).toEqual([{ id: room.id, standings: standings.rows }]))
    // Play again: a fresh game, everyone on entry 0 and a total of 0
    host.messages.length = 0
    friend.messages.length = 0
    start_(host)
    expect((await hears(friend, 'entry')).idx).toBe(0)
    // each start asked the app for a round: Play again fetches a new one
    expect(fetched).toEqual([room.id, room.id])
    lockAt(host, 0, 48.85, 2.35)
    lockAt(friend, 0, 51.5, -0.12)
    const again = await hears(host, 'reveal')
    expect(again.board.map((r) => [r.nickname, r.total])).toEqual([
      ['Bea', 1000],
      ['Ann', 0],
    ])
  })

  it('gives players level on points the same place', async () => {
    const { host, friend } = await twoInARoom()
    start_(host)
    for (let idx = 0; idx < 5; idx++) {
      await hears(host, 'entry', (m) => m.idx === idx)
      lockAt(host, idx, 51.5, -0.12)
      lockAt(friend, idx, 51.5, -0.12)
      await hears(host, 'reveal', (m) => m.idx === idx)
    }
    expect((await hears(host, 'standings')).rows.map((r) => r.place)).toEqual([1, 1])
  })

  it('scores a pin that lands after the time and the grace as 0', async () => {
    let clock = 1_000_000
    const { host, friend } = await twoInARoom({ now: () => clock })
    start_(host)
    await hears(friend, 'entry')
    lockAt(host, 0, 51.5, -0.12)
    // the service has Ann's pin by now; then the clock runs 30 s and 3 s grace, and a second more
    await new Promise((resolve) => setTimeout(resolve, 100))
    clock += 34_000
    lockAt(friend, 0, 51.5, -0.12)
    const reveal = await hears(host, 'reveal')
    expect(reveal.board.map((r) => [r.nickname, r.points, r.timedOut])).toEqual([
      ['Ann', 1000, false],
      ['Bea', 0, true],
    ])
  })

  it('gives a dropped player the same seat and the open entry back', async () => {
    const { url, host, friend } = await twoInARoom()
    start_(host)
    await hears(friend, 'entry')
    friend.ws.close()
    await host.until((players) => players.some((p) => !p.connected))
    const back = connect(url, token('u2', 'Bea', 'player'))
    const entry = await hears(back, 'entry')
    expect(entry).toMatchObject({ idx: 0, name: 'Brand 0' })
    expect(
      await back.until((players) => players.length === 2 && players.every((p) => p.connected)),
    ).toHaveLength(2)
  })

  it('makes someone who joins mid-game wait in the lobby for the next one', async () => {
    const { url, host, friend } = await twoInARoom()
    start_(host)
    await hears(host, 'entry')
    const late = connect(url, token('u3', 'Cy', 'player'))
    const lobby = await hears(late, 'lobby', (m) => m.playing === true && m.players.length === 3)
    expect(lobby.playing).toBe(true)
    // the late player is not sent the entry, and their lock counts for nothing
    lockAt(late, 0, 51.5, -0.12)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(late.messages.map((m) => m.type)).not.toContain('entry')
    // the first game's boards have two rows; the next game has three, Cy on entry 0
    for (let idx = 0; idx < 5; idx++) {
      await hears(host, 'entry', (m) => m.idx === idx)
      lockAt(host, idx, 51.5, -0.12)
      lockAt(friend, idx, 51.5, -0.12)
      const reveal = await hears(host, 'reveal', (m) => m.idx === idx)
      expect(reveal.board.map((r) => r.nickname)).toEqual(['Ann', 'Bea'])
    }
    await hears(
      host,
      'lobby',
      (m) => m.playing === false && host.messages.some((x) => x.type === 'reveal' && x.last),
    )
    host.messages.length = 0
    start_(host)
    expect((await hears(late, 'entry')).idx).toBe(0)
    lockAt(late, 0, 51.5, -0.12)
    lockAt(host, 0, 51.5, -0.12)
    lockAt(friend, 0, 51.5, -0.12)
    const next = await hears(host, 'reveal')
    expect(next.board.map((r) => r.nickname).sort()).toEqual(['Ann', 'Bea', 'Cy'])
  })

  it('does not start with one player, nor for a player who is not the host', async () => {
    const { url } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    await host.until((players) => players.length === 1)
    start_(host)
    expect((await hears(host, 'notice')).text).toMatch(/at least 2/)
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    start_(friend)
    expect((await hears(friend, 'notice')).text).toMatch(/host/)
    expect(host.messages.map((m) => m.type)).not.toContain('entry')
  })

  it('does not seat a player a full room has no seat for, whatever the token says', async () => {
    const { url } = await start({}, { size: 2 })
    const host = connect(url, token('u1', 'Ann', 'host'))
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    expect(await connect(url, token('u3', 'Cy', 'player')).closed).toBe(4005)
    expect(host.players).toHaveLength(2)
  })
})

describe('the image', () => {
  it('holds the map: the bundle run beside only the files the Dockerfile copies in loads it', async () => {
    const dockerfile = readFileSync('rooms/Dockerfile', 'utf8')
    expect(dockerfile).toContain('ENV MAP_DIR=public/map')
    expect(dockerfile).toContain('COPY --from=build /app/public/map ./public/map')
    expect(dockerfile).toContain('COPY --from=build /app/rooms/dist/rooms.mjs ./rooms.mjs')

    const dir = mkdtempSync(join(tmpdir(), 'rooms-image-'))
    let child: ChildProcess | undefined
    try {
      execSync('pnpm rooms:build', { stdio: 'pipe' })
      cpSync('rooms/dist/rooms.mjs', join(dir, 'rooms.mjs'))
      cpSync('public/map', join(dir, 'public/map'), { recursive: true })
      child = spawn(process.execPath, ['rooms.mjs'], {
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          ROOMS_SECRET: secret,
          APP_URL: 'http://127.0.0.1:1',
          PORT: '3290',
          MAP_DIR: 'public/map',
        },
      })
      let health: { ok: boolean; map: string | null } | null = null
      for (let attempt = 0; attempt < 50 && !health; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        health = await fetch('http://127.0.0.1:3290/health')
          .then((response) => response.json() as Promise<{ ok: boolean; map: string | null }>)
          .catch(() => null)
      }
      expect(health).toMatchObject({ ok: true, map: expect.any(String) })
    } finally {
      if (child && child.exitCode === null) {
        const exited = new Promise((resolve) => child!.on('exit', resolve))
        child.kill()
        await exited
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('room rules', () => {
  const hosts = (client: { players: { nickname: string }[] }) =>
    (client.players as { nickname: string; host: boolean }[])
      .filter((p) => p.host)
      .map((p) => p.nickname)

  it('hands the host role to the next player when the host leaves', async () => {
    const { url } = await start()
    const ann = connect(url, token('u1', 'Ann', 'host'))
    await ann.until((p) => p.length === 1)
    const bea = connect(url, token('u2', 'Bea', 'player'))
    const cal = connect(url, token('u3', 'Cal', 'player'))
    await cal.until((p) => p.length === 3)
    expect(hosts(cal)).toEqual(['Ann'])

    ann.ws.send(JSON.stringify({ type: 'leave' }))
    await cal.until((p) => p.length === 2)
    expect(hosts(cal)).toEqual(['Bea'])
    expect(hosts(bea)).toEqual(['Bea'])
  })

  it('hands the host role on when the host is away for good, and not for a short drop', async () => {
    const { url } = await start({}, { awayMs: 300 })
    const ann = connect(url, token('u1', 'Ann', 'host'))
    await ann.until((p) => p.length === 1)
    const bea = connect(url, token('u2', 'Bea', 'player'))
    await bea.until((p) => p.length === 2)

    // a short drop: back before the time, still the host
    ann.ws.close()
    await bea.until((p) => p.some((x) => !x.connected))
    const back = connect(url, token('u1', 'Ann', 'host'))
    await back.until((p) => p.length === 2 && p.every((x) => x.connected))
    await new Promise((r) => setTimeout(r, 450))
    expect(hosts(bea)).toEqual(['Ann'])

    // closed for good: Bea becomes the host and can start; Ann coming back is not host again
    back.ws.close()
    await bea.until(() => hosts(bea).includes('Bea'))
    expect(hosts(bea)).toEqual(['Bea'])
    const again = connect(url, token('u1', 'Ann', 'host'))
    await again.until((p) => p.length === 2 && p.every((x) => x.connected))
    expect(hosts(again)).toEqual(['Bea'])
    bea.ws.send(JSON.stringify({ type: 'start' }))
    await vi.waitFor(() => expect(bea.messages.some((m) => m.type === 'entry')).toBe(true), {
      timeout: 2000,
    })
  })

  describe('who hosts next', () => {
    // The service reads the time through `now`, so a test moves the clock and waits for the real
    // timer (awayMs is 150 ms) rather than waiting out the away time.
    const clock = { t: 1_000_000 }
    const begin = () => start({}, { awayMs: 150, now: () => clock.t, size: 5 })
    const seat = (url: string, n: number) => {
      const names = ['Ann', 'Bea', 'Cy', 'Dee']
      return connect(url, token(`u${n}`, names[n - 1]!, n === 1 ? 'host' : 'player'))
    }
    const seated = async (url: string, count: number) => {
      const clients = []
      // one at a time, so the seats are in the order of the names
      for (let n = 1; n <= count; n++) {
        const client = seat(url, n)
        await client.until((p) => p.length === n)
        clients.push(client)
      }
      await Promise.all(clients.map((c) => c.until((p) => p.length === count)))
      return clients
    }
    /** Drops a seat's connection and waits until another client sees it away. */
    const dropSeat = async (from: Client, watcher: Client, nickname: string) => {
      from.ws.close()
      await watcher.until((p) => p.some((x) => x.nickname === nickname && !x.connected))
    }
    const awayLong = async () => {
      clock.t += 1000
      await new Promise((r) => setTimeout(r, 350))
    }
    const startsAnEntry = async (client: Client) => {
      start_(client)
      await vi.waitFor(() => expect(client.messages.some((m) => m.type === 'entry')).toBe(true), {
        timeout: 2000,
      })
    }

    it('(1) the host leaves while the next seat is away: the first connected seat hosts', async () => {
      const { url } = await begin()
      const [ann, bea, cy, dee] = await seated(url, 4)
      await dropSeat(bea!, ann!, 'Bea')
      ann!.ws.send(JSON.stringify({ type: 'leave' }))
      await cy!.until((p) => p.length === 3)
      expect(hosts(cy!)).toEqual(['Cy'])
      await startsAnEntry(cy!)
      expect(dee!.messages.some((m) => m.type === 'entry')).toBe(true)
    })

    it('(2) the host is away past the time, the role passes, the new host leaves: the connected player hosts', async () => {
      const { url } = await begin()
      const [ann, bea, cy, dee] = await seated(url, 4)
      await dropSeat(ann!, bea!, 'Ann')
      await awayLong()
      expect(hosts(bea!)).toEqual(['Bea'])
      bea!.ws.send(JSON.stringify({ type: 'leave' }))
      await cy!.until((p) => p.length === 3)
      expect(hosts(cy!)).toEqual(['Cy'])
      await startsAnEntry(cy!)
      expect(dee!.messages.some((m) => m.type === 'entry')).toBe(true)
    })

    it('(3) the host drops for a short time and another seat reconnects: the host keeps the role', async () => {
      const { url } = await begin()
      const [ann, bea, cy] = await seated(url, 3)
      await dropSeat(ann!, cy!, 'Ann')
      await dropSeat(bea!, cy!, 'Bea')
      const beaBack = seat(url, 2)
      await beaBack.until((p) => p.length === 3 && p.find((x) => x.nickname === 'Bea')!.connected)
      await new Promise((r) => setTimeout(r, 350))
      expect(hosts(cy!)).toEqual(['Ann'])
      const annBack = seat(url, 1)
      await annBack.until((p) => p.length === 3 && p.every((x) => x.connected))
      await startsAnEntry(annBack)
    })

    it('(4) a host whose role was passed on comes back and is not host again', async () => {
      const { url } = await begin()
      const [ann, bea, cy] = await seated(url, 3)
      await dropSeat(ann!, bea!, 'Ann')
      await awayLong()
      expect(hosts(bea!)).toEqual(['Bea'])
      const annBack = seat(url, 1)
      await annBack.until((p) => p.length === 3 && p.every((x) => x.connected))
      expect(hosts(annBack)).toEqual(['Bea'])
      start_(annBack)
      await hears(annBack, 'notice', (m) => m.text === 'Only the host can start the game')
      await startsAnEntry(bea!)
      expect(cy!.messages.some((m) => m.type === 'entry')).toBe(true)
    })

    it('(5) the host leaves with nobody else connected: the first seat hosts, and a new player can start once the away time has passed', async () => {
      const { url } = await begin()
      const [ann, bea, cy] = await seated(url, 3)
      await dropSeat(bea!, ann!, 'Bea')
      await dropSeat(cy!, ann!, 'Cy')
      ann!.ws.send(JSON.stringify({ type: 'leave' }))
      await ann!.closed
      // Bea, the first seat, holds the role while away, before the away time has passed
      const dee = seat(url, 4)
      await dee.until((p) => p.length === 3 && p.some((x) => x.nickname === 'Dee'))
      expect(hosts(dee)).toEqual(['Bea'])
      await awayLong()
      await vi.waitFor(() => expect(hosts(dee)).toEqual(['Dee']), { timeout: 2000 })
      const cyBack = seat(url, 3)
      await cyBack.until((p) => p.filter((x) => x.connected).length === 2)
      await startsAnEntry(dee)
      expect(cyBack.messages.some((m) => m.type === 'entry')).toBe(true)
    })

    it('(6) everyone has left: the next player to join hosts and can start', async () => {
      const { url } = await begin()
      const [ann, bea] = await seated(url, 2)
      ann!.ws.send(JSON.stringify({ type: 'leave' }))
      await bea!.until((p) => p.length === 1)
      bea!.ws.send(JSON.stringify({ type: 'leave' }))
      await bea!.closed
      const cy = seat(url, 3)
      await cy.until((p) => p.length === 1)
      expect(hosts(cy)).toEqual(['Cy'])
      const dee = seat(url, 4)
      await dee.until((p) => p.length === 2)
      expect(hosts(dee)).toEqual(['Cy'])
      await startsAnEntry(cy)
      expect(dee.messages.some((m) => m.type === 'entry')).toBe(true)
    })

    it('(7) a fresh room where a guest connects before the creator: the creator, with the host token, hosts and can start', async () => {
      const { url } = await begin()
      const bea = seat(url, 2)
      await bea.until((p) => p.length === 1)
      expect(hosts(bea)).toEqual(['Bea'])
      const ann = seat(url, 1)
      await Promise.all([bea, ann].map((c) => c.until((p) => p.length === 2)))
      expect(hosts(bea)).toEqual(['Ann'])
      await startsAnEntry(ann)
      expect(bea.messages.some((m) => m.type === 'entry')).toBe(true)
    })
  })

  it('closes a room that has been empty, through the app, and not one someone came back to', async () => {
    const { url, closed } = await start({}, { emptyMs: 150 })
    const ann = connect(url, token('u1', 'Ann', 'host'))
    await ann.until((p) => p.length === 1)
    ann.ws.close()
    await ann.closed
    // back before the time is up: the clock stops
    await new Promise((r) => setTimeout(r, 80))
    const again = connect(url, token('u1', 'Ann', 'host'))
    await again.until((p) => p.length === 1)
    await new Promise((r) => setTimeout(r, 250))
    expect(closed).toEqual([])

    again.ws.close()
    await again.closed
    await vi.waitFor(() => expect(closed).toEqual([room.id]), { timeout: 2000 })
  })

  describe('the admin calls', () => {
    type ListBody = { rooms: { host: string | null }[] }
    const signed = (url: string, method: 'GET' | 'POST', address: string, good = true) => {
      const time = Math.floor(Date.now() / 1000)
      return fetch(new URL(address, url.replace('ws:', 'http:')), {
        method,
        headers: {
          'x-rooms-time': String(time),
          'x-rooms-signature': signCall(good ? secret : 'wrong', time, method, address),
        },
      })
    }

    it('lists the live rooms, and refuses an unsigned or wrongly signed call', async () => {
      const { url } = await start()
      const ann = connect(url, token('u1', 'Ann', 'host'))
      await ann.until((p) => p.length === 1)
      const listed = await signed(url, 'GET', '/admin/rooms')
      expect(await listed.json()).toEqual({
        rooms: [
          {
            id: room.id,
            code: room.code,
            host: 'Ann',
            players: [{ nickname: 'Ann', connected: true }],
            playing: false,
          },
        ],
      })
      expect((await signed(url, 'GET', '/admin/rooms', false)).status).toBe(401)
      expect((await fetch(new URL('/admin/rooms', url.replace('ws:', 'http:')))).status).toBe(401)
    })

    it('lists the new host after the host left and the role was handed on', async () => {
      const { url } = await start()
      const ann = connect(url, token('u1', 'Ann', 'host'))
      await ann.until((p) => p.length === 1)
      const bea = connect(url, token('u2', 'Bea', 'player'))
      const cal = connect(url, token('u3', 'Cal', 'player'))
      await cal.until((p) => p.length === 3)
      expect(
        ((await (await signed(url, 'GET', '/admin/rooms')).json()) as ListBody).rooms[0]!.host,
      ).toBe('Ann')

      ann.ws.send(JSON.stringify({ type: 'leave' }))
      await cal.until((p) => p.length === 2)
      const listed = (await (await signed(url, 'GET', '/admin/rooms')).json()) as ListBody
      expect(listed.rooms[0]!.host).toBe('Bea')
      expect(bea.players.length).toBe(2)
    })

    it('closes a room: its players are disconnected and the room is gone', async () => {
      const { url, closed } = await start({}, { emptyMs: 100 })
      const ann = connect(url, token('u1', 'Ann', 'host'))
      const bea = connect(url, token('u2', 'Bea', 'player'))
      await bea.until((p) => p.length === 2)
      expect((await signed(url, 'POST', '/admin/close?id=' + room.id, false)).status).toBe(401)
      expect(ann.ws.readyState).toBe(WebSocket.OPEN)

      expect((await signed(url, 'POST', '/admin/close?id=' + room.id)).status).toBe(204)
      await Promise.all([ann.closed, bea.closed])
      expect([ann.code, bea.code]).toEqual([4010, 4010])
      expect(await (await signed(url, 'GET', '/admin/rooms')).json()).toEqual({ rooms: [] })
      // the empty clock did not start on a room that is gone
      await new Promise((r) => setTimeout(r, 250))
      expect(closed).toEqual([])
      expect((await signed(url, 'POST', '/admin/close?id=' + room.id)).status).toBe(404)
    })
  })
})
