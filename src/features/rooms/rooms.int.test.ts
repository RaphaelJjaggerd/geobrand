import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { clearSettingsCache } from '~/shared/db/settings'
import {
  categories,
  entitlements,
  entries,
  roomResults,
  rooms,
  rounds,
  settings,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

import {
  NEEDS_ACCOUNT,
  NOT_OVER,
  NO_ROOM,
  ROOMS_OFF,
  ROOM_FULL,
  SIZE_NEEDS_PLUS,
  SPEC_NEEDS_PLUS,
  TOO_FEW,
} from './inputs'
import {
  createRoom,
  joinRoom,
  closedResponse,
  leaveResponse,
  resultResponse,
  roomResponse,
  roundResponse,
} from './rooms.server'
import { readToken, signCall } from '~/core/rooms-signing'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const map = loadGeo()
const SECRET = 'rooms_test_only'
const link = { secret: SECRET, wsUrl: 'ws://rooms.test' }
const now = new Date()
const normal = { mode: 'brands', size: 4, roundSpec: { kind: 'normal' } } as const
const as = (userId: string) => ({ userId, now })

beforeEach(async () => {
  await db.execute(sql`truncate rooms, settings, entitlements restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    { id: 'ann', name: 'Ann', email: 'ann@example.com', nickname: 'Ann' },
    { id: 'plus', name: 'Pat', email: 'pat@example.com' },
    { id: 'guest', name: 'Guest', email: 'guest@guest.invalid', isAnonymous: true },
    ...['b', 'c', 'd', 'e'].map((id) => ({
      id,
      name: id,
      email: `${id}@guest.invalid`,
      isAnonymous: true,
    })),
  ])
  await db.insert(entitlements).values({ userId: 'plus', kind: 'lifetime', provider: 'admin' })
  await db
    .insert(settings)
    .values({ id: 1, json: { round1Date: '2026-03-01', preview: false, flags: { rooms: true } } })
  clearSettingsCache()
})

const joinAs = (userId: string, code: string) =>
  joinRoom(db, as(userId), { code, nickname: userId }, link)

describe('create', () => {
  it('refuses a guest', async () => {
    await expect(createRoom(db, as('guest'), normal, link)).rejects.toThrow(NEEDS_ACCOUNT)
    expect(await db.select().from(rooms)).toHaveLength(0)
  })

  it('makes a WORD-NN code and a host token that carries only room, user, nickname and role', async () => {
    const made = await createRoom(db, as('ann'), normal, link)
    expect(made.code).toMatch(/^[A-Z]+-\d\d$/)
    expect(made.wsUrl).toBe('ws://rooms.test')
    const [room] = await db.select().from(rooms)
    expect(readToken(made.token, SECRET)).toEqual({
      room: room!.id,
      user: 'ann',
      nickname: 'Ann',
      role: 'host',
    })
  })

  it('holds a Free host to the Free size and the normal round, and lets Plus past both', async () => {
    await expect(createRoom(db, as('ann'), { ...normal, size: 5 }, link)).rejects.toThrow(
      SIZE_NEEDS_PLUS,
    )
    await expect(
      createRoom(
        db,
        as('ann'),
        { ...normal, roundSpec: { kind: 'label', label: 'Football' } },
        link,
      ),
    ).rejects.toThrow(SPEC_NEEDS_PLUS)
    // a label round needs five entries to draw from (7.5)
    await db.execute(sql`truncate entries, categories restart identity cascade`)
    await db.insert(categories).values({ name: 'Sport', slug: 'sport', sortOrder: 1 })
    for (let n = 1; n <= 5; n++)
      await db.insert(entries).values({
        name: `Club ${n}`,
        initials: 'CL',
        kind: 'brand',
        label: 'Football',
        category: 'sport',
        tier: 1,
        year: 1900,
        city: 'Leeds',
        lat: 53.8,
        lon: -1.5,
        country: 'United Kingdom',
        region: 'England',
      })
    await expect(
      createRoom(
        db,
        as('plus'),
        { mode: 'brands', size: 12, roundSpec: { kind: 'label', label: 'Football' } },
        link,
      ),
    ).resolves.toMatchObject({ code: expect.any(String) })
  })

  it('is refused while the rooms flag is off', async () => {
    await db.update(settings).set({ json: { round1Date: '2026-03-01', preview: false } })
    clearSettingsCache()
    await expect(createRoom(db, as('ann'), normal, link)).rejects.toThrow(ROOMS_OFF)
  })

  it('retries a code that clashes with an open room', async () => {
    const first = await createRoom(db, as('ann'), normal, link, () => 'LIME-42')
    const draws = ['LIME-42', 'LIME-42', 'PINE-07']
    const second = await createRoom(db, as('plus'), normal, link, () => draws.shift()!)
    expect([first.code, second.code]).toEqual(['LIME-42', 'PINE-07'])
    expect(draws).toEqual([])
  })

  it('lets a closed room’s code be used again', async () => {
    await createRoom(db, as('ann'), normal, link, () => 'LIME-42')
    await db.update(rooms).set({ closedAt: now })
    const again = await createRoom(db, as('plus'), normal, link, () => 'LIME-42')
    expect(again.code).toBe('LIME-42')
    expect(await db.select().from(rooms)).toHaveLength(2)
  })
})

describe('join', () => {
  it('seats a guest by the code, however it was typed, with a token for their nickname', async () => {
    const { code } = await createRoom(db, as('ann'), normal, link, () => 'LIME-42')
    const joined = await joinRoom(db, as('b'), { code: ' lime-42 ', nickname: 'Bea' }, link)
    expect(readToken(joined.token, SECRET)).toMatchObject({
      user: 'b',
      nickname: 'Bea',
      role: 'player',
    })
    expect(code).toBe(joined.code)
  })

  it('refuses a fifth player to a Free room, and a joiner already seated gets the same seat', async () => {
    const { code } = await createRoom(db, as('ann'), normal, link)
    for (const id of ['b', 'c', 'd']) await joinAs(id, code)
    await expect(joinAs('e', code)).rejects.toThrow(ROOM_FULL)
    // a dropped player rejoins, even with the room full
    await expect(joinAs('c', code)).resolves.toMatchObject({ code })
    // so does the host, as the host
    const host = await joinAs('ann', code)
    expect(readToken(host.token, SECRET)!.role).toBe('host')
    const [room] = await db.select().from(rooms)
    expect(room!.players).toEqual(['ann', 'b', 'c', 'd'])
  })

  it('takes the last seat once when two join at the same time', async () => {
    const { code } = await createRoom(db, as('ann'), { ...normal, size: 3 }, link)
    await joinAs('b', code)
    const results = await Promise.allSettled([joinAs('c', code), joinAs('d', code)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  })

  it('refuses a code no open room has', async () => {
    await expect(joinAs('b', 'NONE-00')).rejects.toThrow(NO_ROOM)
    const { code } = await createRoom(db, as('ann'), normal, link)
    await db.update(rooms).set({ closedAt: now })
    await expect(joinAs('b', code)).rejects.toThrow(NO_ROOM)
  })
})

describe('deleting the host', () => {
  it('keeps the room, with no host', async () => {
    await createRoom(db, as('ann'), normal, link)
    await db.delete(user).where(eq(user.id, 'ann'))
    const [room] = await db.select().from(rooms)
    expect(room).toMatchObject({ hostId: null })
  })
})

describe('the signed room fetch', () => {
  const fetchRoom = (headers: Record<string, string> = {}, id = 1) =>
    roomResponse(
      db,
      new Request(`http://app.test/api/rooms/room?id=${id}`, { headers }),
      new Date(),
      SECRET,
    )
  const signed = (time = Math.floor(Date.now() / 1000), id = 1) => ({
    'x-rooms-time': String(time),
    'x-rooms-signature': signCall(SECRET, time, 'GET', `/api/rooms/room?id=${id}`),
  })

  it('refuses an unsigned call, a wrongly signed one and a stale one, and answers a signed one', async () => {
    await createRoom(db, as('ann'), normal, link)
    expect((await fetchRoom()).status).toBe(401)
    const forged = {
      ...signed(),
      'x-rooms-signature': signCall(
        'another secret',
        Math.floor(Date.now() / 1000),
        'GET',
        '/api/rooms/room?id=1',
      ),
    }
    expect((await fetchRoom(forged)).status).toBe(401)
    // signed for another room
    expect((await fetchRoom(signed(undefined, 2))).status).toBe(401)
    expect((await fetchRoom(signed(Math.floor(Date.now() / 1000) - 3600))).status).toBe(401)

    const ok = await fetchRoom(signed())
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({
      id: 1,
      code: expect.stringMatching(/^[A-Z]+-\d\d$/),
      mode: 'brands',
      size: 4,
      timerSeconds: 30,
    })
  })

  it('answers 404 for a closed room', async () => {
    await createRoom(db, as('ann'), normal, link)
    await db.update(rooms).set({ closedAt: now })
    expect((await fetchRoom(signed())).status).toBe(404)
  })
})

describe('the signed round fetch', () => {
  const fetchRound = (headers: Record<string, string> = {}, id = 1) =>
    roundResponse(
      db,
      new Request(`http://app.test/api/rooms/round?id=${id}`, { headers }),
      now,
      SECRET,
      map,
      () => 0,
    )
  const signed = (id = 1) => {
    const time = Math.floor(Date.now() / 1000)
    return {
      'x-rooms-time': String(time),
      'x-rooms-signature': signCall(SECRET, time, 'GET', `/api/rooms/round?id=${id}`),
    }
  }
  const brand = {
    kind: 'brand',
    label: 'Drinks',
    category: 'food',
    year: 1886,
    city: 'Atlanta',
    lat: 33.75,
    lon: -84.39,
    country: 'United States',
    region: 'Georgia',
    initials: 'CC',
  } as const

  beforeEach(async () => {
    await db.execute(sql`truncate rounds, entries, categories restart identity cascade`)
    await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
    let n = 0
    // one entry in tomorrow's round, which the pick leaves out
    for (const tier of [1, 1, 1, 2, 2, 2, 3, 3] as const)
      await db.insert(entries).values({ ...brand, name: `Entry ${++n}`, tier })
    const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
    await db.insert(rounds).values({ date: tomorrow, number: 1, entryIds: [1], source: 'auto' })
  })

  it('refuses an unsigned call, and answers a signed one with five entries and their answers', async () => {
    await createRoom(db, as('ann'), normal, link)
    expect((await fetchRound()).status).toBe(401)
    expect((await fetchRound(signed(2), 1)).status).toBe(401)

    const ok = await fetchRound(signed())
    expect(ok.status).toBe(200)
    const { entries: five } = (await ok.json()) as { entries: { id: number; country: string }[] }
    expect(five).toHaveLength(5)
    expect(five.map((e) => e.id)).not.toContain(1)
    expect(five[0]).toMatchObject({
      country: 'United States',
      lat: 33.75,
      logo: expect.any(String),
    })
  })

  it('answers 404 for a room that is not open', async () => {
    expect((await fetchRound(signed(9), 9)).status).toBe(404)
  })
})

describe('the signed leave', () => {
  const leave = (headers: Record<string, string> = {}, id = 1, who = 'b') => {
    const address = `/api/rooms/leave?id=${id}&user=${who}`
    return leaveResponse(
      db,
      new Request(`http://app.test${address}`, { method: 'POST', headers }),
      new Date(),
      SECRET,
    )
  }
  const time = Math.floor(Date.now() / 1000)
  const signature = (address: string) => ({
    'x-rooms-time': String(time),
    'x-rooms-signature': signCall(SECRET, time, 'POST', address),
  })

  it('frees the seat of a player who left, and refuses an unsigned call', async () => {
    const { code } = await createRoom(db, as('ann'), normal, link)
    await joinAs('b', code)
    expect((await leave()).status).toBe(401)
    expect((await db.select().from(rooms))[0]?.players).toEqual(['ann', 'b'])

    expect((await leave(signature('/api/rooms/leave?id=1&user=b'))).status).toBe(204)
    expect((await db.select().from(rooms))[0]?.players).toEqual(['ann'])
    // the seat can be taken again
    await joinAs('b', code)
    expect((await db.select().from(rooms))[0]?.players).toEqual(['ann', 'b'])
  })
})

describe('the signed result', () => {
  const standings = [
    { id: 'ann', nickname: 'Ann', total: 4200, place: 1 },
    { id: 'gone', nickname: 'Gus', total: 900, place: 2 },
  ]
  const post = (sign: boolean, rows = standings, id = 1) => {
    const address = `/api/rooms/result?id=${id}&standings=${encodeURIComponent(JSON.stringify(rows))}`
    const time = Math.floor(Date.now() / 1000)
    return resultResponse(
      db,
      new Request(`http://app.test${address}`, {
        method: 'POST',
        headers: sign
          ? {
              'x-rooms-time': String(time),
              'x-rooms-signature': signCall(SECRET, time, 'POST', address),
            }
          : {},
      }),
      new Date(),
      SECRET,
    )
  }

  it('refuses an unsigned post and keeps nothing', async () => {
    await createRoom(db, as('ann'), normal, link)
    expect((await post(false)).status).toBe(401)
    expect(await db.select().from(roomResults)).toEqual([])
  })

  it('keeps each place, with no user for a player who has no account any more', async () => {
    await createRoom(db, as('ann'), normal, link)
    expect((await post(true)).status).toBe(204)
    const rows = await db.select().from(roomResults).orderBy(roomResults.place)
    expect(rows.map((r) => [r.userId, r.nickname, r.total, r.place])).toEqual([
      ['ann', 'Ann', 4200, 1],
      [null, 'Gus', 900, 2],
    ])
  })

  it('refuses a bad body and an unknown room', async () => {
    await createRoom(db, as('ann'), normal, link)
    expect((await post(true, [{ id: 'ann' }] as never)).status).toBe(400)
    expect((await post(true, standings, 9)).status).toBe(404)
  })

  it('keeps a result when its user is deleted, with no user', async () => {
    await createRoom(db, as('ann'), normal, link)
    await post(true)
    await db.delete(user).where(eq(user.id, 'ann'))
    const rows = await db.select().from(roomResults).orderBy(roomResults.place)
    expect(rows.map((r) => [r.userId, r.nickname])).toEqual([
      [null, 'Ann'],
      [null, 'Gus'],
    ])
  })
})

describe('room rules', () => {
  const brand = {
    kind: 'brand',
    label: 'Drinks',
    category: 'food',
    tier: 1,
    year: 1886,
    city: 'Atlanta',
    lat: 33.75,
    lon: -84.39,
    country: 'United States',
    region: 'Georgia',
    initials: 'XX',
  } as const
  const plusRoom = (roundSpec: object) =>
    createRoom(db, as('plus'), { mode: 'brands', size: 6, roundSpec } as never, link)
  const fetchRound = (id = 1) => {
    const address = `/api/rooms/round?id=${id}`
    const time = Math.floor(Date.now() / 1000)
    return roundResponse(
      db,
      new Request(`http://app.test${address}`, {
        headers: {
          'x-rooms-time': String(time),
          'x-rooms-signature': signCall(SECRET, time, 'GET', address),
        },
      }),
      now,
      SECRET,
      map,
      () => 0.5,
    )
  }
  const ids = async (response: Response) =>
    ((await response.json()) as { entries: { id: number; label: string }[] }).entries

  beforeEach(async () => {
    await db.execute(sql`truncate rounds, entries, categories restart identity cascade`)
    await db.insert(categories).values([
      { name: 'Food', slug: 'food', sortOrder: 1 },
      { name: 'Tech', slug: 'tech', sortOrder: 2 },
    ])
    // seven food entries, four tech ones
    for (let n = 1; n <= 7; n++) await db.insert(entries).values({ ...brand, name: `Food ${n}` })
    for (let n = 1; n <= 4; n++)
      await db
        .insert(entries)
        .values({ ...brand, name: `Tech ${n}`, category: 'tech', label: 'Phones' })
  })

  it('promotes the next player when the host leaves, so their token says host', async () => {
    const { code } = await createRoom(db, as('ann'), normal, link)
    await joinAs('b', code)
    await joinAs('c', code)
    const address = '/api/rooms/leave?id=1&user=ann'
    const time = Math.floor(Date.now() / 1000)
    const response = await leaveResponse(
      db,
      new Request(`http://app.test${address}`, {
        method: 'POST',
        headers: {
          'x-rooms-time': String(time),
          'x-rooms-signature': signCall(SECRET, time, 'POST', address),
        },
      }),
      new Date(),
      SECRET,
    )
    expect(response.status).toBe(204)
    expect((await db.select().from(rooms))[0]).toMatchObject({ hostId: 'b', players: ['b', 'c'] })
    expect(readToken((await joinAs('b', code)).token, SECRET)?.role).toBe('host')
    expect(readToken((await joinAs('c', code)).token, SECRET)?.role).toBe('player')
  })

  it("draws a Plus host's category round from that category only", async () => {
    await plusRoom({ kind: 'category', slug: 'food' })
    const got = await ids(await fetchRound())
    expect(got).toHaveLength(5)
    expect(got.every((e) => e.label === 'Drinks')).toBe(true)
  })

  it("plays a Plus host's places room from the places set, with answers and no entry", async () => {
    await createRoom(
      db,
      as('plus'),
      { mode: 'places', size: 6, roundSpec: { kind: 'places' } },
      link,
    )
    const got = (
      (await (await fetchRound()).json()) as {
        entries: { kind: string; name: string; answers: { c: string }[]; id?: number }[]
      }
    ).entries
    // eleven entries in one country: too few for a region, one city
    expect(got.map((p) => p.kind)).toEqual(['country', 'city'])
    expect(got.every((p) => p.answers.length > 0 && p.id === undefined)).toBe(true)
    expect(got.at(-1)).toMatchObject({ kind: 'city', name: 'Atlanta' })
  })

  it('refuses a places room to a free host', async () => {
    await expect(
      createRoom(db, as('ann'), { mode: 'places', size: 4, roundSpec: { kind: 'places' } }, link),
    ).rejects.toThrow(SPEC_NEEDS_PLUS)
  })

  it('refuses a category or label with fewer than five eligible entries', async () => {
    await expect(plusRoom({ kind: 'category', slug: 'tech' })).rejects.toThrow(TOO_FEW)
    await expect(plusRoom({ kind: 'label', label: 'Phones' })).rejects.toThrow(TOO_FEW)
    // entries in tomorrow's round do not count
    const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
    await db
      .insert(rounds)
      .values({ date: tomorrow, number: 1, entryIds: [1, 2, 3], source: 'auto' })
    await expect(plusRoom({ kind: 'category', slug: 'food' })).rejects.toThrow(TOO_FEW)
    expect(await db.select().from(rooms)).toHaveLength(0)
  })

  it('plays a past daily round only once it is past everywhere', async () => {
    const day = (back: number) =>
      new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10)
    await db.insert(rounds).values([
      { date: day(3), number: 1, entryIds: [7, 6, 5, 4, 3], source: 'auto' },
      { date: day(0), number: 2, entryIds: [1, 2, 3, 4, 5], source: 'auto' },
    ])
    await expect(plusRoom({ kind: 'daily', date: day(0) })).rejects.toThrow(NOT_OVER)
    await plusRoom({ kind: 'daily', date: day(3) })
    expect((await ids(await fetchRound())).map((e) => e.id)).toEqual([7, 6, 5, 4, 3])
  })

  it('closes an open room on the signed post, and refuses an unsigned one', async () => {
    await createRoom(db, as('ann'), normal, link)
    const address = '/api/rooms/close?id=1'
    const call = (signed: boolean) => {
      const time = Math.floor(Date.now() / 1000)
      return closedResponse(
        db,
        new Request(`http://app.test${address}`, {
          method: 'POST',
          headers: signed
            ? {
                'x-rooms-time': String(time),
                'x-rooms-signature': signCall(SECRET, time, 'POST', address),
              }
            : {},
        }),
        new Date(),
        SECRET,
      )
    }
    expect((await call(false)).status).toBe(401)
    expect((await db.select().from(rooms))[0]?.closedAt).toBeNull()
    expect((await call(true)).status).toBe(204)
    expect((await db.select().from(rooms))[0]?.closedAt).not.toBeNull()
  })
})
