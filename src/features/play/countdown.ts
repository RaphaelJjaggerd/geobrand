// Time to the player's next local midnight, when their round flips (PRD §3.4).
const two = (n: number) => String(n).padStart(2, '0')

export function untilNextRound(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const seconds = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000))
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`
}

/** An ISO date as "Sat 5 Dec"; the date is a calendar day, so no time zone applies. */
export const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
