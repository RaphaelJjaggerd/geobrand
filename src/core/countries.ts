// Countries by their two letter code, the form the IP country comes in (PRD §3.15).
const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })

// two letter codes that have a name and are not a country
const NOT_COUNTRIES = new Set(['EU', 'EZ', 'QO', 'UN', 'XA', 'XB', 'ZZ'])

/** The country's English name, or null when the code is not a current country's. */
export function countryName(code: string): string | null {
  if (!/^[A-Z]{2}$/.test(code) || NOT_COUNTRIES.has(code)) return null
  // a retired code (BU for Myanmar) reads as its successor
  if (new Intl.Locale(`und-${code}`).region !== code) return null
  return names.of(code) ?? null
}
