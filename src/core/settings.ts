// The settings the owner can change (PRD §3.9) and what each is until they do.
import { z } from 'zod'

import { isIsoDate } from './dates'
import { LEGAL_PAGES, type LegalPage } from './legal'

/** The currencies with an exchange rate to US dollars (§3.3): the Paystack countries' own. */
export const CURRENCIES = ['KES', 'NGN', 'GHS', 'ZAR'] as const

const whole = (min: number, max: number) => {
  const error = `Enter a whole number from ${min} to ${max}`
  return z.int(error).min(min, error).max(max, error)
}
/** The plans with a price (PRD §3.7). The M-Pesa passes are Kenya's, in KES. */
export const PLANS = ['monthly', 'yearly', 'lifetime', 'pass30', 'pass365'] as const
export type Plan = (typeof PLANS)[number]
/** The currencies a price can be set in: US dollars for Stripe, and the Paystack ones. */
export const PRICE_CURRENCIES = ['USD', ...CURRENCIES] as const
export type PriceCurrency = (typeof PRICE_CURRENCIES)[number]

// an amount in the currency's smallest unit (cents); one left out is not set
const amount = z
  .int('Enter a whole number')
  .positive('Enter a number above 0')
  .max(100_000_000, 'That is too much')
  .optional()
const planPrices = z.object(
  Object.fromEntries(PRICE_CURRENCIES.map((code) => [code, amount])) as Record<
    PriceCurrency,
    typeof amount
  >,
)

// a legal text or the contact address; an empty text means the draft is shown (core/legal.ts)
const legalText = z.string().max(30_000, 'That is too long (30,000 characters at most)')
const legalSettings = z.object({
  contact: legalText.max(300, 'That is too long (300 characters at most)'),
  ...(Object.fromEntries(LEGAL_PAGES.map((page) => [page, legalText])) as Record<
    LegalPage,
    typeof legalText
  >),
})

const rate = z.number('Enter a number above 0').positive('Enter a number above 0').optional()

export const settingsValues = z
  .object({
    /** The day that is Round 1: each day's round number counts from it (OQ14). */
    round1Date: z.string().refine(isIsoDate, 'Enter a date'),
    timerSeconds: whole(10, 120),
    /** Rewarded ad hints a day (M8). */
    adHintsPerDay: whole(0, 100),
    /** Free practice rounds a day. */
    practicePerDay: whole(0, 100),
    reportsPerDay: whole(0, 100),
    /** While on, playing needs an account, and Plus checkout and ads are off (PRD §3.15). */
    preview: z.boolean(),
    /** When the site goes live: an instant (ISO, UTC), set in Kenya time. Either this or the count. */
    goLiveAt: z
      .string()
      .refine((s) => !Number.isNaN(Date.parse(s)), 'Enter a date and time')
      .optional(),
    /** Accounts (not guests, not banned) at which the site goes live. */
    goLiveSignups: whole(1, 1_000_000).optional(),
    roomSizeFree: whole(2, 50),
    roomSizePlus: whole(2, 50),
    /** The legal pages' texts and the contact address (PRD §3.12, card 8.2a). */
    legal: legalSettings,
    flags: z.object({
      ads: z.boolean(),
      rooms: z.boolean(),
      paystack: z.boolean(),
      logos: z.boolean(),
      facebook: z.boolean(),
    }),
    /** US dollars for one unit of the currency. One left out is not set yet. */
    exchangeRates: z.object({ KES: rate, NGN: rate, GHS: rate, ZAR: rate }),
    /** What each plan costs in each currency, in its smallest unit (D25). */
    prices: z.object(
      Object.fromEntries(PLANS.map((plan) => [plan, planPrices])) as Record<
        Plan,
        typeof planPrices
      >,
    ),
  })
  .refine((s) => s.roomSizeFree <= s.roomSizePlus, {
    message: 'A free room cannot be bigger than a Plus room',
    path: ['roomSizeFree'],
  })

export type Settings = z.infer<typeof settingsValues>

export const DEFAULT_SETTINGS: Settings = {
  // the seed always writes the real one; this only fills a row that lacks it
  round1Date: '2026-01-01',
  timerSeconds: 30,
  adHintsPerDay: 3,
  practicePerDay: 3,
  reportsPerDay: 10,
  // on until launch (PRD §3.15): a row that says nothing is in preview
  preview: true,
  roomSizeFree: 4,
  roomSizePlus: 12,
  legal: { contact: '', privacy: '', terms: '', refunds: '' },
  flags: { ads: false, rooms: false, paystack: false, logos: true, facebook: false },
  exchangeRates: {},
  // the spec's prices (§3.7); the M-Pesa passes stay hidden until the owner sets them
  prices: {
    monthly: { USD: 299 },
    yearly: { USD: 2400 },
    lifetime: { USD: 5000 },
    pass30: {},
    pass365: {},
  },
}

/** What the settings row holds: any of the values. */
export type StoredSettings = Partial<Omit<Settings, 'flags' | 'legal'>> & {
  flags?: Partial<Settings['flags']>
  legal?: Partial<Settings['legal']>
}

/** The stored values, with the default for each one left out. */
export function withDefaults(stored: StoredSettings = {}): Settings {
  const value = <K extends keyof Settings>(key: K) =>
    (stored[key] ?? DEFAULT_SETTINGS[key]) as Settings[K]
  return {
    round1Date: value('round1Date'),
    timerSeconds: value('timerSeconds'),
    adHintsPerDay: value('adHintsPerDay'),
    practicePerDay: value('practicePerDay'),
    reportsPerDay: value('reportsPerDay'),
    preview: value('preview'),
    goLiveAt: stored.goLiveAt,
    goLiveSignups: stored.goLiveSignups,
    roomSizeFree: value('roomSizeFree'),
    roomSizePlus: value('roomSizePlus'),
    legal: { ...DEFAULT_SETTINGS.legal, ...stored.legal },
    flags: { ...DEFAULT_SETTINGS.flags, ...stored.flags },
    exchangeRates: value('exchangeRates'),
    prices: value('prices'),
  }
}

/** Whether ad hints are offered: the ads flag, and never during the preview. */
export const adsRunning = (settings: Settings) => settings.flags.ads && !settings.preview
