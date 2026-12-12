// The legal texts (PRD §3.12). Drafts written from what the PRD says the app does; the owner
// approves them (card 8.2). The contact line is a placeholder until the owner has an address.
import type { ReactNode } from 'react'

export type LegalDoc = { title: string; body: ReactNode }

const CONTACT = '[contact address: the owner adds it before launch]'

export const privacy: LegalDoc = {
  title: 'Privacy',
  body: (
    <>
      <p>
        You can play without an account. The first time you open the game it makes a guest account
        for you and keeps a cookie so it knows you next time. A guest with no play for 90 days is
        deleted.
      </p>
      <h2>What we keep</h2>
      <p>
        Your rounds, guesses and scores, your results and nickname in rooms, any answer you report,
        your daily use of hints and practice, and the country your connection is in (looked up from
        your IP address, to show us where players are from; the address itself is not stored). With
        an account we also keep your email address and how you signed in (Google, Facebook, a link
        by email, or a password).
      </p>
      <h2>Who else sees it</h2>
      <p>
        Stripe and Paystack take card payments; they see what you give them at checkout and we keep
        a record of each payment, not your card. Resend sends our emails. Logo.dev serves some brand
        logos. Cloudflare sits in front of the site and passes on requests, and tells us the country
        of your connection. Sentry receives error reports. If ads are switched on, Google shows them
        and may use cookies; where the law asks for it you will be asked first.
      </p>
      <h2>Deleting your account</h2>
      <p>
        In Your account you can delete it. Any running subscription is cancelled first. Your plays,
        guesses, payment records and room results stay, with your name removed (the nickname you
        used in a room stays on its result); your entitlements, answer reports and daily use are
        deleted, then your account.
      </p>
      <h2>Asking us</h2>
      <p>To see or remove your data, write to {CONTACT}.</p>
    </>
  ),
}

export const terms: LegalDoc = {
  title: 'Terms',
  body: (
    <>
      <p>By playing you agree to these terms.</p>
      <h2>The game</h2>
      <p>
        The game is for fun. Answers, locations and scores are our best effort and can be wrong; you
        can report an answer from the reveal card. We may change, pause or stop the game.
      </p>
      <h2>Your account</h2>
      <p>
        Keep your sign-in safe. Do not cheat, attack the service, or pick a nickname that is rude or
        is someone else&rsquo;s name. We may ban an account that does; a banned player can still
        play as a guest but never appears on a leaderboard.
      </p>
      <h2>Plus</h2>
      <p>
        Plus is a monthly or yearly subscription, or a one-off lifetime purchase. A subscription
        renews until you cancel; cancelling keeps Plus to the end of the period you paid for. Prices
        are shown before you pay. Refunds are in the Refunds page.
      </p>
      <h2>Marks and data</h2>
      <p>
        Brand names and logos belong to their owners and are used to identify them in the game. Map
        and city data credits are on the home screen.
      </p>
      <h2>Contact</h2>
      <p>{CONTACT}</p>
    </>
  ),
}

export const refunds: LegalDoc = {
  title: 'Refunds',
  body: (
    <>
      <p>
        If something went wrong with a payment, write to {CONTACT} with the email you bought Plus
        with. We look at each request on its own.
      </p>
      <p>
        A refund is made in Stripe or Paystack, whichever took the payment. When it goes through,
        the Plus that payment bought ends. A chargeback ends it the same way.
      </p>
      <p>
        To stop a subscription charging again, cancel it from the Plus page; you keep Plus to the
        end of the period you paid for. Your payment provider may send a receipt.
      </p>
    </>
  ),
}
