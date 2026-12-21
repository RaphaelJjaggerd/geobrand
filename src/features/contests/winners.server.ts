// Settling contest winners (PRD §3.15, §3.10) and passing a place on when a winner is
// disqualified. The job is bundled by Nitro, so no `~/` imports. Server only.
import { and, asc, eq, isNull } from 'drizzle-orm'

import { addDays, dateInZone } from '../../core/dates.ts'
import { capitalZone } from '../../core/country-zones.ts'
import { contestDays, contestMembers, contestWinners, contests } from '../../shared/db/schema.ts'
import { rankedDay, type Db } from './ranking.server.ts'

type Contest = typeof contests.$inferSelect

/**
 * Fills the open places of one day from the ranking: best first, skipping disqualified players
 * (the ranking leaves them off) and anyone who has already won this contest.
 */
async function fillDay(db: Db, row: Contest, day: string, now: Date) {
  const taken = await db
    .select({ place: contestWinners.place })
    .from(contestWinners)
    .where(and(eq(contestWinners.contestId, row.id), eq(contestWinners.day, day)))
  const free = [...Array(row.winnersPerDay).keys()]
    .map((i) => i + 1)
    .filter((place) => !taken.some((t) => t.place === place))
  if (free.length === 0) return

  const won = new Set(
    (
      await db
        .select({ userId: contestWinners.userId })
        .from(contestWinners)
        .where(eq(contestWinners.contestId, row.id))
    ).map((w) => w.userId),
  )
  const next = (await rankedDay(db, row, day, now)).flatMap((r) =>
    r.userId && !won.has(r.userId) ? [{ userId: r.userId, total: r.total }] : [],
  )
  for (const [i, place] of free.entries()) {
    const winner = next[i]
    if (!winner) break
    await db
      .insert(contestWinners)
      .values({ contestId: row.id, day, place, userId: winner.userId, total: winner.total })
  }
}

/**
 * Settles every contest day that has ended in its country and is not yet settled, oldest first.
 * A settled day is recorded even when nobody played, so a re-run settles nothing twice.
 * Returns how many days it settled.
 */
export async function settleContests(db: Db, now: Date) {
  let settled = 0
  const rows = await db.select().from(contests).orderBy(asc(contests.id))
  for (const row of rows) {
    const today = dateInZone(now, capitalZone(row.country))
    for (let day = row.firstDay; day < today && day <= row.lastDay; day = addDays(day, 1)) {
      await db.transaction(async (tx) => {
        const [marked] = await tx
          .insert(contestDays)
          .values({ contestId: row.id, day })
          .onConflictDoNothing()
          .returning({ id: contestDays.id })
        if (!marked) return
        await fillDay(tx, row, day, now)
        settled += 1
      })
    }
  }
  return settled
}

/**
 * Disqualifies a member with a reason. Each place the player won is taken from them and passed to
 * the next in line on that day. Returns the days that changed. Throws for a non-member.
 */
export async function disqualifyMember(
  db: Db,
  input: { contestId: number; userId: string; reason: string },
  now: Date,
) {
  const [row] = await db.select().from(contests).where(eq(contests.id, input.contestId))
  if (!row) throw new Error('No such challenge')
  const [member] = await db
    .update(contestMembers)
    .set({ disqualifiedAt: now, disqualifiedReason: input.reason })
    .where(
      and(
        eq(contestMembers.contestId, input.contestId),
        eq(contestMembers.userId, input.userId),
        isNull(contestMembers.disqualifiedAt),
      ),
    )
    .returning({ id: contestMembers.id })
  if (!member) throw new Error('That player is not in this challenge, or is already disqualified')

  const lost = await db
    .delete(contestWinners)
    .where(
      and(eq(contestWinners.contestId, input.contestId), eq(contestWinners.userId, input.userId)),
    )
    .returning({ day: contestWinners.day })
  for (const { day } of lost) await fillDay(db, row, day, now)
  return lost.map((l) => l.day)
}
