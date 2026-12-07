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
- Process: potato-eng, tier full. No app code before the PRD is reviewed by the owner; `docs/TASKS.md` only after that review.
- Leaving a daily round (Q1): a started daily round is resumed, never restarted. An entry whose 30 s ran out while away scores zero. The quit sheet says so.
- Everything is a brand (Q3): companies and athletes are all brands in their own right. No `isPerson`, no `brand|athlete` kind, no `sport` column. An entry has a `category` (athletes are category Sport) and a `label`, the descriptor the play card shows ("Soft drinks", "Football"). Wording ("born" or "founded") and the at-most-2-per-round cap key off category Sport, as the prototype already does.
- Sign-in (Q4): social first. The sign-in sheet leads with Google and Facebook, then email by magic link, then email and password. All four in v1.
- Map regions (Q5): the map is built once from `borders.topojson` with regions for every country. Each entry's region is assigned with the same hit test the server scores with, at seed time and in the admin.
- Deferred to the PRD's open questions (cannot be settled now): the final name; logos at launch; Paystack's current recurring-payment rules (before M6); rooms inside Start or as a separate service (Nitro WebSocket check, before M7); Ad Manager approval timing (ads flag stays off until then).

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

## Open
- Q2 Scoring with two right answers (asked again with an example)
- Q6 The clock while a hint ad plays
- Q7 Running out of world-famous entries
- Q8 Leaderboard scopes in v1
- Q9 Home globe stickers and coordinates
- Q10 File storage before M8
