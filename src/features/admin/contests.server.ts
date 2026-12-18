// Contests in Admin (PRD §3.15): create, edit, list, and the partner logo. Each change audited.
import { randomUUID } from 'node:crypto'

import { and, asc, desc, eq, isNotNull, ne } from 'drizzle-orm'

import { disqualifyMember } from '~/features/contests'
import { contestDays, contestMembers, contestWinners, contests, user } from '~/shared/db/schema'
import { mail } from '~/shared/platform/mail'
import { storage, type Storage } from '~/shared/platform/storage'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { contestDisqualify, contestPrize, contestRef, contestSave, logoUpload } from './inputs'
import { readLogo } from './logos.server'

const columns = {
  id: contests.id,
  code: contests.code,
  partnerName: contests.partnerName,
  prize: contests.prize,
  country: contests.country,
  city: contests.city,
  firstDay: contests.firstDay,
  lastDay: contests.lastDay,
  winnersPerDay: contests.winnersPerDay,
  claimDays: contests.claimDays,
  terms: contests.terms,
  logoKey: contests.logoKey,
}

const contestState = async (db: Db, id: number) => {
  const [row] = await db.select(columns).from(contests).where(eq(contests.id, id))
  return row ?? null
}

export const contestActions = {
  /** Every contest, the latest first day first. */
  async contests(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    return db.select(columns).from(contests).orderBy(desc(contests.firstDay), desc(contests.id))
  },

  /** Creates a contest, or edits the one with `id`. The logo has its own upload. */
  async saveContest(db: Db, caller: AdminCaller, input: unknown) {
    requireAdmin(caller)
    const { id, ...values } = contestSave.parse(input)
    if (values.lastDay < values.firstDay) throw new Error('The last day is before the first day')
    let saved = id ?? 0
    await audited(db, caller, {
      action: id ? 'contest.edit' : 'contest.create',
      get target() {
        return `contest ${saved}`
      },
      read: (tx) => contestState(tx, saved),
      write: async (tx) => {
        const [taken] = await tx
          .select({ partnerName: contests.partnerName })
          .from(contests)
          .where(and(eq(contests.code, values.code), ne(contests.id, saved)))
        if (taken) {
          throw new Error(
            `The code ${values.code} is already used by the contest of ${taken.partnerName}`,
          )
        }
        const [row] = id
          ? await tx
              .update(contests)
              .set(values)
              .where(eq(contests.id, id))
              .returning({ id: contests.id })
          : await tx.insert(contests).values(values).returning({ id: contests.id })
        if (!row) throw new Error('No such contest')
        saved = row.id
      },
    })
    return { id: saved }
  },

  /** The settled days of a contest, newest first, each with its winners; and who is disqualified. */
  async contestResults(db: Db, caller: AdminCaller, input: unknown) {
    requireAdmin(caller)
    const { contestId } = contestRef.parse(input)
    const days = await db
      .select({ day: contestDays.day })
      .from(contestDays)
      .where(eq(contestDays.contestId, contestId))
      .orderBy(desc(contestDays.day))
    const winners = await db
      .select({
        day: contestWinners.day,
        place: contestWinners.place,
        userId: contestWinners.userId,
        total: contestWinners.total,
        prize: contestWinners.prize,
        nickname: user.nickname,
        email: user.email,
      })
      .from(contestWinners)
      .innerJoin(user, eq(user.id, contestWinners.userId))
      .where(eq(contestWinners.contestId, contestId))
      .orderBy(asc(contestWinners.place))
    const disqualified = await db
      .select({
        userId: contestMembers.userId,
        reason: contestMembers.disqualifiedReason,
        nickname: user.nickname,
      })
      .from(contestMembers)
      .innerJoin(user, eq(user.id, contestMembers.userId))
      .where(and(eq(contestMembers.contestId, contestId), isNotNull(contestMembers.disqualifiedAt)))
    return {
      days: days.map((d) => ({ day: d.day, winners: winners.filter((w) => w.day === d.day) })),
      disqualified,
    }
  },

  /** Disqualifies a member with a reason; a settled place they held goes to the next in line. */
  async disqualifyMember(db: Db, caller: AdminCaller, input: unknown) {
    requireAdmin(caller)
    const data = contestDisqualify.parse(input)
    // the state read is the contest's winners and the member's mark, before and after
    const state = async (tx: Db) => {
      const winners = await tx
        .select({
          day: contestWinners.day,
          place: contestWinners.place,
          userId: contestWinners.userId,
        })
        .from(contestWinners)
        .where(eq(contestWinners.contestId, data.contestId))
        .orderBy(asc(contestWinners.day), asc(contestWinners.place))
      const [member] = await tx
        .select({ at: contestMembers.disqualifiedAt, reason: contestMembers.disqualifiedReason })
        .from(contestMembers)
        .where(
          and(eq(contestMembers.contestId, data.contestId), eq(contestMembers.userId, data.userId)),
        )
      return {
        userId: data.userId,
        winners,
        disqualifiedAt: member?.at?.toISOString() ?? null,
        reason: member?.reason ?? null,
      }
    }
    await audited(db, caller, {
      action: 'contest.disqualify',
      target: `contest ${data.contestId}`,
      read: state,
      write: async (tx) => {
        await disqualifyMember(tx, data, caller.now)
      },
    })
  },

  /** Saves the voucher or instruction for one winner and emails it to them, once per save. */
  async setWinnerPrize(db: Db, caller: AdminCaller, input: unknown) {
    requireAdmin(caller)
    const data = contestPrize.parse(input)
    const winner = (tx: Db) =>
      tx
        .select({
          day: contestWinners.day,
          place: contestWinners.place,
          prize: contestWinners.prize,
          email: user.email,
          partnerName: contests.partnerName,
          claimDays: contests.claimDays,
          code: contests.code,
        })
        .from(contestWinners)
        .innerJoin(user, eq(user.id, contestWinners.userId))
        .innerJoin(contests, eq(contests.id, contestWinners.contestId))
        .where(
          and(eq(contestWinners.contestId, data.contestId), eq(contestWinners.userId, data.userId)),
        )
    await audited(db, caller, {
      action: 'contest.prize',
      target: `contest ${data.contestId}`,
      read: async (tx) => ({
        userId: data.userId,
        prize: (await winner(tx))[0]?.prize ?? null,
      }),
      write: async (tx) => {
        const [row] = await winner(tx)
        if (!row) throw new Error('That player is not a winner of this contest')
        await tx
          .update(contestWinners)
          .set({ prize: data.prize })
          .where(
            and(
              eq(contestWinners.contestId, data.contestId),
              eq(contestWinners.userId, data.userId),
            ),
          )
      },
    })
    const [row] = await winner(db)
    if (row) {
      await mail().send({
        to: row.email,
        subject: `Your prize from ${row.partnerName}`,
        text: `You won place ${row.place} on ${row.day}.\n\nYour prize: ${data.prize}\n\nCollect it within ${row.claimDays} days. It is also on the contest page: /contest/${row.code}\n`,
      })
    }
  },

  /** Stores the partner's logo; it replaces the one before. */
  async uploadContestLogo(
    db: Db,
    caller: AdminCaller,
    input: { id: number; contentType: string; data: string },
    store: Storage = storage(),
  ) {
    requireAdmin(caller)
    const { id, contentType, data } = logoUpload.parse(input)
    const { bytes, extension } = readLogo(contentType, data)
    if (!(await contestState(db, id))) throw new Error('No such contest')

    const key = `contest-${id}-${randomUUID()}.${extension}`
    const old: { key: string | null } = { key: null }
    await store.put(key, { bytes, contentType })
    try {
      await audited(db, caller, {
        action: 'contest.logo',
        target: `contest ${id}`,
        read: (tx) => contestState(tx, id),
        write: async (tx) => {
          old.key = (await contestState(tx, id))?.logoKey ?? null
          await tx.update(contests).set({ logoKey: key }).where(eq(contests.id, id))
        },
      })
    } catch (error) {
      await store.remove(key)
      throw error
    }
    if (old.key) await store.remove(old.key)
  },
}
