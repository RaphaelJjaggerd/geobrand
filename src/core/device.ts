// The kind of device a play came from, read from the browser's user-agent (PRD §3.9 Analytics).
export const DEVICES = ['phone', 'tablet', 'desktop'] as const
export type Device = (typeof DEVICES)[number]

/** Null when the browser sent no user-agent. A rough read: tablets first, then phones, else desktop. */
export function deviceOf(userAgent: string | null | undefined): Device | null {
  if (!userAgent) return null
  if (/iPad|Tablet|PlayBook|Silk/i.test(userAgent)) return 'tablet'
  // an Android without "Mobile" is a tablet
  if (/Android/i.test(userAgent)) return /Mobile/i.test(userAgent) ? 'phone' : 'tablet'
  if (/iPhone|iPod|Mobile|Windows Phone|BlackBerry|Opera Mini/i.test(userAgent)) return 'phone'
  return 'desktop'
}
