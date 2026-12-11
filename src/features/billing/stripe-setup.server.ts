// The Stripe setup command (PRD §3.7): the product the checkout amounts hang off. Safe to
// run again. `scripts/stripe-setup.ts` reads this file, so no `~/` imports.
import { PRODUCT_ID, type StripeApi } from '../../shared/platform/stripe.ts'

/** Creates the Plus product unless it is there. Returns whether it made one. */
export async function setupStripe(stripe: StripeApi) {
  if (await stripe.findProduct(PRODUCT_ID)) return false
  await stripe.createProduct(PRODUCT_ID, 'GeoBrand Plus')
  return true
}
