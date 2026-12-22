// A player's round on the server (PRD §3.5): the play, the entry shown, the guess.
// Callers pass who is asking, the time and the map, so tests choose them.
import { randomBytes } from 'node:crypto'

import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import type { Device } from '~/core/device'
import { addDays, isLocalDate, isPastEverywhere } from '~/core/dates'
import { pickRound } from '~/core/picking'
import { needsPlus } from '~/core/plus'
import {
  PREVIEW_LOCKED,
  PREVIEW_NEEDS_ACCOUNT,
  PREVIEW_NO_ADS,
  PREVIEW_ONE_GAME,
  shownNumber,
} from '~/core/preview'
import { answerCountries, answers, grade, isTimedOut, scoreGuess } from '~/core/scoring'
import { notBanned } from '~/shared/db/not-banned'
import { hasPlus } from '~/shared/db/plus'
import { shutByPreview, waitlisted } from '~/shared/db/preview'
import { entryStats, user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'
import type { Geo } from '~/shared/geo/engine/geo'

import {
  AD_CAP,
  ADS_OFF,
  BAD_REWARD,
  dayInput,
  guessInput,
  hintInput,
  NEEDS_PLUS,
  NO_ROUND,
  NOT_OVER_YET,
  ONE_AD,
  OUT_OF_HINTS,
  playInput,
  PRACTICE_LIMIT,
  rewardInput,
  startInput,
} from './inputs'
import { logoPath } from './logo.server'
import { dailyUsage, entries, guesses, plays, rounds } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>
type Caller = { userId: string; now: Date }

const ENTRIES = 5

const timerMs = async (db: Db) => (await readSettings(db)).timerSeconds * 1000

export async function startRound(
  db: Db,
  {
    userId,
    now,
    ipCountry,
    device = null,
    ref: cookie = null,
    random = Math.random,
  }: Caller & {
    ipCountry: string | null
    device?: Device | null
    /** The ref of the browser's cookie (§3.15). */
    ref?: string | null
    random?: () => number
  },
  input: unknown,
) {
  const start = startInput.parse(input)
  if (await shutByPreview(db, userId)) throw new Error(PREVIEW_NEEDS_ACCOUNT)
  const { mode, tz } = start
  const held = await waitlisted(db, userId)
  if (held && mode !== 'daily') throw new Error(PREVIEW_LOCKED)
  const today = start.mode === 'daily' ? start.date : start.today
  if (!isLocalDate(today, now)) throw new Error('That date is not today anywhere')
  // the account's ref, which came first, before this browser's
  const [account] = await db.select({ ref: user.ref }).from(user).where(eq(user.id, userId))
  const ref = account?.ref ?? cookie
  if (start.mode === 'practice' || start.mode === 'places') {
    // places have no entries: the browser picks them (§3.4)
    const entryIds = start.mode === 'practice' ? await practicePick(db, today, random) : null
    const play = await countedPlay(db, { userId, now }, today, {
      mode: start.mode,
      entryIds,
      tz,
      ipCountry,
      device,
      ref,
    })
    return { playId: play.id, idx: 0 }
  }
  const { date } = start
  if (start.mode === 'archive') {
    if (!isPastEverywhere(date, now)) throw new Error(NOT_OVER_YET)
    if (needsPlus(date, today) && !(await hasPlus(db, userId, now))) throw new Error(NEEDS_PLUS)
  }
  const [round] = await db.select().from(rounds).where(eq(rounds.date, date))
  // a Preview day is not in the archive (§3.15)
  if (!round || (start.mode === 'archive' && round.number < 1)) throw new Error(NO_ROUND)

  const values = {
    userId,
    roundId: round.id,
    mode,
    startedAt: now,
    clientDate: today,
    tz,
    ipCountry,
    device,
    ref,
  }
  const play =
    mode === 'archive'
      ? await archivePlay(db, values)
      : held
        ? await onlyPlay(db, values)
        : await dailyPlay(db, values)
  const filled = (await guessRows(db, play.id)).filter((row) => row.guessedAt)
  return { playId: play.id, idx: filled.length }
}

/** The free practice rounds left on the player's day, brands and places together (§3.4); null with Plus. */
export async function practiceLeft(db: Db, { userId, now }: Caller, input: unknown) {
  const { date } = dayInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')
  if (await hasPlus(db, userId, now)) return { plus: true, left: null }
  const { practicePerDay } = await readSettings(db)
  const [row] = await db
    .select({ used: dailyUsage.practiceRounds })
    .from(dailyUsage)
    .where(and(eq(dailyUsage.userId, userId), eq(dailyUsage.date, date)))
  return { plus: false, left: Math.max(0, practicePerDay - (row?.used ?? 0)) }
}

type NewPlay = typeof plays.$inferInsert & { userId: string; roundId: number }

/** Five entries for brands practice, none from yesterday's, today's or tomorrow's round. */
async function practicePick(db: Db, today: string, random: () => number) {
  const held = await db
    .select({ entryIds: rounds.entryIds })
    .from(rounds)
    .where(and(gte(rounds.date, addDays(today, -1)), lte(rounds.date, addDays(today, 1))))
  const off = new Set(held.flatMap((round) => round.entryIds))
  const live = await db
    .select({ id: entries.id, tier: entries.tier, kind: entries.kind })
    .from(entries)
    .where(eq(entries.status, 'live'))
  return pickRound(
    today,
    live.filter((entry) => !off.has(entry.id)),
    [],
    random,
  ).entryIds
}

/**
 * A new practice play, brands or places (§3.4), with the day's count raised in the same
 * transaction. Without Plus the count stops at the `practicePerDay` setting; brands and places
 * share it. A pick that fails (made before this) uses no round of the allowance.
 */
async function countedPlay(
  db: Db,
  { userId, now }: Caller,
  today: string,
  {
    mode,
    entryIds,
    tz,
    ipCountry,
    device,
    ref,
  }: {
    mode: 'practice' | 'places'
    entryIds: number[] | null
    tz: string | undefined
    ipCountry: string | null
    device: Device | null
    ref: string | null
  },
) {
  const limit = (await readSettings(db)).practicePerDay
  const plus = await hasPlus(db, userId, now)

  return db.transaction(async (tx) => {
    // one statement, so two calls at once cannot both take the last round
    const used = await tx
      .insert(dailyUsage)
      .values({ userId, date: today, practiceRounds: 1 })
      .onConflictDoUpdate({
        target: [dailyUsage.userId, dailyUsage.date],
        set: { practiceRounds: sql`${dailyUsage.practiceRounds} + 1` },
        setWhere: plus ? undefined : sql`${dailyUsage.practiceRounds} < ${limit}`,
      })
      .returning()
    if (!used.length || (!plus && limit < 1)) throw new Error(PRACTICE_LIMIT)
    const [made] = await tx
      .insert(plays)
      .values({
        userId,
        mode,
        startedAt: now,
        clientDate: today,
        tz,
        ipCountry,
        device,
        entryIds,
        ref,
      })
      .returning()
    return made!
  })
}

/** The one daily play of the round, made if need be. Refused after any other play of it. */
async function dailyPlay(db: Pick<Db, 'select' | 'insert'>, values: NewPlay) {
  const mine = and(eq(plays.userId, values.userId), eq(plays.roundId, values.roundId))
  const earlier = await db.select().from(plays).where(mine)
  if (earlier.some((play) => play.mode !== 'daily'))
    throw new Error('You have already played this round')

  // two calls at once make one play
  await db.insert(plays).values(values).onConflictDoNothing()
  const [play] = await db.select().from(plays).where(mine)
  return play!
}

const dailyPlaysOf = (db: Pick<Db, 'select'>, userId: string) =>
  db
    .select({ roundId: plays.roundId, finishedAt: plays.finishedAt })
    .from(plays)
    .where(and(eq(plays.userId, userId), eq(plays.mode, 'daily')))

/** A waitlisted player's one game is gone: finished, or started on another round (§3.15). */
const gameUsed = (mine: Awaited<ReturnType<typeof dailyPlaysOf>>, roundId: number | undefined) =>
  mine.some((play) => play.finishedAt !== null || play.roundId !== roundId)

/** The preview's one daily play: made, or resumed while its round is still the day's. */
async function onlyPlay(db: Db, values: NewPlay) {
  return db.transaction(async (tx) => {
    // two days are "today" somewhere at once, so calls for both wait for each other here
    await tx.select({ id: user.id }).from(user).where(eq(user.id, values.userId)).for('update')
    if (gameUsed(await dailyPlaysOf(tx, values.userId), values.roundId))
      throw new Error(PREVIEW_ONE_GAME)
    return dailyPlay(tx, values)
  })
}

/** The unfinished replay of the round, or a new one: a finished round can be played again. */
async function archivePlay(db: Db, values: NewPlay) {
  const [open] = await db
    .select()
    .from(plays)
    .where(
      and(
        eq(plays.userId, values.userId),
        eq(plays.roundId, values.roundId),
        eq(plays.mode, 'archive'),
        isNull(plays.finishedAt),
      ),
    )
    .orderBy(plays.id)
    .limit(1)
  if (open) return open
  const [made] = await db.insert(plays).values(values).returning()
  return made!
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

/** The play's five entries: its own for practice, else its round's. */
async function playEntryIds(db: Db, play: typeof plays.$inferSelect) {
  if (play.entryIds) return play.entryIds
  const [round] = await db.select().from(rounds).where(eq(rounds.id, play.roundId!))
  return round!.entryIds
}

/** The only call that shows an entry and starts its clock. Null when all are guessed. */
export async function nextEntry(
  db: Db,
  { userId, now, logoDev = false }: Caller & { logoDev?: boolean },
  input: unknown,
) {
  const { playId } = playInput.parse(input)
  const play = await ownPlay(db, playId, userId)
  // a places round is picked and scored in the browser
  if (play.mode === 'places') throw new Error('A places round has no entries')
  const timer = await timerMs(db)

  let rows = await guessRows(db, playId)
  let open = rows.find((row) => !row.guessedAt)
  if (open && isTimedOut(open.shownAt, now, timer) && !adHolds(open, now)) {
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
  const entryId = open?.entryId ?? (await playEntryIds(db, play))[idx]!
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
  const logo = await logoPath(db, entryId, logoDev)
  return { idx, entryId, ...entry!, logo, msLeft, msTotal: timer }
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
  // from last night's rollup; an entry nobody had guessed by then has none
  const [crowd] = await db
    .select({ countryPct: entryStats.countryPct, regionPct: entryStats.regionPct })
    .from(entryStats)
    .where(eq(entryStats.entryId, row.entryId))
  return {
    idx,
    answers: answers(entry!),
    points: score.pts,
    grade: grade(score),
    km: score.km,
    matched,
    timedOut: !pin,
    total,
    crowd: crowd ?? null,
  }
}

/**
 * The free hint (§3.4): the countries of every right answer; the entry is capped at 500.
 * One free hint a round; asking again for the hinted entry costs nothing.
 */
export async function hint(db: Db, { userId, now }: Caller, input: unknown) {
  const { playId, idx, ad, date } = hintInput.parse(input)
  await ownPlay(db, playId, userId)
  const timer = await timerMs(db)
  const row = (await guessRows(db, playId)).find((r) => r.idx === idx)
  if (!row) throw new Error('That entry has not been shown')
  if (row.guessedAt || isTimedOut(row.shownAt, now, timer)) throw new Error('That entry is closed')
  if (ad) return issueAdToken(db, { userId, now }, row, date)
  if (!row.hinted) {
    const plus = await hasPlus(db, userId, now)
    // this entry's one ad was started and gave no hint (abandoned or left): the client offers no
    // second. A player who got Plus since has their hint anyway.
    if (row.adIssuedAt && !plus) throw new Error(ONE_AD)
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

/** How long an entry is held open while its ad plays (OQ15). */
const AD_HOLD_MS = 60_000

/** An ad token was issued for the row, not yet granted, and its 60 s are not up. */
const adHolds = (row: typeof guesses.$inferSelect, now: Date) =>
  row.adIssuedAt !== null &&
  row.adGrantedAt === null &&
  now.getTime() - row.adIssuedAt.getTime() <= AD_HOLD_MS

/**
 * The first half of an ad hint (OQ12): a one-time token for this entry, bound to the play, the
 * index and the user, valid 60 s. The hint itself comes from `grantAdReward`. One ad an entry.
 */
async function issueAdToken(
  db: Db,
  { userId, now }: Caller,
  row: typeof guesses.$inferSelect,
  date: string | undefined,
) {
  const settings = await readSettings(db)
  if (settings.preview) throw new Error(PREVIEW_NO_ADS)
  if (!settings.flags.ads) throw new Error(ADS_OFF)
  // a Plus player is never offered an ad
  if (await hasPlus(db, userId, now)) throw new Error(ADS_OFF)
  if (!date || !isLocalDate(date, now)) throw new Error('That date is not today anywhere')
  if (row.hinted) throw new Error('That entry already has its hint')
  if (row.adIssuedAt) throw new Error(ONE_AD)
  const [usage] = await db
    .select({ used: dailyUsage.adHints })
    .from(dailyUsage)
    .where(and(eq(dailyUsage.userId, userId), eq(dailyUsage.date, date)))
  if ((usage?.used ?? 0) >= settings.adHintsPerDay) throw new Error(AD_CAP)

  const token = randomBytes(24).toString('base64url')
  const issued = await db
    .update(guesses)
    .set({ adToken: token, adIssuedAt: now, adDate: date })
    .where(and(eq(guesses.id, row.id), isNull(guesses.adIssuedAt), isNull(guesses.guessedAt)))
    .returning({ id: guesses.id })
  // two calls at once issue one token
  if (!issued.length) throw new Error(ONE_AD)
  return { idx: row.idx, token }
}

/**
 * The second half (OQ12): the browser's reward event, with the token. Checked once: the token is
 * the caller's own, unused and within its 60 s, the entry still open and the caller not Plus; the
 * day's cap holds. Then the entry is hinted and its 30 s restart at this moment (D17).
 */
export async function grantAdReward(db: Db, { userId, now }: Caller, input: unknown) {
  const { token } = rewardInput.parse(input)
  const [row] = await db.select().from(guesses).where(eq(guesses.adToken, token))
  // another player's token looks like an unknown one
  if (!row || row.userId !== userId || !row.adIssuedAt || !row.adDate) throw new Error(BAD_REWARD)
  if (row.adGrantedAt || row.guessedAt || !adHolds(row, now)) throw new Error(BAD_REWARD)
  if (await hasPlus(db, userId, now)) throw new Error(BAD_REWARD)
  // the ads flag is not checked here: turning it off mid-ad stops new offers only, so a reward
  // for a token already issued is still granted (owner decision 2026-12-13)
  const { adHintsPerDay } = await readSettings(db)
  const adDate = row.adDate

  await db.transaction(async (tx) => {
    // the token is spent first, so two posts of it grant once
    const granted = await tx
      .update(guesses)
      .set({ adGrantedAt: now, hinted: true, shownAt: now })
      .where(and(eq(guesses.id, row.id), isNull(guesses.adGrantedAt), isNull(guesses.guessedAt)))
      .returning({ id: guesses.id })
    if (!granted.length) throw new Error(BAD_REWARD)
    // one statement, so two entries at once cannot both take the last ad hint of the day
    const used = await tx
      .insert(dailyUsage)
      .values({ userId, date: adDate, adHints: 1 })
      .onConflictDoUpdate({
        target: [dailyUsage.userId, dailyUsage.date],
        set: { adHints: sql`${dailyUsage.adHints} + 1` },
        setWhere: sql`${dailyUsage.adHints} < ${adHintsPerDay}`,
      })
      .returning()
    if (!used.length || adHintsPerDay < 1) throw new Error(AD_CAP)
    await tx
      .update(plays)
      .set({ hintsUsed: sql`${plays.hintsUsed} + 1` })
      .where(eq(plays.id, row.playId))
  })

  const [entry] = await db.select().from(entries).where(eq(entries.id, row.entryId))
  return { idx: row.idx, countries: answerCountries(entry!), msLeft: await timerMs(db) }
}

/**
 * The share, in whole percent rounded down, of the other players of the round's daily play
 * who scored less than `total`; null when nobody else has finished it. Guests count.
 */
async function betterThan(db: Db, { userId, now }: Caller, roundId: number, total: number) {
  const [found] = await db
    .select({
      others: sql`count(*)`.mapWith(Number),
      below: sql`count(*) filter (where ${plays.total} < ${total})`.mapWith(Number),
    })
    .from(plays)
    // left: a deleted account's plays have no user, and still count
    .leftJoin(user, eq(user.id, plays.userId))
    .where(
      and(
        eq(plays.roundId, roundId),
        eq(plays.mode, 'daily'),
        isNotNull(plays.finishedAt),
        or(isNull(plays.userId), ne(plays.userId, userId)),
        notBanned(now),
      ),
    )
  return found!.others ? Math.floor((100 * found!.below) / found!.others) : null
}

/** Every filled row of the play, as its reveal, and the total. Unfilled rows say nothing. */
export async function playResult(db: Db, caller: Caller & { map: Geo }, input: unknown) {
  const { userId, map } = caller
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
  // a practice play has no round: no number, no one to be better than
  const [round] = play.roundId
    ? await db.select().from(rounds).where(eq(rounds.id, play.roundId))
    : []
  return {
    roundNumber: round ? shownNumber(round.number) : null,
    total: play.total,
    finished: play.finishedAt !== null,
    betterThan:
      play.finishedAt && round ? await betterThan(db, caller, round.id, play.total) : null,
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
        // after the guess, so it may name the place
        fact: entry.fact,
        factSource: entry.factSource,
      }
    }),
  }
}

/**
 * The round of the caller's local day, whether they finished it, and whether a waitlisted
 * player's one game is gone; reads only, starts nothing.
 */
export async function todayStatus(db: Db, { userId, now }: Caller, input: unknown) {
  const { date } = dayInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')
  const [round] = await db.select().from(rounds).where(eq(rounds.date, date))
  const used = (await waitlisted(db, userId)) && gameUsed(await dailyPlaysOf(db, userId), round?.id)
  if (!round) return { finished: false, roundNumber: null, used }
  const [play] = await db
    .select()
    .from(plays)
    .where(and(eq(plays.userId, userId), eq(plays.roundId, round.id), eq(plays.mode, 'daily')))
  return { finished: !!play?.finishedAt, roundNumber: shownNumber(round.number), used }
}
