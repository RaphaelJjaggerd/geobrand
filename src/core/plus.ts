// Whether a user has Plus (PRD §3.4), and the one free limit it lifts that is a rule of dates.
import { daysBetween } from './dates.ts'

/** The archive is free for rounds up to this many days old. */
export const FREE_ARCHIVE_DAYS = 7

/** An entitlement runs until `activeUntil`; null is for life. The one check anywhere. */
export const isPlus = (entitlements: readonly { activeUntil: Date | null }[], now: Date) =>
  entitlements.some(({ activeUntil }) => activeUntil === null || activeUntil > now)

/** Whether the round of `date` is too old to replay without Plus, for a player on `today`. */
export const needsPlus = (date: string, today: string) =>
  daysBetween(date, today) > FREE_ARCHIVE_DAYS
