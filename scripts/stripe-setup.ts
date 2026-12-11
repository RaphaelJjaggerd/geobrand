// Creates the Stripe product in the account STRIPE_SECRET_KEY points at. Run again freely.
import { setupStripe } from '../src/features/billing/stripe-setup.server.ts'
import { hasStripeKey, stripeApi } from '../src/features/billing/stripe.ts'

if (!hasStripeKey()) {
  console.error('Set STRIPE_SECRET_KEY first.')
  process.exit(1)
}
console.log((await setupStripe(stripeApi())) ? 'Created the Plus product.' : 'Already set up.')
