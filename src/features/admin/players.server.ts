// The Players screens (PRD §3.9): find an account, see what it did, ban, unban, delete.
// Entitlements and Plus by hand come with M5 and M6.
import { and, count, desc, eq, ilike, or } from 'drizzle-orm'

import { beforeAccountDelete } from '~/features/account'
import { entries, plays, reports, rounds, session, user } from '~/shared/db/schema'

import { audited, literal, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { PLAYERS_PAGE_SIZE, playersFilter, type PlayersFilter } from './inputs'

/** The most plays, and the most reports, a player's page lists. */
const LISTED = 50

const columns = {
  id: user.id,
  email: user.email,
  nickname: user.nickname,
  role: user.role,
  banned: user.banned,
  banReason: user.banReason,
  banExpires: user.banExpires,
  createdAt: user.createdAt,
}

type Row = Awaited<ReturnType<typeof find>>

const shown = ({ role, banned, banReason, banExpires, createdAt, ...row }: Row, now: Date) => {
  // a ban with an end date is over once that has passed
  const inForce = !!banned && (!banExpires || banExpires > now)
  return {
    ...row,
    admin: role === 'admin',
    banned: inForce,
    banReason: inForce ? banReason : null,
    joinedAt: createdAt.toISOString(),
  }
}

async function find(db: Db, id: string) {
  const [row] = await db.select(columns).from(user).where(eq(user.id, id))
  if (!row) throw new Error('No such player')
  return row
}

/** Refuses a user who is not there, and an admin: the owner would be locked out. */
async function mustBePlayer(db: Db, id: string) {
  if ((await find(db, id)).role === 'admin') throw new Error('An admin cannot be banned or deleted')
}

// what the audit log keeps for a delete: no email, nickname or ban reason, so that deleting an account leaves none
const banState = async (tx: Db, id: string) => {
  const [row] = await tx.select({ banned: user.banned }).from(user).where(eq(user.id, id))
  return row ? { banned: !!row.banned } : null
}

// a ban and an unban also keep the reason (owner, 2026-12-19); still no email or nickname. Kept apart from banState on purpose: delete must not log the reason. Deleting the account blanks the reason in these rows (`beforeAccountDelete`); the rows stay.
const banStateWithReason = async (tx: Db, id: string) => {
  const [row] = await tx
    .select({ banned: user.banned, banReason: user.banReason })
    .from(user)
    .where(eq(user.id, id))
  return row ? { banned: !!row.banned, banReason: row.banReason } : null
}

export const playerActions = {
  /** One page of accounts, newest first. Guests have no email or nickname to search by. */
  async players(db: Db, caller: AdminCaller, input: PlayersFilter = {}) {
    requireAdmin(caller)
    const { search, page } = playersFilter.parse(input)
    const like = search ? `%${literal(search)}%` : undefined
    const filter = and(
      eq(user.isAnonymous, false),
      like ? or(ilike(user.email, like), ilike(user.nickname, like)) : undefined,
    )
    const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(user).where(filter)
    const rows = await db
      .select(columns)
      .from(user)
      .where(filter)
      .orderBy(desc(user.createdAt), user.id)
      .limit(PLAYERS_PAGE_SIZE)
      .offset((page - 1) * PLAYERS_PAGE_SIZE)
    return {
      rows: rows.map((row) => shown(row, caller.now)),
      total,
      page,
      pageSize: PLAYERS_PAGE_SIZE,
    }
  },

  /** One user with their latest plays and reports. */
  async player(db: Db, caller: AdminCaller, input: { id: string }) {
    requireAdmin(caller)
    const row = await find(db, input.id)
    const [{ playCount } = { playCount: 0 }] = await db
      .select({ playCount: count() })
      .from(plays)
      .where(eq(plays.userId, input.id))
    const played = await db
      .select({
        id: plays.id,
        date: plays.clientDate,
        mode: plays.mode,
        roundNumber: rounds.number,
        total: plays.total,
        finishedAt: plays.finishedAt,
      })
      .from(plays)
      .leftJoin(rounds, eq(rounds.id, plays.roundId))
      .where(eq(plays.userId, input.id))
      .orderBy(desc(plays.startedAt), desc(plays.id))
      .limit(LISTED)
    const reported = await db
      .select({
        id: reports.id,
        entryId: reports.entryId,
        entry: entries.name,
        reason: reports.reason,
        note: reports.note,
        status: reports.status,
        createdAt: reports.createdAt,
      })
      .from(reports)
      .innerJoin(entries, eq(entries.id, reports.entryId))
      .where(eq(reports.userId, input.id))
      .orderBy(desc(reports.createdAt), desc(reports.id))
      .limit(LISTED)
    return {
      ...shown(row, caller.now),
      playCount,
      plays: played.map(({ finishedAt, ...play }) => ({ ...play, finished: !!finishedAt })),
      reports: reported.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    }
  },

  /** A ban signs the player out everywhere; they can still play as a guest (PRD §3.6). */
  async setPlayerBan(
    db: Db,
    caller: AdminCaller,
    input: { id: string; banned: boolean; reason?: string | null },
  ) {
    requireAdmin(caller)
    await mustBePlayer(db, input.id)
    await audited(db, caller, {
      action: input.banned ? 'player.ban' : 'player.unban',
      target: `user ${input.id}`,
      read: (tx) => banStateWithReason(tx, input.id),
      write: async (tx) => {
        await tx
          .update(user)
          .set({
            banned: input.banned,
            banReason: input.banned ? input.reason?.trim() || null : null,
            banExpires: null,
          })
          .where(eq(user.id, input.id))
        if (input.banned) await tx.delete(session).where(eq(session.userId, input.id))
      },
    })
  },

  /**
   * As when the player deletes their own account: any subscription is cancelled first,
   * and the foreign keys keep or drop what they did (PRD §3.3).
   */
  async deletePlayer(db: Db, caller: AdminCaller, input: { id: string }) {
    requireAdmin(caller)
    await mustBePlayer(db, input.id)
    await beforeAccountDelete(input.id)
    await audited(db, caller, {
      action: 'player.delete',
      target: `user ${input.id}`,
      read: (tx) => banState(tx, input.id),
      write: (tx) => tx.delete(user).where(eq(user.id, input.id)),
    })
  },
}
