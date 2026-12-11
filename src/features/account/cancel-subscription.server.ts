/**
 * Cancels a running Stripe or Paystack subscription before its account is deleted (PRD
 * §3.6). A stub until M6: nobody can have one yet. Throwing here keeps the account.
 */
export const cancelSubscription: (userId: string) => Promise<void> = async () => {}
