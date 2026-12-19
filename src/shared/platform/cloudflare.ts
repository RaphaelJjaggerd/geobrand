// Cloudflare in front of the site (PRD §3.13, card 10.1): the cache rules and the zone
// settings the edge needs. `scripts/cloudflare-setup.ts` applies them; run it again freely.
export const CACHED_PREFIXES = ['/assets/', '/map/']

const cachedPath = CACHED_PREFIXES.map((p) => `starts_with(http.request.uri.path, "${p}")`).join(
  ' or ',
)

// Built assets and the map carry a hash in their name and the app sends them with a year's
// max-age; Cloudflare caches them and obeys that header. Everything else (pages, server
// functions, the API, admin, the rooms WebSocket) is never cached.
export const cacheRules = () => [
  {
    description: 'Hashed assets and the map: cache, obey the origin',
    expression: cachedPath,
    action: 'set_cache_settings',
    action_parameters: {
      cache: true,
      edge_ttl: { mode: 'respect_origin' },
      browser_ttl: { mode: 'respect_origin' },
    },
  },
  {
    description: 'Everything else: never cached',
    expression: `not (${cachedPath})`,
    action: 'set_cache_settings',
    action_parameters: { cache: false },
  },
]

export const zoneSettings = { websockets: 'on', always_use_https: 'on', ssl: 'full' } as const

type Call = (method: string, path: string, body?: unknown) => Promise<{ result: unknown }>

export const cloudflareApi =
  (token: string, zone: string): Call =>
  async (method, path, body) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
    const json = (await response.json()) as { success: boolean; errors: unknown[]; result: unknown }
    if (!json.success)
      throw new Error(`Cloudflare ${method} ${path}: ${JSON.stringify(json.errors)}`)
    return json
  }

type Record = { id: string; type: string; name: string; content: string; proxied: boolean }

// One proxied A record per name, made or corrected.
export const setRecord = async (api: Call, name: string, ip: string) => {
  const found = (await api('GET', `/dns_records?name=${encodeURIComponent(name)}`))
    .result as Record[]
  const want = { type: 'A', name, content: ip, proxied: true, ttl: 1 }
  const old = found.find((r) => r.type === 'A')
  if (!old) return void (await api('POST', '/dns_records', want))
  if (old.content !== ip || !old.proxied) await api('PUT', `/dns_records/${old.id}`, want)
}

export const setupCloudflare = async (api: Call, domain: string, ip: string) => {
  for (const name of [domain, `www.${domain}`, `rooms.${domain}`]) await setRecord(api, name, ip)
  for (const [id, value] of Object.entries(zoneSettings)) {
    await api('PATCH', `/settings/${id}`, { value })
  }
  await api('PUT', '/rulesets/phases/http_request_cache_settings/entrypoint', {
    rules: cacheRules(),
  })
}
