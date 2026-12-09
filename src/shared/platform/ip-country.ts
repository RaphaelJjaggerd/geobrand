// The player's country by IP, as two letters (PRD §3.7). Locally it is the
// DEV_IP_COUNTRY override; 8.5 reads Cloudflare's header from `headers`.
export type IpCountry = (headers: Headers) => string | null

export const ipCountry: IpCountry = () => {
  const code = process.env.DEV_IP_COUNTRY?.toUpperCase()
  return code && /^[A-Z]{2}$/.test(code) ? code : null
}
