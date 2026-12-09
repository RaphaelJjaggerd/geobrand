// The player's own date as YYYY-MM-DD, and their time zone.
export function localDate(d = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
