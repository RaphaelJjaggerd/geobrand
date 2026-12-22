// Calendar dates as ISO strings, YYYY-MM-DD (PRD §3.4).
const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function isIsoDate(s: string) {
  const ms = Date.parse(s)
  // the round trip refuses other formats and days such as 30 February
  return !Number.isNaN(ms) && utcDay(ms) === s
}

export const addDays = (date: string, days: number) => utcDay(Date.parse(date) + days * DAY_MS)

export const daysBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / DAY_MS

/** Whether `date` is today somewhere on Earth, from UTC−12 to UTC+14. */
export function isLocalDate(date: string, now: Date) {
  const earliest = utcDay(now.getTime() - 12 * HOUR_MS)
  const latest = utcDay(now.getTime() + 14 * HOUR_MS)
  return isIsoDate(date) && date >= earliest && date <= latest
}

/** Whether `date` has ended everywhere on Earth, UTC−12 being the last place. */
export const isPastEverywhere = (date: string, now: Date) =>
  date < utcDay(now.getTime() - 12 * HOUR_MS)

/** The calendar date at `instant` in an IANA time zone. */
export const dateInZone = (instant: Date, zone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant)

/** A calendar date as "1 January 2027". */
export const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** Whether `date` is over in the zone: its midnight has passed there. */
export const isPastIn = (date: string, zone: string, now: Date) => date < dateInZone(now, zone)
