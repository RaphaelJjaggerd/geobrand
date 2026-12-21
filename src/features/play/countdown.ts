// Time to the player's next local midnight, when their round flips (PRD §3.4).
const two = (n: number) => String(n).padStart(2, '0')

export function untilNextRound(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const seconds = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000))
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`
}

/**
 * Time left to the go-live instant as "3 days 4 h 12 min" (PRD §3.15), or null when less than a
 * minute is left or the instant has passed: the landing page then shows no countdown.
 */
export function untilGoLive(goLiveAt: string, now = new Date()) {
  const minutes = Math.floor((Date.parse(goLiveAt) - now.getTime()) / 60_000)
  if (!(minutes >= 1)) return null
  const days = Math.floor(minutes / 1440)
  const parts = []
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`)
  if (days > 0 || minutes >= 60) parts.push(`${Math.floor(minutes / 60) % 24} h`)
  parts.push(`${minutes % 60} min`)
  return parts.join(' ')
}

/** An ISO date as "Sat 5 Dec"; the date is a calendar day, so no time zone applies. */
export const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

/** The calendar day of an instant in Kenya, as "1 January 2027": go-live is set in Kenya time. */
export const kenyaDate = (instant: string) =>
  new Date(instant).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Nairobi',
  })
