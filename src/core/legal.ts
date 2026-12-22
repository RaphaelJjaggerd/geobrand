// The legal texts (PRD §3.12). Drafts written from what the PRD says the app does; not legal
// advice. The owner edits them on the Settings screen (card 8.2a) and approves them at launch (8.7).
// A text is plain text: a blank line starts a paragraph, a paragraph that begins with "## " is a
// heading, and {contact} stands for the contact address.

export const LEGAL_PAGES = ['privacy', 'terms', 'refunds'] as const
export type LegalPage = (typeof LEGAL_PAGES)[number]

export const CONTACT_PLACEHOLDER = '[contact address: the owner adds it before launch]'

export const DEFAULT_LEGAL_TEXTS: Record<LegalPage, string> = {
  privacy: `You can play without an account. The first time you open the game it makes a guest account for you and keeps a cookie so it knows you next time. A guest with no play for 90 days is deleted. If you came through a link that names who sent you (it has ?ref= in it), a cookie keeps that name for 30 days.

## What we keep

Your rounds, guesses and scores, your results and nickname in rooms, any answer you report, your daily use of hints and practice, and the country your connection is in (looked up from your IP address, to show us where players are from; the address itself is not stored). The name from the link you came through is kept on your account and your rounds, to count what each link brought. With an account we also keep your email address and how you signed in (Google, Facebook, a link by email, or a password).

## Who else sees it

Stripe and Paystack take card payments; they see what you give them at checkout and we keep a record of each payment, not your card. Resend sends our emails. Logo.dev serves some brand logos. Cloudflare sits in front of the site and passes on requests, and tells us the country of your connection. If ads are switched on, Google shows them and may use cookies; where the law asks for it you will be asked first.

## Deleting your account

In Your account you can delete it. Any running subscription is cancelled first. Your plays, guesses, payment records and room results stay, with your name removed (the nickname you used in a room stays on its result); your entitlements, answer reports and daily use are deleted, then your account.

## Asking us

To see or remove your data, write to {contact}.`,

  terms: `By playing you agree to these terms.

## The game

The game is for fun. Answers, locations and scores are our best effort and can be wrong; you can report an answer from the reveal card. We may change, pause or stop the game.

## Your account

Keep your sign-in safe. Do not cheat, attack the service, or pick a nickname that is rude or is someone else's name. We may ban an account that does; a banned player can still play as a guest but never appears on a leaderboard.

## Plus

Plus is a monthly or yearly subscription, or a one-off lifetime purchase. A subscription renews until you cancel; cancelling keeps Plus to the end of the period you paid for. Prices are shown before you pay. Refunds are in the Refunds page.

## Marks and data

Brand names and logos belong to their owners and are used to identify them in the game. Map and city data credits are in the footer.

## Contact

{contact}`,

  refunds: `If something went wrong with a payment, write to {contact} with the email you bought Plus with. We look at each request on its own.

A refund is made in Stripe or Paystack, whichever took the payment. When it goes through, the Plus that payment bought ends. A chargeback ends it the same way.

To stop a subscription charging again, cancel it from the Plus page; you keep Plus to the end of the period you paid for. Your payment provider may send a receipt.`,
}

export type LegalBlock = { kind: 'heading' | 'paragraph'; text: string }

/** A text as blocks, with {contact} filled in. The result is plain strings, never markup. */
export function legalBlocks(text: string, contact: string): LegalBlock[] {
  const address = contact.trim() || CONTACT_PLACEHOLDER
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) =>
      part.startsWith('## ')
        ? { kind: 'heading', text: part.slice(3).trim().replaceAll('{contact}', address) }
        : { kind: 'paragraph', text: part.replaceAll('{contact}', address) },
    )
}
