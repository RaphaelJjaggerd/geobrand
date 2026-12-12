// Whether a user has Plus (PRD §3.4), and the one free limit it lifts that is a rule of dates.
import { daysBetween } from './dates.ts'

/** The archive is free for rounds up to this many days old. */
export const FREE_ARCHIVE_DAYS = 7

/**
 * A subscription's `activeUntil` is its paid period end plus this many days. The provider
 * charges the renewal after the period end (Stripe an hour or more, a retried card days), and
 * the player keeps Plus meanwhile. The subscription's end event, a refund or a chargeback
 * ends it sooner. A subscription cancelled to end at its period end relies on
 * `customer.subscription.deleted` to end Plus there; without that event it runs the grace out.
 */
export const RENEWAL_GRACE_DAYS = 3

/** A paid period end, with the grace. */
export const withGrace = (periodEnd: Date) =>
  new Date(periodEnd.getTime() + RENEWAL_GRACE_DAYS * 86_400_000)

/** An entitlement runs until `activeUntil`; null is for life. The one check anywhere. */
export const isPlus = (entitlements: readonly { activeUntil: Date | null }[], now: Date) =>
  entitlements.some(({ activeUntil }) => activeUntil === null || activeUntil > now)

/** Whether the round of `date` is too old to replay without Plus, for a player on `today`. */
export const needsPlus = (date: string, today: string) =>
  daysBetween(date, today) > FREE_ARCHIVE_DAYS

/** Who takes the payment (PRD §3.7). */
export type Provider = 'stripe' | 'paystack'

/** Paystack shows to players in these countries; everyone else sees Stripe. */
export const PAYSTACK_COUNTRIES = ['KE', 'NG', 'GH', 'ZA'] as const

/** The provider a player sees first, from their IP country (two letters, or null if unknown). */
export const providerFor = (country: string | null): Provider =>
  (PAYSTACK_COUNTRIES as readonly string[]).includes(country ?? '') ? 'paystack' : 'stripe'
