// Going live (PRD §3.15): the preview turns off and the Kenya date of that moment becomes Round 1.
// Done by a job when a condition in Settings is met, or by the "Go live now" button. Once is
// enough: a second call finds the preview already off and changes nothing.
import { and, count, eq, sql } from 'drizzle-orm'

import { dateInZone } from '~/core/dates'
import { withDefaults } from '~/core/settings'
import { adminEmails } from '~/shared/platform/admin-emails'
import { auditLog, rounds, settings, user } from '~/shared/db/schema'
import { notBanned } from '~/shared/db/not-banned'
import { clearSettingsCache } from '~/shared/db/settings'
import { appOrigin } from '~/shared/platform/origin'
import { mail } from '~/shared/platform/mail'

import { requireAdmin, type AdminCaller, type Db } from './guard.server'

export const KENYA_ZONE = 'Africa/Nairobi'

type Why = 'time' | 'signups' | 'button'

/** Accounts that count toward the sign-up condition: not guests, not banned. */
export async function countSignups(db: Db, now: Date) {
  const [row] = await db
    .select({ n: count() })
    .from(user)
    .where(and(sql`${user.isAnonymous} is not true`, notBanned(now)))
  return row!.n
}

/** Takes the site live. Returns whether it did: false when it already was. */
async function takeLive(db: Db, now: Date, adminId: string | null, why: Why) {
  const live = await db.transaction(async (tx) => {
    // locked, so two callers (the job and the button) cannot both go live
    const [found] = await tx.select().from(settings).where(eq(settings.id, 1)).for('update')
    if (!found) throw new Error('There is no settings row: run the seed')
    const before = withDefaults(found.json)
    if (!before.preview) return null
    // one lock with the nightly rounds step, so a fill never numbers from the old date
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rounds'))`)
    const round1Date = dateInZone(now, KENYA_ZONE)
    await tx
      .update(settings)
      .set({ json: { ...found.json, preview: false, round1Date } })
      .where(eq(settings.id, 1))
    await tx.update(rounds).set({ number: sql`(${rounds.date} - ${round1Date}::date) + 1` })
    await tx.insert(auditLog).values({
      adminId,
      action: 'settings.golive',
      target: 'settings',
      before: { preview: true, round1Date: before.round1Date },
      after: { preview: false, round1Date, why },
    })
    return round1Date
  })
  clearSettingsCache()
  if (live === null) return false
  const to = adminEmails()
  await Promise.all(
    to.map((address) =>
      mail().send({
        to: address,
        subject: 'GeoBrand is live',
        text: `The preview is off and Round 1 is ${live} (Kenya date). It went live ${
          why === 'button'
            ? 'from the Go live now button'
            : why === 'time'
              ? 'at the go-live time'
              : 'at the sign-up count'
        }.\n\n${appOrigin()}\n`,
      }),
    ),
  )
  return true
}

/** The job: goes live when the go-live time has come or enough accounts have signed up. */
export async function goLiveIfDue(db: Db, now: Date) {
  const [row] = await db.select().from(settings).where(eq(settings.id, 1))
  const s = withDefaults(row?.json)
  if (!s.preview) return false
  if (s.goLiveAt && Date.parse(s.goLiveAt) <= now.getTime()) return takeLive(db, now, null, 'time')
  if (s.goLiveSignups && (await countSignups(db, now)) >= s.goLiveSignups)
    return takeLive(db, now, null, 'signups')
  return false
}

export const goLiveActions = {
  /** The "Go live now" button, after its confirm step. */
  async goLiveNow(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    return takeLive(db, caller.now, caller.userId, 'button')
  },
}
