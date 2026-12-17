// Contests in Admin (PRD §3.15): create, edit, list, and the partner logo. Each change audited.
import { randomUUID } from 'node:crypto'

import { and, desc, eq, ne } from 'drizzle-orm'

import { contests } from '~/shared/db/schema'
import { storage, type Storage } from '~/shared/platform/storage'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { contestSave, logoUpload } from './inputs'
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
