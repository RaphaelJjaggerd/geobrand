// The player's country by IP, as two letters (PRD §3.7, §3.13). Locally it is
// the DEV_IP_COUNTRY override; behind Cloudflare it is the CF-IPCountry header.
// Cloudflare sends XX for an unknown country and T1 for Tor: neither is a country.
export type IpCountry = (headers: Headers) => string | null

const TWO_LETTERS = /^[A-Z]{2}$/

const country = (value: string | null | undefined): string | null => {
  const code = value?.trim().toUpperCase()
  return code && code !== 'XX' && TWO_LETTERS.test(code) ? code : null
}

export const ipCountry: IpCountry = (headers) =>
  country(process.env.DEV_IP_COUNTRY) ?? country(headers.get('cf-ipcountry'))
