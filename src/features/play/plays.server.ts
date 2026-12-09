// A player's round on the server (PRD §3.5): the play, the entry shown, the guess.
// Callers pass who is asking, the time and the map, so tests choose them.
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { isLocalDate } from '~/core/dates'
import { answers, grade, isTimedOut, scoreGuess } from '~/core/scoring'
import type { Geo } from '~/shared/geo/engine/geo'

import { guessInput, playInput, startInput } from './inputs'
import { entries, guesses, plays, rounds, settings } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>
type Caller = { userId: string; now: Date }

// until the Settings screen (3.9) writes `timerSeconds`
const TIMER_SECONDS = 30
const ENTRIES = 5

async function timerMs(db: Db) {
  const [config] = await db.select().from(settings)
  return (config?.json.timerSeconds ?? TIMER_SECONDS) * 1000
}

export async function startRound(
  db: Db,
  { userId, now, ipCountry }: Caller & { ipCountry: string | null },
  input: unknown,
) {
  const { date, tz } = startInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')
  const [round] = await db.select().from(rounds).where(eq(rounds.date, date))
  if (!round) throw new Error('There is no round for that day')

  const mine = and(eq(plays.userId, userId), eq(plays.roundId, round.id))
  const earlier = await db.select().from(plays).where(mine)
  if (earlier.some((play) => play.mode !== 'daily'))
    throw new Error('You have already played this round')

  // two calls at once make one play
  await db
    .insert(plays)
    .values({
      userId,
      roundId: round.id,
      mode: 'daily',
      startedAt: now,
      clientDate: date,
      tz,
      ipCountry,
    })
    .onConflictDoNothing()
  const [play] = await db.select().from(plays).where(mine)
  const filled = (await guessRows(db, play!.id)).filter((row) => row.guessedAt)
  return { playId: play!.id, idx: filled.length }
}

const guessRows = (db: Db, playId: number) =>
  db.select().from(guesses).where(eq(guesses.playId, playId)).orderBy(guesses.idx)

async function ownPlay(db: Db, playId: number, userId: string) {
  const [play] = await db
    .select()
    .from(plays)
    .where(and(eq(plays.id, playId), eq(plays.userId, userId)))
  if (!play) throw new Error('No such play')
  return play
}

type Filled = Partial<typeof guesses.$inferInsert> & { points: number; guessedAt: Date }

/** Fills a shown row, once, and brings the play's total up to date. */
async function fill(db: Db, playId: number, idx: number, values: Filled) {
  return db.transaction(async (tx) => {
    const done = await tx
      .update(guesses)
      .set(values)
      .where(and(eq(guesses.playId, playId), eq(guesses.idx, idx), isNull(guesses.guessedAt)))
      .returning()
    if (!done.length) throw new Error('That entry is already guessed')
    const [play] = await tx
      .update(plays)
      .set({
        total: sql`${plays.total} + ${values.points}`,
        ...(idx === ENTRIES - 1 && { finishedAt: values.guessedAt }),
      })
      .where(eq(plays.id, playId))
      .returning()
    return play!.total
  })
}

/** The only call that shows an entry and starts its clock. Null when all are guessed. */
export async function nextEntry(db: Db, { userId, now }: Caller, input: unknown) {
  const { playId } = playInput.parse(input)
  const play = await ownPlay(db, playId, userId)
  const timer = await timerMs(db)

  const rows = await guessRows(db, playId)
  let open = rows.find((row) => !row.guessedAt)
  if (open && isTimedOut(open.shownAt, now, timer)) {
    await fill(db, playId, open.idx, { points: 0, timedOut: true, guessedAt: now })
    open = undefined
  }

  const idx = open?.idx ?? rows.length
  if (idx >= ENTRIES) return null
  const [round] = await db.select().from(rounds).where(eq(rounds.id, play.roundId!))
  const entryId = open?.entryId ?? round!.entryIds[idx]!
  if (!open) {
    await db
      .insert(guesses)
      .values({ playId, userId, entryId, idx, shownAt: now })
      .onConflictDoNothing()
    open = (await guessRows(db, playId))[idx]!
  }

  // named one by one: the row also says where the entry is
  const [entry] = await db
    .select({
      name: entries.name,
      initials: entries.initials,
      kind: entries.kind,
      label: entries.label,
      year: entries.year,
      tier: entries.tier,
    })
    .from(entries)
    .where(eq(entries.id, entryId))
  const msLeft = Math.max(0, open.shownAt.getTime() + timer - now.getTime())
  return { idx, ...entry!, msLeft, msTotal: timer }
}

export async function guess(db: Db, { userId, now, map }: Caller & { map: Geo }, input: unknown) {
  const { playId, idx, lat, lon } = guessInput.parse(input)
  await ownPlay(db, playId, userId)
  const row = (await guessRows(db, playId)).find((r) => r.idx === idx)
  if (!row) throw new Error('That entry has not been shown')
  const [entry] = await db.select().from(entries).where(eq(entries.id, row.entryId))

  const late = isTimedOut(row.shownAt, now, await timerMs(db))
  const pin = !late && lat !== undefined && lon !== undefined ? { lat, lon } : null
  const score = scoreGuess(entry!, pin, row.hinted, map)
  const under = pin && map.hit(pin.lat, pin.lon)
  const matched = pin ? (score.ai === 0 ? ('base' as const) : ('origin' as const)) : null
  const total = await fill(db, playId, idx, {
    guessedAt: now,
    lat: pin?.lat,
    lon: pin?.lon,
    pinCountry: under?.c,
    pinRegion: under?.r,
    kmOff: score.km,
    matchedAnswer: matched,
    points: score.pts,
    timedOut: !pin,
  })
  return {
    idx,
    answers: answers(entry!),
    points: score.pts,
    grade: grade(score),
    km: score.km,
    matched,
    timedOut: !pin,
    total,
  }
}
