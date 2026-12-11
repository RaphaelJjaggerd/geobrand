// The settings the owner can change (PRD §3.9) and what each is until they do.
// Prices join in M5 (D25).
import { z } from 'zod'

/** The currencies with an exchange rate to US dollars (§3.3): the Paystack countries' own. */
export const CURRENCIES = ['KES', 'NGN', 'GHS', 'ZAR'] as const

const whole = (min: number, max: number) => {
  const error = `Enter a whole number from ${min} to ${max}`
  return z.int(error).min(min, error).max(max, error)
}
const rate = z.number('Enter a number above 0').positive('Enter a number above 0').optional()

export const settingsValues = z
  .object({
    timerSeconds: whole(10, 120),
    /** Rewarded ad hints a day (M8). */
    adHintsPerDay: whole(0, 100),
    /** Free practice rounds a day. */
    practicePerDay: whole(0, 100),
    reportsPerDay: whole(0, 100),
    roomSizeFree: whole(2, 50),
    roomSizePlus: whole(2, 50),
    flags: z.object({
      ads: z.boolean(),
      rooms: z.boolean(),
      paystack: z.boolean(),
      logos: z.boolean(),
      facebook: z.boolean(),
    }),
    /** US dollars for one unit of the currency. One left out is not set yet. */
    exchangeRates: z.object({ KES: rate, NGN: rate, GHS: rate, ZAR: rate }),
  })
  .refine((s) => s.roomSizeFree <= s.roomSizePlus, {
    message: 'A free room cannot be bigger than a Plus room',
    path: ['roomSizeFree'],
  })

export type Settings = z.infer<typeof settingsValues>

export const DEFAULT_SETTINGS: Settings = {
  timerSeconds: 30,
  adHintsPerDay: 3,
  practicePerDay: 3,
  reportsPerDay: 10,
  roomSizeFree: 4,
  roomSizePlus: 12,
  flags: { ads: false, rooms: false, paystack: false, logos: true, facebook: false },
  exchangeRates: {},
}

/** What the settings row holds: any of the values. */
export type StoredSettings = Partial<Omit<Settings, 'flags'>> & {
  flags?: Partial<Settings['flags']>
}

/** The stored values, with the default for each one left out. */
export function withDefaults(stored: StoredSettings = {}): Settings {
  const value = <K extends keyof Settings>(key: K) =>
    (stored[key] ?? DEFAULT_SETTINGS[key]) as Settings[K]
  return {
    timerSeconds: value('timerSeconds'),
    adHintsPerDay: value('adHintsPerDay'),
    practicePerDay: value('practicePerDay'),
    reportsPerDay: value('reportsPerDay'),
    roomSizeFree: value('roomSizeFree'),
    roomSizePlus: value('roomSizePlus'),
    flags: { ...DEFAULT_SETTINGS.flags, ...stored.flags },
    exchangeRates: value('exchangeRates'),
  }
}
