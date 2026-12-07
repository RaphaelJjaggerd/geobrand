# GeoBrand: tech spec (v3, full v1)
 
GeoBrand is a working title. It is a daily web game: each day you pin five brands and athletes on a globe by country and region.
v1 is the whole product: the daily round, archive, practice, accounts, Plus with Stripe and Paystack, rooms, ads and the super-admin.
This spec is the input for the PRD step. Where it disagrees with the prototype in `reference/prototype/` on how something looks or feels, the prototype wins.
 
## 0. Build order inside v1
 
Everything below ships in v1. The order is just how the tasks are built, so each milestone gives a working app before the next one starts.
 
| Milestone | What gets built |
|---|---|
| M1 Foundation | Repo, Dokploy deploy, Postgres, Drizzle, Better Auth with guests, the globe module, the Sticker map UI kit |
| M2 Daily round | Today's round, the 30 s timer, the reveal, results, share, the How to play sheet, the Report button, the day rollover |
| M3 Super-admin | Entries (CRUD, CSV import, factcheck), rounds schedule, review queue, settings, analytics |
| M4 Accounts and stats | Sign in (email and Google), linking a guest to an account, streaks, stats, leaderboards |
| M5 Archive and practice | The archive, practice rounds (brands and places), Free limits |
| M6 Plus | Stripe and Paystack, entitlements, plans page, M-Pesa passes |
| M7 Rooms | Create, join by link, live play, results |
| M8 Ads and launch | Rewarded hint ads, legal pages, monitoring, the launch checklist |
 
The admin comes early (M3) on purpose. Once it exists, you manage entries and rounds from the browser instead of editing files.
 
## 1. Stack
 
| Piece | Choice | Notes |
|---|---|---|
| App | TanStack Start (React, full stack) | Server functions for the game and admin, server routes for plain HTTP (webhooks, health). Built with the `node-server` target. |
| Host | Dokploy on one VPS | The app runs as one Docker container: `node .output/server/index.mjs`. |
| Edge | Cloudflare (free plan) in front | Handles DNS and SSL, caches the static files, proxies WebSockets for rooms. |
| Database | Postgres on the same VPS (Dokploy service) | Uses the `postgres` (postgres-js) driver. |
| ORM | Drizzle | Migrations come from `drizzle-kit generate` and run on deploy. |
| Jobs | pg-boss | Runs in the app with its queue stored in Postgres. Handles the nightly job and imports. |
| Auth | Better Auth | Drizzle adapter. Anonymous plugin for guests, email + password and Google, and the admin plugin for roles and bans. |
| Payments | Stripe and Paystack | Stripe for cards worldwide, Paystack for M-Pesa and African cards. |
| Rooms | WebSocket service on the same VPS | See section 9. |
| Files | Cloudflare R2 | Entry logos (later, opt in only), CSV imports, database backups. |
| Email | Resend | Sign in links, receipts, pass expiry reminders. |
| Styling | Tailwind v4 | The Sticker map look, taken from `reference/prototype/styles/`. |
| Errors | Sentry | From M1. |
 
### Why this hosting
- It is one box at one flat price, and everything sits together: app, database, jobs, rooms.
- What you take on is OS updates and watching the box. The backups are automated (section 13).
- Start also deploys to Cloudflare Workers. If traffic ever grows across many regions, the code stays the same; only the database driver, the jobs and the rooms move.
 
### Hono
Not needed. Keep all game rules in `src/core/` as plain TypeScript (no React, no Start imports). The rooms service uses it today, and a Hono API for a mobile app can use it later.
 
## 2. Folder layout (feature first)
 
```
src/
  core/            game rules, framework free: daily seed, round picking, scoring, the 30 s check, the 180 day rule, limits
  features/
    play/          the round screen, globe, pin, reveal, results, share; server fns: startRound, nextEntry, guess, hint
    archive/       the past rounds list and replay
    practice/      practice rounds: brands (server scored) and places (client only)
    report/        the report sheet
    help/          the How to play sheet
    stats/         your stats, streaks, leaderboards, crowd stats
    account/       Better Auth setup, sign in, linking a guest, profile and nickname, delete account
    billing/       the plans page, Stripe and Paystack checkout, webhooks, entitlements, isPlus
    rooms/         room UI and the room client
    ads/           the rewarded ad hint flow
    admin/         every super-admin screen and its server fns (section 8)
  shared/
    geo/           the globe engine (ported from the prototype), borders file, point in region, distance
    db/            the Drizzle client and the schema index (each feature owns its own schema file)
    ui/            Sticker map components
  routes/          thin route files that import from features (admin routes under /admin)
rooms/             the WebSocket rooms service (its own Dokploy service, imports src/core and src/shared/geo)
data/              entries.json, borders.topojson, plus the pipeline from the prototype (used for the first import only)
scripts/           seed.ts (first import), factcheck.mjs
```
 
Each feature owns its UI, its server functions and its schema file.
 
### Porting the globe
Port `src/geo.js` and `src/map-view.js` from the prototype as one typed module in `shared/geo/`. It draws to a canvas and has no React inside. Wrap it in a small `<Globe>` component. Keep how it works: insets that keep the map clear of the cards, how far you can zoom out, flick to spin, the idle spin that also resets the tilt, and the flat map fading into the sea at its edges.
 
## 3. Accounts and guests
 
It works like an .io game: nobody needs an account to play.
- Every visitor gets a Better Auth anonymous session on first load. Guests can play the daily round, practice and join rooms with a nickname.
- An account (email or Google) is needed to:
  - save progress across devices
  - keep a streak and appear on leaderboards
  - host a room
  - buy Plus
- When a guest signs up, Better Auth links the guest to the new account. `onLinkAccount` moves `userId` on `plays`, `guesses`, `reports` and `roomResults`.
- Roles use the Better Auth admin plugin: `user` and `admin`. You are the only admin. Bans use the same plugin.
- Players can delete their account from settings. This deletes the user and anonymises their guesses (keep the rows for stats, null the userId).
 
## 4. Data model (Drizzle, Postgres)
 
Better Auth creates `user` (plus `isAnonymous`, `role`, `banned`), `session`, `account` and `verification`. We add `nickname` to `user`.
 
```ts
// entries: brands and athletes, one row each
entries: id, name, initials, kind ('brand'|'athlete'), category, sport (nullable), tier (1|2|3), year, isPerson,
  city, lat, lon, country, region,                                 // based in, or born in
  originCity, originLat, originLon, originCountry, originRegion,   // nullable: founded somewhere else
  logoKey (nullable), status ('live'|'review'|'hidden'), checkedAt, notes, createdAt, updatedAt
 
categories: id, name, slug, sortOrder
 
// rounds: one per date, five entries in order
rounds: id, date (unique, YYYY-MM-DD), number, entryIds (int[5]), source ('auto'|'manual'), locked, createdAt
 
// plays: one per user per round attempt
plays: id, userId, roundId (nullable for practice), mode ('daily'|'archive'|'practice'|'places'),
  startedAt, finishedAt, total, hintsUsed, clientDate, tz
  // unique (userId, roundId) where mode = 'daily'
 
// guesses: every pin, from day one
guesses: id, playId, userId, entryId, idx (0-4),
  shownAt, guessedAt, lat, lon, pinCountry, pinRegion,
  kmOff, matchedAnswer ('base'|'origin'|null), points, hinted, timedOut, createdAt
  // indexes: (entryId), (userId, createdAt), (playId)
 
reports: id, entryId, userId, reason ('country'|'region'|'founded'|'other'), note,
  status ('open'|'fixed'|'rejected'), resolvedNote, createdAt, resolvedAt
  // unique (userId, entryId)
 
entitlements: id, userId, kind ('monthly'|'yearly'|'lifetime'|'pass30'|'pass365'),
  provider ('stripe'|'paystack'), providerRef, activeUntil (null for lifetime), createdAt
 
payments: id, userId, provider, providerRef, amount, currency, kind, status, createdAt   // the money log for admin
 
dailyUsage: userId, date, practiceRounds, adHints
 
rooms: id, code (unique), hostId, mode, size, roundSpec (json), createdAt, closedAt
roomResults: roomId, userId (nullable), nickname, total, place, createdAt
 
entryStats: entryId, plays, countryPct, regionPct, avgKm, updatedAt   // nightly
dailyStats: date, players, newPlayers, plays, finished, avgScore, signups, plusBuys, revenue   // nightly
 
settings: id = 1, json   // timer, hint caps, practice limit, room sizes, prices shown, feature flags (ads, rooms, paystack)
 
auditLog: id, adminId, action, target, before (json), after (json), createdAt   // every admin change
```
 
## 5. Game rules (in `src/core`)
 
- **Round:** 5 entries, 30 s each. Each entry scores up to 1,000 points: country right, then region, then distance (same as the prototype).
- **Two right answers:** if an entry was founded in one place and is based in another, the founding place and the current HQ both count. The pin scores against the closer one.
- **Hints:** 1 free per round. More hints come from a rewarded ad or Plus. A hint shows the country, and a hinted entry is capped at 500 points.
- **Round picking:** 2 world famous, 2 well known, 1 local hero. No entry repeats within 180 days. At most 2 athletes per round.
- **Day rollover:** each player's round flips at their local midnight. The client sends its local date, and the server accepts it only if that date exists somewhere on Earth right now (UTC minus 12 h to plus 14 h).
- **Streak:** finishing the daily round on consecutive local days. Accounts only.
 
## 6. Server functions (player side)
 
All inputs are validated with zod and all scoring happens on the server.
 
| Function | Who | What it does |
|---|---|---|
| `startRound({ mode, date? })` | anyone | Creates a play. Daily: refuses a second try. Practice: checks the daily limit unless Plus. Archive: older than 7 days needs Plus. Returns the playId and the first entry only. |
| `nextEntry({ playId })` | owner | Returns name, kind, year, tier and logo. Never coordinates. Sets `shownAt`. |
| `guess({ playId, idx, lat, lon })` | owner | Scores the pin, saves the guess, returns the reveal. |
| `hint({ playId, idx, adToken? })` | owner | Spends the free hint, a verified ad reward, or Plus. Returns the country. |
| `listArchive({ before? })` | anyone | Past rounds, your scores, which ones are locked. |
| `reportAnswer({ entryId, reason, note })` | anyone | One per user per entry, rate limited. |
| `myStats()`, `leaderboard({ scope, date? })`, `crowdStats({ roundId })` | anyone | Read only. Leaderboards list accounts only. |
| `createRoom({ mode, size, roundSpec })` | signed in | Checks Free or Plus limits, returns the code and a host token. |
| `joinRoom({ code, nickname })` | anyone | Returns a player token for the rooms service. |
| `startCheckout({ plan, provider })` | signed in | Returns a Stripe or Paystack checkout URL. |
| `billingPortal()` | signed in | Stripe portal link, or pass details for Paystack. |
 
Server routes:
- `/api/health`
- `/api/auth/*` (Better Auth)
- `/api/stripe/webhook`, `/api/paystack/webhook`
- `/api/ads/reward` (ad reward callback)
- `/api/rooms/result` (signed with a shared secret)
 
## 7. Rules that must hold
 
### 7.1 Data accuracy
- `factcheck.mjs` is run from the admin (section 8) as a pg-boss job, as well as from the command line. It checks entries against Wikidata and lists what to look at.
- An entry with 3 open reports moves to `status = 'review'` and drops out of future rounds until you resolve it.
 
### 7.2 Logos
Launch with names and initials only. Logos are only uploaded for brands that opt in (sponsored later). The admin has the upload field, but it is off by default.
 
### 7.3 Anti-cheat
- The client never gets coordinates, regions or the next entry early.
- The server scores, and a guess after 30 s plus 3 s of grace scores zero.
- One daily play per user. Guests can replay by clearing their session, so streaks and leaderboards count accounts only.
- Banned users can still play as guests but never appear on leaderboards.
 
### 7.4 Credits
Show in the footer and the How to play sheet: "Map data: Natural Earth, and OCHA for Kenya's counties. City data: GeoNames (CC BY 4.0)."
 
## 8. Super-admin
 
Routes are under `/admin`. Every admin server function checks `role = 'admin'` on the server, not just in the UI. Every change writes to `auditLog`.
 
| Screen | What you can do |
|---|---|
| **Overview** | Today's players, plays, finish rate, average score, signups, Plus buys, revenue. 30 day charts from `dailyStats`. Open reports count. Server health (database size, job queue, last backup). |
| **Entries** | Search and filter (kind, category, sport, tier, country, status). Create and edit, with a map picker for the location and an optional origin location. Hide, or send to review. CSV import with a preview and errors before anything is saved. Export CSV. Run the factcheck on one entry or all of them. |
| **Categories** | Add, rename, order. |
| **Rounds** | A calendar of the next 60 days. See each day's five entries. Swap an entry, lock a day so the auto fill won't change it, or regenerate a day. Warnings when a day breaks the tier mix or the 180 day rule. |
| **Review queue** | Entries with open reports, or `checkedAt` older than a year. Shows the reports and the factcheck result side by side. Fix the entry or reject the report in one step. |
| **Players** | Search by email or nickname. See their plays, entitlements and reports. Ban, unban, grant Plus by hand (gifts, refunds), delete. |
| **Payments** | The `payments` log, with filters by provider and status. Links to the Stripe and Paystack dashboards. |
| **Rooms** | Live rooms and player counts. Close a room. |
| **Analytics** | Which entries most players get right or wrong, which countries' entries players know best, the hardest and easiest rounds, where players are from (by IP country), retention (day 1 and day 7 return). |
| **Settings** | Timer, hint caps, practice limit, room sizes, prices shown, and feature flags (ads, rooms, Paystack, logos). Changes apply without a deploy. |
| **Audit log** | Who changed what, and when, with before and after. |
 
The first import of `data/entries.json` is done by `scripts/seed.ts`. After that, the admin is the only way to change data.
 
## 9. Rooms
 
Rooms need a connection that stays open, so they run as a second small service on the same VPS.
- **Service:** `rooms/`, a Node WebSocket server using `ws`. Deployed as its own Dokploy service on `rooms.<domain>`. It imports `src/core` and `src/shared/geo`, so scoring is the same code as the daily round.
- **Flow:**
  1. `createRoom` returns a code and a host token.
  2. `joinRoom` returns a player token.
  3. The browser connects to the rooms service with that token.
  4. The service holds the timer, entries and players in memory.
  5. At the end it posts to `/api/rooms/result`, signed with a shared secret.
- **Rules:**
  - Join by link with just a nickname. Hosting needs an account.
  - Free hosts get up to 4 players and the normal mix. Plus hosts get up to 12 and choose the round: a category, one sport, places, or a past daily round.
  - No hints in rooms. The host leaving passes the host role on. Rooms close after 30 minutes empty.
  - Rooms don't count for the daily leaderboard.
- **Limits:** a restart drops open rooms, which is acceptable. If you ever need more than one rooms server, move rooms to Cloudflare Durable Objects.
- **Before building:** check whether TanStack Start (Nitro) WebSocket support is stable. If it is, rooms can live inside the main app instead.
 
## 10. Plans: Free and Plus
 
| | Free | Plus |
|---|---|---|
| Daily round | Yes | Yes |
| Practice rounds (brands or places) | 3 a day | Unlimited |
| Archive | The last 7 days | Every past round |
| Hints | 1 free per round, more by watching an ad | Unlimited |
| Ads | Yes | None |
| Join a room | Yes, no account needed | Yes |
| Host a room | Account, up to 4 players | Up to 12, you choose the round |
| Leaderboards, streaks, saved stats | Account | Account |
 
Prices: $2.99 a month, $24 a year, $50 lifetime.
 
## 11. Payments
 
| Plan | Stripe | Paystack |
|---|---|---|
| Plus monthly | Subscription | Subscription (cards only) |
| Plus yearly | Subscription | Subscription (cards only) |
| Plus lifetime | One-off | One-off |
| M-Pesa | n/a | 30 day and 365 day passes, one-off |
 
- M-Pesa can't be charged again automatically, so M-Pesa buyers get passes. Resend emails a reminder 3 days before a pass ends.
- Both webhooks are verified, write to `payments` and `entitlements`, and are idempotent on `providerRef`.
- `isPlus(userId)` (in `core`) is the only check used anywhere.
- Show Paystack to players in Kenya, Nigeria, Ghana and South Africa (by Cloudflare's IP country header, with a switch). Everyone else sees Stripe.
- Check Paystack's current recurring payment rules before building M6.
 
## 12. Ads
 
A rewarded ad gives an extra hint. On the web this means Google Ad Manager rewarded ads; AdSense has no rewarded format.
- Apply to Ad Manager in M1. Approval takes time.
- The ads feature flag stays off until approval. Until then, extra hints are Plus only.
- Rewards are verified on the server (`/api/ads/reward`) and counted in `dailyUsage.adHints`, capped per day in settings.
 
## 13. Deploy and operations
 
1. **VPS.** Ubuntu LTS with Dokploy. A European region works well for Kenya, Europe and the US East coast.
2. **Dokploy services:**
   - `app` (the repo's Dockerfile)
   - `rooms` (`rooms/Dockerfile`)
   - `postgres` (internal network only)
3. **On every deploy:** run the migrations, then start. `seed.ts` runs once by hand for the first import.
4. **Cloudflare:**
   - DNS proxied, SSL Full (strict).
   - Cache `/assets/*` and the borders file for a long time. Never cache HTML, `/_server` or `/admin`.
   - WebSockets on for `rooms.<domain>`.
   - Optional extra wall for `/admin`: Cloudflare Access, free for small teams.
5. **Environment variables:**
   - `DATABASE_URL`
   - `BETTER_AUTH_SECRET`, Google OAuth keys
   - Stripe and Paystack keys and webhook secrets
   - `RESEND_API_KEY`
   - R2 keys
   - `ROOMS_SECRET`
   - `SENTRY_DSN`
6. **Backups:** nightly Postgres backups to R2, 14 days kept. Test one restore before launch.
7. **Monitoring:**
   - Sentry for errors.
   - Uptime check on `/api/health` and the rooms service (UptimeRobot or Better Stack, free).
   - Dokploy logs.
 
## 14. Nightly job (pg-boss, 03:00 UTC)
 
- Roll `guesses` into `entryStats`, and the day into `dailyStats`.
- Make sure the next 14 days of `rounds` exist (auto fill skips locked days).
- Expire passes and send the reminder emails.
- Delete guests with no plays in 90 days and no linked account.
- Close rooms the rooms service reported as empty.
 
## 15. Before launch
 
1. Pick the final name, then the domain, social handles and app store names.
2. Run the factcheck and clear the review queue.
3. Fill the world famous tier: the 180 day rule needs 360 entries.
4. Stripe and Paystack in live mode, with one real purchase each, then refund it from the admin.
5. Test a backup restore.
6. Privacy policy (guesses and IP country are personal data), terms, refund policy.
7. Ad Manager approved, or launch with the ads flag off.
8. Send the link to 20 people first and watch who comes back the next day.
 