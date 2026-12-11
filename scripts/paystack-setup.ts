// Creates the Paystack plans for the subscription prices in settings, in the account
// PAYSTACK_SECRET_KEY points at. Run again freely; run again after a price change.
import postgres from 'postgres'

import { withDefaults } from '../src/core/settings.ts'
import { setupPaystack } from '../src/features/billing/paystack-setup.server.ts'
import { hasPaystackKey, paystackApi } from '../src/shared/platform/paystack.ts'
import { databaseUrl } from '../src/shared/db/url.ts'

if (!hasPaystackKey()) {
  console.error('Set PAYSTACK_SECRET_KEY first.')
  process.exit(1)
}
const client = postgres(databaseUrl(), { connect_timeout: 5 })
const [row] = await client<{ json: Parameters<typeof withDefaults>[0] }[]>`
  select json from settings where id = 1`
await client.end()
console.log(`Made ${await setupPaystack(paystackApi(), withDefaults(row?.json).prices)} plans.`)
