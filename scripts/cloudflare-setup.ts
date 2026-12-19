// Points the domain at the server and sets Cloudflare's cache rules and settings (card 10.1).
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID; run again freely.
//   pnpm cloudflare:setup geobrand.gg 187.78.177.184
import { cloudflareApi, setupCloudflare } from '../src/shared/platform/cloudflare.ts'
import { secret } from '../src/shared/platform/secrets.ts'

const [domain, ip] = process.argv.slice(2)
const token = secret('CLOUDFLARE_API_TOKEN')
const zone = secret('CLOUDFLARE_ZONE_ID')
if (!domain || !ip || !token || !zone) {
  console.error(
    'Usage: pnpm cloudflare:setup <domain> <server ip>, with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID set.',
  )
  process.exit(1)
}
await setupCloudflare(cloudflareApi(token, zone), domain, ip)
console.log(`Set up ${domain}, www.${domain} and rooms.${domain}.`)
