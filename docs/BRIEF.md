# Brief: GeoBrand (working title)

## Concept
A daily web game: each day every player pins the same five brands and
athletes on a globe by country and region. v1 is the whole product: daily
round, archive, practice, accounts, Plus (Stripe and Paystack), rooms with
friends, rewarded-ad hints and a super-admin.

## Inputs
- Tech spec: `docs/reference/made-in-prototype/made-in-tech-spec.md` (v3).
- Prototype: `docs/reference/made-in-prototype/` (plain HTML/CSS/JS, Sticker map look).
- Factcheck: `docs/reference/made-in-prototype/factcheck.mjs` (same file as `data/pipeline/factcheck.mjs`).

## Settled
- Scope: everything in the spec is v1. Milestone order M1 to M8 is kept.
- Authority: the spec decides stack, data model, server functions, rules, admin and milestone order. The prototype decides look (Sticker map), player flow, globe behaviour and data. Where they disagree on look or feel, the prototype wins.
- Stack: as spec section 1 (TanStack Start node-server, Postgres + postgres-js, Drizzle, pg-boss, Better Auth, Stripe, Paystack, Resend, Tailwind v4, Sentry), except hosting.
- Hosting: not decided. Everything builds and runs locally: Postgres and the rooms service in `docker-compose.yml`, the app with `pnpm dev`. A production Dockerfile for the app lands in M1 so it can ship to any host. All Dokploy, Cloudflare and backup work moves to M8.
- Layout: feature first as spec section 2. Game rules live in `src/core` with no framework imports.
- Data model: spec section 4, unless a real problem is found; problems are listed, not silently changed.
- Globe: port `src/geo.js` and `src/map-view.js` as one typed, framework-free module in `src/shared/geo` plus a small React wrapper. Port, do not redesign.
- Data: `entries.json` seeds the database once; `borders.topojson` is the map source; the pipeline is kept for the first import only.
- Process: potato-eng, tier full. No app code before the PRD is reviewed.
- Leaving a daily round (Q1): a started daily round is resumed, never restarted. An entry whose 30 s ran out while away scores 0. The quit sheet says so.
- Two right answers (Q2): the pin is scored against each right answer and the best points win; a tie goes to the shorter distance (the prototype rule). The repo's spec section 5 still says "the closer one" and is out of date on this.
- Entry kind (Q3): `kind` is `brand|athlete`. A new `label` column holds the descriptor the play card shows ("Soft drinks"; the sport for athletes). `sport` and `isPerson` are dropped. (Replaces an earlier partial answer that made everything a brand.)
- Sign-in (Q4): magic link plus Google, no passwords. In dev the magic link is logged to the console, so Resend is not needed until M4. (Replaces an earlier partial answer that listed Facebook and passwords.)
- Map regions (Q5): regions for every country, built from `borders.topojson`; each entry's region is assigned with the same hit test the server scores with. Condition: measure the gzipped map. If it is much bigger than today's (254 KB gzipped for 101 countries' regions), ship countries in the main file and load a country's regions when the player zooms in or the reveal needs them. The server always uses the full file.
- Ad hint clock (Q6): nothing pauses the clock. A verified ad hint restarts that entry's 30 s and caps it at 500. Lands in M8.
- Pool runs dry (Q7): auto-fill falls back to the longest-unused entry of that tier and flags the day in the admin Rounds calendar.
- Leaderboards (Q8): today only in v1.
- Home globe stickers (Q9): the server sends a sticker set (name and position only) that excludes yesterday's, today's and tomorrow's rounds, because players in other time zones are on a different day.
- Files (Q10): a storage interface with local disk now and R2 in M8. CSV import parses the upload directly.
- Process update: after these answers the owner asked for the PRD and then `docs/TASKS.md` in one go.
- Deferred to the PRD's open questions (cannot be settled now): the final name; logos at launch; Paystack's current recurring-payment rules (before M6); rooms inside Start or as a separate service (Nitro WebSocket check, before M7); Ad Manager approval timing (ads flag stays off until then).
- PRD open questions (2026-12-07): all recommendations in PRD §9.3 accepted except three. Logos (OQ2): logos at launch, "whichever way possible": owner upload, else logo.dev by website domain, else initials. Prices (OQ17): admin settings, not code. M-Pesa (OQ11): Kenya only. OQ3 and OQ4 wait on cards 6.1 and 7.1.
- Sign-in widened (2026-12-07, at task review): email and password (sign up, forgot, reset, change) and Facebook behind a flag that is off by default are added to Google and magic link. Replaces the "no passwords, no Facebook" part of Q4. Per-entry "hide logo" switch in the admin. Athletes keep initials, no photos (confirmed).
- Social sign-in keys deferred (2026-12-11): Google and Facebook are built on Better Auth with the providers stubbed; real keys and the choice between Clerk and Better Auth are decided before launch (OQ18, card 8.7).
- Payment and email keys deferred (2026-12-11): Stripe, Paystack and Resend are built against stubs; real test keys and the real purchase and email checks move to the launch checklist (8.7).

- OQ3 Paystack (2026-12-12): account registered in Kenya, charges KES and USD only; Paystack plans shown only in a currency with a price set.

- M-Pesa passes (2026-12-12): parked until after launch; card 6.5 parked, 6.6 builds the provider choice without them.

- OQ4 rooms (2026-12-12): a separate rooms service in Compose, not inside the app.
- R2 (2026-12-13): no bucket or keys until launch; 8.3 builds the R2 side against a local S3-compatible stand-in, the real bucket goes on the launch checklist (8.7).
- Legal texts (2026-12-13): approval and the contact address move to launch (8.7); the texts and contact address become editable on the Admin Settings screen (8.2a). The owner wants to see the core game in dev first.
- Loose ends (2026-12-13): cancelling Leave keeps a running ad; ads turned off mid-ad still give the hint; Kenya stays automatic (KES once all three KES prices are set, else USD). Polish cards 8.3a to 8.3c before the deploy; 8.4 gated on the host only.
- Pre-launch access (2026-12-16): before the public launch the site is in early access: an account is needed to play, and the landing page shows the running contests.
- Contest scoring: each day stands alone. A contest's board is that day's daily round among the contest's members; nothing is added up across days, so a player who joins on day 50 competes on equal terms.
- Contest winners: the top 1 or top 2 on a day's board, set per contest by the owner to match what the partner offers.
- Several contests: a player can join any number; all of them use the daily round; a player can win in more than one.
- Contest eligibility: one account per person with a verified email; one place per contest; the admin can disqualify a player from a contest with a reason; the owner checks a winner before the prize (e.g. the name matches their ID at collection); no SMS checks.
- Contest location: each contest has a country and a city label; only players whose connection is in that country can join; prizes are collected in person.
- Prize delivery: the admin enters a voucher code or instruction per winner; the winner sees it on the contest page and gets it by email; the partner honours it; nothing is integrated with the partner.
- Partner view: no partner login; each contest has a public page, a share link and a QR code; the owner sends the partner the results.
- Contest legal line: entry is free with no purchase, skill decides, and each contest page has short terms (dates, prize, number of winners, country, how to collect). Owner step before the first prize: check with a lawyer in Kenya.

- Contest shape (round 2): a contest is its own thing, not a room: a group joined by link, code or QR code (the room's way of joining, reused), saved in the database, whose board is that day's daily round among its members. Rooms stay as they are (live, small, in memory). A live scheduled sponsor room is a possible extra later.
- Contest prize days: every day of a contest has its own winner(s), so a contest needs days x winners-per-day prizes; the owner sets dates and winners to fit the partner.
- Contest join timing: a day counts for a player only if they joined the contest before starting that day's round.
- Contest repeat wins: a person wins a contest at most once; if they top a later day's board, the prize goes to the next player.
- Contest ties: equal scores go to whoever finished the round earlier.
- Early access: anyone who creates an account gets in straight away (the waitlist is the sign-up); the owner opens the site to everyone with an Admin setting at launch.
- Guests in the preview: before launch every player needs an account; after launch guest play returns as today.
- Preview days: days before launch are labelled Preview, not numbered; their scores and contest results are kept; round numbers and the archive start at Round 1 on launch day (this replaces 8.7's "remove rounds made before Round 1").
- Contest hints (round 3): on a contest board an entry that used a hint beyond the one free hint counts 0; the game warns a contest member before such a hint ("this entry won't count in <contest>"); the normal daily score is unchanged.
- Selling in the preview: nothing is sold before launch, no Plus and no ads; both start at launch.
- Contests after launch: they go on as a lasting feature.
- Contest day: follows the contest country's clock (midnight to midnight there); a day's winners are settled when it ends.
- Prize claim window: set per contest, 14 days by default, shown in its terms; an unclaimed prize is not passed on.
- Seeing contest places: the result screen after the daily round shows the player's place in each contest they are in; a Contests page lists joined contests and open ones in their country, each with today's board.
- Ban reason: a ban carries a short admin-only note; bans still have no end date.
- Preview opens when: the contest features, the domain with Cloudflare (8.5, which also gives the IP country), sign-in email through Resend and Google sign-in are live; those two move forward from 8.7. Partner logos are uploads, so the R2 bucket (8.7) is needed by then too. Payments, ads and the rest of 8.7 wait for launch.
- Ban reason in the audit log (owner, 2026-12-19): yes, option (a): a ban writes its reason to the audit log like a disqualify does (PRD §3.9 every change writes auditLog).
- Go-live (2026-12-19): going live is the preview switch with conditions. It turns the preview off (guests can play) and that day, by Kenya's date, becomes Round 1 (owner: "day one is the day the site goes live"). Plus and ads stay their own switches, turned on by the owner.
- Before go-live: the preview stays as settled (sign up, play straight away, contests), with a countdown on top; "the waitlist" is the sign-ups.
- Go-live triggers: in Admin Settings the owner sets a date and time (Kenya time), a sign-up count (accounts, not guests, not banned), or both; the first one reached takes the site live. A "Go live now" button with a confirm step is always there. Going live cannot be undone from Admin and is audited.
- Landing page: a countdown when a go-live date is set; the sign-up count shows only in Admin.
- Going live by itself emails the owner and is in the audit log.
- Consent banner (GDPR): none during the preview (only the strictly necessary sign-in cookie; no ads, no tracking cookies). Before ads show to players in the EEA, the UK and Switzerland: Google's certified consent message (AdSense or Ad Manager "Privacy & messaging", IAB TCF), its own card before the launch checklist. The owner adds Kenya's Data Protection Act to the lawyer check.

## Facts found while reading (not decisions)
- The prototype play-through passes on all three layouts (phone frame 46/46, web 46/46, phone 44/44). One step is timing-flaky in the test script itself (the ad-hint wait), not in the app.
- `entries.json`: 1,326 entries, 100 countries, 96 with a founding place. Tiers: 320 world famous, 474 well known, 532 local heroes. Athletes 746, brands 580.
- `entries.json` `kind` is a free-text descriptor ("Soft drinks", "Football"; 123 values) shown on the play card. The spec's `kind` is `brand|athlete`, and it has no column for the descriptor. `isPerson` duplicates `kind`.
- The 180 day rule needs 360 world-famous entries (2 a day); there are 320.
- `geo.js` builds its land-dot mask with a DOM canvas, so that part cannot run on the server as-is.
- The map draws regions only for countries that had an entry when it was built; a country added later shows no regions. Entry regions were assigned with full-detail borders that are not in the repo, while pins are judged against the simplified ones.
- The prototype pauses the 30 s clock while any sheet is open (hint/ad, quit). The spec's server clock (30 s + 3 s grace) cannot pause.
- Leaving a daily round in the prototype lets you start it again; the spec's `startRound` refuses a second daily try.
- The spec says pins score against "the closer" right answer; the prototype scores against whichever answer gives more points.
- The spec's stack says "email + password"; its ops section says Resend sends "sign in links".
- The home globe's stickers need entry names and coordinates on the client; the spec says the client never gets coordinates.
- The spec's leaderboard has a `scope`, but only "today" exists in the prototype.
- Map size today: the packed prototype map is 254 KB gzipped (2,248 regions in 101 countries). `borders.topojson` with all 3,781 regions in 224 countries is 339 KB gzipped (1.3x), though topojson shares arcs and the packed format does not, so the packed all-region size has to be built to be known.
- Name (2026-12-21): contests are called challenges for players and partners.
- Ads: AdSense, verified by meta tag and ads.txt; no ad script before launch and consent.
- Disqualify reasons are cleared when the account is deleted.
- Result screen shows a short fact per entry, filled from Wikipedia and editable in Admin.
- Preview as a waitlist (2026-12-22): sign up first, then one game (that day's daily round), then a waitlist screen with score, countdown, place on the list and Share; challenges open at launch; promoter links counted in Admin; one launch email to the list, at most 70 a day; go-live 1 January 2027 00:00 Kenya time, set by the owner; Plus, ads and Google sign-in wait for the launch checklist. Replaces Q15, Q16 and the preview part of Q23.
- Play with friends in the preview (2026-12-22): locked for waitlisted players; rooms open at launch
- Logos: none until the owner adds a logo.dev key; cards keep the initials badge and the name.
- Facts: the planner writes them for the owner; the Wikipedia fill stays for gaps.

## Open
