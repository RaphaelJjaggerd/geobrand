// A player's round on the server (PRD §3.5): the play, the entry shown, the guess.
// Callers pass who is asking, the time and the map, so tests choose them.
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { isLocalDate } from '~/core/dates'
import { isPlus } from '~/core/plus'
import { answerCountries, answers, grade, isTimedOut, scoreGuess } from '~/core/scoring'
import type { Geo } from '~/shared/geo/engine/geo'

import {
  ALREADY_REPORTED,
  dayInput,
  guessInput,
  hintInput,
  OUT_OF_HINTS,
  playInput,
  REPORT_LIMIT,
  reportInput,
  startInput,
} from './inputs'
import { entries, guesses, plays, reports, rounds, settings } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>
type Caller = { userId: string; now: Date }

// until the Settings screen (3.9) writes `timerSeconds`
const TIMER_SECONDS = 30
const ENTRIES = 5
// until the Settings screen (3.9) writes `reportsPerDay`
const REPORTS_PER_DAY = 10
// open reports that take an entry out of future rounds (§3.4)
const REPORTS_TO_REVIEW = 3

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

class AlreadyGuessed extends Error {
  constructor() {
    super('That entry is already guessed')
  }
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
    if (!done.length) throw new AlreadyGuessed()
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

  let rows = await guessRows(db, playId)
  let open = rows.find((row) => !row.guessedAt)
  if (open && isTimedOut(open.shownAt, now, timer)) {
    // a guess for it may land first; then the row is already filled
    await fill(db, playId, open.idx, { points: 0, timedOut: true, guessedAt: now }).catch(
      (error: unknown) => {
        if (!(error instanceof AlreadyGuessed)) throw error
      },
    )
    rows = await guessRows(db, playId)
    open = rows.find((row) => !row.guessedAt)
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
  return { idx, entryId, ...entry!, msLeft, msTotal: timer }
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

/**
 * The free hint (§3.4): the countries of every right answer; the entry is capped at 500.
 * One free hint a round; asking again for the hinted entry costs nothing.
 */
export async function hint(db: Db, { userId, now }: Caller, input: unknown) {
  const { playId, idx } = hintInput.parse(input)
  await ownPlay(db, playId, userId)
  const timer = await timerMs(db)
  const row = (await guessRows(db, playId)).find((r) => r.idx === idx)
  if (!row) throw new Error('That entry has not been shown')
  if (row.guessedAt || isTimedOut(row.shownAt, now, timer)) throw new Error('That entry is closed')

  if (!row.hinted) {
    // entitlements arrive with 5.1
    const plus = isPlus([], now)
    await db.transaction(async (tx) => {
      // the row is marked first, so two calls for one entry spend one hint
      const marked = await tx
        .update(guesses)
        .set({ hinted: true })
        .where(
          and(
            eq(guesses.playId, playId),
            eq(guesses.idx, idx),
            eq(guesses.hinted, false),
            isNull(guesses.guessedAt),
          ),
        )
        .returning()
      if (!marked.length) return
      const spent = await tx
        .update(plays)
        .set({ hintsUsed: sql`${plays.hintsUsed} + 1` })
        .where(and(eq(plays.id, playId), plus ? undefined : eq(plays.hintsUsed, 0)))
        .returning()
      if (!spent.length) throw new Error(OUT_OF_HINTS)
    })
  }

  const [entry] = await db.select().from(entries).where(eq(entries.id, row.entryId))
  const msLeft = Math.max(0, row.shownAt.getTime() + timer - now.getTime())
  return { idx, countries: answerCountries(entry!), msLeft }
}

/** Every filled row of the play, as its reveal, and the total. Unfilled rows say nothing. */
export async function playResult(db: Db, { userId, map }: Caller & { map: Geo }, input: unknown) {
  const { playId } = playInput.parse(input)
  const play = await ownPlay(db, playId, userId)
  const rows = (await guessRows(db, playId)).filter((row) => row.guessedAt)
  const found = rows.length
    ? await db
        .select()
        .from(entries)
        .where(
          inArray(
            entries.id,
            rows.map((row) => row.entryId),
          ),
        )
    : []
  const [round] = await db.select().from(rounds).where(eq(rounds.id, play.roundId!))
  return {
    roundNumber: round!.number,
    total: play.total,
    finished: play.finishedAt !== null,
    guesses: rows.map((row) => {
      const entry = found.find((e) => e.id === row.entryId)!
      const pin = row.lat !== null && row.lon !== null ? { lat: row.lat, lon: row.lon } : null
      return {
        idx: row.idx,
        name: entry.name,
        kind: entry.kind,
        answers: answers(entry),
        points: row.points!,
        grade: grade(scoreGuess(entry, pin, row.hinted, map)),
        km: row.kmOff,
        matched: row.matchedAnswer,
        hinted: row.hinted,
        timedOut: row.timedOut,
      }
    }),
  }
}

/** Whether the caller has finished today's round; reads only, starts nothing. */
export async function todayStatus(db: Db, { userId, now }: Caller, input: unknown) {
  const { date } = dayInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')
  const [round] = await db.select().from(rounds).where(eq(rounds.date, date))
  if (!round) return { finished: false }
  const [play] = await db
    .select()
    .from(plays)
    .where(and(eq(plays.userId, userId), eq(plays.roundId, round.id), eq(plays.mode, 'daily')))
  return { finished: !!play?.finishedAt }
}

/**
 * A player's report on an answer (§3.4): one per user per entry, a daily count limit,
 * and the third open report moves a live entry to review.
 */
export async function reportAnswer(db: Db, { userId, now }: Caller, input: unknown) {
  const { entryId, reason, note, date } = reportInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')
  const [config] = await db.select().from(settings)
  const limit = config?.json.reportsPerDay ?? REPORTS_PER_DAY

  await db.transaction(async (tx) => {
    // the entry is locked, so two last reports cannot both count two
    const [entry] = await tx.select().from(entries).where(eq(entries.id, entryId)).for('update')
    if (!entry) throw new Error('No such entry')
    const [today] = await tx
      .select({ n: count() })
      .from(reports)
      .where(and(eq(reports.userId, userId), eq(reports.clientDate, date)))
    if (today!.n >= limit) throw new Error(REPORT_LIMIT)
    const made = await tx
      .insert(reports)
      .values({ entryId, userId, reason, note: note.trim() || null, clientDate: date })
      .onConflictDoNothing()
      .returning()
    if (!made.length) throw new Error(ALREADY_REPORTED)

    const [open] = await tx
      .select({ n: count() })
      .from(reports)
      .where(and(eq(reports.entryId, entryId), eq(reports.status, 'open')))
    if (open!.n >= REPORTS_TO_REVIEW && entry.status === 'live')
      await tx.update(entries).set({ status: 'review' }).where(eq(entries.id, entryId))
  })
  return { reported: true as const }
}
