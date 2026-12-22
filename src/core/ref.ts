// Promoter links (PRD §3.15): `?ref=<name>` is remembered in a cookie and saved on the account
// and its plays. Only the Admin Analytics screen shows it.

export const REF = 'ref'
export const REF_DAYS = 30

/** The name, if it is one: lower-case letters, digits and dashes, at most 32. */
export const parseRef = (value: unknown): string | null =>
  typeof value === 'string' && /^[a-z0-9-]{1,32}$/.test(value) ? value : null

/** The ref a request's `cookie` header carries. */
export const cookieRef = (header: string | null | undefined) =>
  parseRef(header?.match(/(?:^|;\s*)ref=([^;]*)/)?.[1])

/** The ref in an address's query. */
export const urlRef = (url: string) => parseRef(new URL(url).searchParams.get(REF))
