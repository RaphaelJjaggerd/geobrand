// The launch email (PRD §3.15): going live puts everyone on the waitlist in a queue, and a job
// sends it in list order, a few a day.
import { and, count, eq, gt, isNull, lte, or, sql } from 'drizzle-orm'

import { onTheList } from '~/shared/db/on-the-list'
import { launchMails, user } from '~/shared/db/schema'
import { mail } from '~/shared/platform/mail'
import { appOrigin } from '~/shared/platform/origin'

import type { Db } from './guard.server'

/** Resend's free plan sends 100 a day; the other 30 stay for sign-in links. */
const A_DAY = 70
const DAY = 24 * 60 * 60 * 1000
/** A refused message waits this long, so the ones behind it get their turn. */
const RETRY_AFTER = 60 * 60 * 1000

/** Everyone on the list now, once each: an account already queued keeps its row. */
export async function queueLaunchMails(db: Db, now: Date) {
  await db
    .insert(launchMails)
    .select(
      db
        .select({
          userId: user.id,
          sentAt: sql`null::timestamptz`.as('sent_at'),
          failedAt: sql`null::timestamptz`.as('failed_at'),
        })
        .from(user)
        .where(onTheList(now)),
    )
    .onConflictDoNothing()
}

/**
 * Takes the next account and marks it sent before its message goes, so a restart cannot send
 * it again. Null when the day's share is used or nobody is waiting.
 */
function claim(db: Db, now: Date) {
  return db.transaction(async (tx) => {
    // one claim at a time, so two runs cannot both take the last place of the day
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('launch-mail'))`)
    // any 24 hours, not a calendar day, whatever Resend counts by
    const [recent] = await tx
      .select({ n: count() })
      .from(launchMails)
      .where(gt(launchMails.sentAt, new Date(now.getTime() - DAY)))
    if (recent!.n >= A_DAY) return null
    const retry = new Date(now.getTime() - RETRY_AFTER)
    const [next] = await tx
      .select({ userId: user.id, email: user.email })
      .from(launchMails)
      .innerJoin(user, eq(user.id, launchMails.userId))
      .where(
        and(
          isNull(launchMails.sentAt),
          or(isNull(launchMails.failedAt), lte(launchMails.failedAt, retry)),
          onTheList(now),
        ),
      )
      .orderBy(user.createdAt, user.id)
      .limit(1)
    if (!next) return null
    await tx.update(launchMails).set({ sentAt: now }).where(eq(launchMails.userId, next.userId))
    return next
  })
}

/**
 * Sends what today still allows and returns how many went. It stops at the first message that
 * cannot be sent (Resend may be down or out of quota). `pause` keeps under Resend's rate limit.
 */
export async function sendLaunchMails(db: Db, now: Date, pause = 600) {
  let sent = 0
  for (let next = await claim(db, now); next; next = await claim(db, now)) {
    try {
      await mail().send({
        to: next.email,
        subject: 'GeoBrand is live',
        text: `GeoBrand is live and today's round is ready:\n\n${appOrigin()}\n\nYou get this email once because you joined the waitlist.\n`,
        idempotencyKey: `launch-${next.userId}`,
      })
    } catch (error) {
      await db
        .update(launchMails)
        .set({ sentAt: null, failedAt: now })
        .where(eq(launchMails.userId, next.userId))
      console.error(`launch mail: stopped after ${sent}:`, (error as Error).message)
      break
    }
    sent++
    await new Promise((done) => setTimeout(done, pause))
  }
  return sent
}
