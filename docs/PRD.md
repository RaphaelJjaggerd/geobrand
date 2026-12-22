# PRD: GeoBrand (working title)

Source: `docs/BRIEF.md` (settled 2026-12-07), `GLOSSARY.md`, the tech spec v3 and
the prototype (references `made-in-engine`, `made-in-ui`, `made-in-data` in
`docs/REFERENCES.md`). Terms follow the glossary: an **entry** is a brand or an
athlete; a **round** is the five entries everyone gets on one date.

---

## 1. Vision

### 1.1 What it is
A daily web game. Every day each player gets the same five entries, one at a
time, 30 seconds each, and drops a pin on a globe where each one is from: the
city a brand is based in (or was founded in) or the place an athlete was born.
The right region scores 1,000, the right country scores by distance, the
wrong country scores nothing. Around that daily round: an archive of past
rounds, practice rounds, accounts with streaks and a leaderboard, a paid plan
(Plus) through Stripe and Paystack, rooms where friends play the same five
live, rewarded-ad hints, and a super-admin that runs the content.

### 1.2 Who it is for, in priority order
1. **Daily players on a phone**, worldwide with a lean to Kenya, Europe and
   the US East coast. Most never make an account. Playing never needs one.
2. **Groups of friends** who want to play the same round together, live.
3. **The owner as super-admin**: the only admin, who keeps entries correct
   and rounds scheduled from the browser.

### 1.3 Principles
1. **The prototype is the look and the flow.** Every screen, sheet, colour,
   animation and globe behaviour matches the prototype. Where the spec and
   the prototype disagree on look or feel, the prototype wins.
2. **The server is the truth.** Scoring, timing, limits and entitlements are
   decided on the server. The client never sees a right answer before it pins.
3. **Rules are plain TypeScript.** Game rules and the globe engine have no
   framework imports, so the app, the rooms service and a later mobile API
   share one copy.
4. **Guests first.** Everyone gets a guest session on first load. An account
   is asked for only when something needs it (streaks, leaderboard, hosting,
   buying).
5. **One box, run anywhere.** Everything runs locally with Docker Compose and
   `pnpm dev`; one production image ships to whatever host is chosen.

### 1.4 Success criteria for v1
Each is checked by a test or by the owner.

| # | Criterion | Checked by |
|---|---|---|
| S1 | A guest plays today's round end to end (5 pins, reveal, results, share) on the phone and web layouts | end-to-end test |
| S2 | Scoring gives the prototype's numbers on the fixture pins (Atlanta hinted 500, Kyoto hinted 500, Seoul for a Japanese brand 0, Prague for a Czech brand 900 to 990, Porto for Super Bock 1,000) | unit test |
| S3 | Before a pin, no response contains the coordinates or region of an entry in the play, or its country except from a hint the player spent | integration test |
| S4 | An account gets one daily play per round; leaving and coming back resumes it | integration test |
| S5 | The owner creates an entry in the admin, schedules it on a date, and it shows up in that round | end-to-end test |
| S6 | A test-mode Plus purchase through Stripe and through Paystack unlocks the archive, practice and hints | integration test against test mode + owner sign-off |
| S7 | Two browsers play one room to the final standings | end-to-end test |
| S8 | The production image starts, runs migrations, and answers health with a database connection | runtime check |
| S9 | The launch checklist (section 7, phase 8) is signed off | owner |

### 1.5 Non-goals for v1
- Native mobile apps (the core stays framework-free so one can come later).
- Languages other than English.
- Brand logos uploaded by anyone but the owner, and sponsored entries.
- More than one rooms server, or more than one app server.
- Spectating rooms, chat, or friends lists.

---

## 2. Locked decisions

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Scope | Everything in the spec is v1, built in milestone order M1 to M8 | Owner decision; each milestone leaves a working app |
| D2 | Authority | Spec: stack, data model, server functions, rules, admin, order. Prototype: look, flow, globe, data. Prototype wins on look and feel | Owner decision |
| D3 | App framework | TanStack Start (React), `node-server` target, server functions for game and admin, server routes for plain HTTP | Spec |
| D4 | Database | Postgres with the postgres-js driver; Drizzle ORM; migrations from `drizzle-kit generate`, run on start | Spec |
| D5 | Jobs | pg-boss inside the app process, queue in Postgres | Spec; no extra service |
| D6 | Auth | Better Auth with the Drizzle adapter: anonymous plugin (guests), Google, magic link by email, email and password (verified email, reset, change), Facebook behind the `facebook` flag (off by default, so Meta's app review cannot block launch), admin plugin (roles, bans) | Brief Q4, widened by the owner on 2026-12-07 (passwords and Facebook added) |
| D7 | Email | Resend from M4. In development every auth email (magic link, verification, password reset) is printed to the server console | Brief Q4 |
| D8 | Payments | Stripe (cards worldwide) and Paystack (M-Pesa and African cards) | Spec |
| D9 | Styling | Tailwind v4; the Sticker map tokens come from the prototype's stylesheet | Spec + D2 |
| D10 | Errors | No Sentry (owner, 2026-12-17; it was wired in M1 with no DSN and is removed in 9.10). Errors go to the server log. No uptime checks for now (owner, 2026-12-21; 10.3 dropped, parked in §8) | Spec, owner 2026-12-17 |
| D11 | Hosting | Not decided here; OQ6 (§9.3) answered it: Dokploy on one European VPS. Local: Postgres and the rooms service in Docker Compose, the app with `pnpm dev`. A production Dockerfile in M1. All host, Cloudflare and backup work in M8 | Brief |
| D12 | Layout | Feature first. Game rules in core with no framework imports. Each feature owns its UI, server functions and schema | Spec |
| D13 | Globe | The prototype's geometry and map view become one typed, framework-free module plus a small React wrapper. Ported, not redesigned | Brief |
| D14 | Entry kind | `kind` is `brand` or `athlete`; `label` holds the descriptor shown on the card (the sport for athletes); no `sport`, no `isPerson` | Brief Q3 |
| D15 | Two right answers | The pin is scored against each right answer; the best points win; a tie goes to the shorter distance | Brief Q2 (the repo's spec copy still says "the closer one"; that line is superseded) |
| D16 | Leaving a daily round | A started daily round is resumed, never restarted; an entry whose time ran out while away scores 0 | Brief Q1 |
| D17 | The clock | Nothing pauses an entry's 30 s, not a sheet, not leaving. A verified ad hint restarts that entry's 30 s (M8) | Brief Q6 |
| D18 | Map regions | Regions for every country, built from `borders.topojson`; every entry's region is assigned with the same hit test the server scores with. If the gzipped map is much bigger than today's 254 KB, countries ship in the main file and a country's regions load on zoom or reveal. The server always loads the full map | Brief Q5 |
| D19 | Pool runs dry | Auto-fill falls back to the longest-unused entry of that tier and flags the day in the admin Rounds calendar | Brief Q7 |
| D20 | Leaderboards | Today only, accounts only | Brief Q8 |
| D21 | Home globe stickers | The server sends a sticker set (name and position only), one per UTC day for everyone, excluding yesterday's round and every round already scheduled | Brief Q9, tightened by OQ13 |
| D22 | Files | A storage interface: local disk now, R2 in M8. CSV import parses the upload directly | Brief Q10 |
| D23 | Package manager and tests | pnpm; Vitest for unit and integration tests; Playwright for end-to-end; ESLint for lint and module boundaries | Setup |
| D24 | Logos at launch | Brands show a logo from launch: the owner's upload first, else logo.dev looked up by the brand's website domain, else the initials. Athletes show initials, never photos (owner confirmed). The browser only ever gets a logo address on our own server, never the domain | OQ2 (owner: "logos at launch, whichever way possible") |
| D25 | Prices | Every price the plans page shows and checkout charges is an admin setting, one value per plan and currency, read by both | OQ17 (owner) |
| D26 | M-Pesa | M-Pesa passes are offered only to players in Kenya, priced in KES in settings. Parked until after launch (owner, 2026-12-12; §8) | OQ11 (owner) |
| D27 | Preview and contests | Before launch the site runs as a Preview (an account to play, nothing sold, days not numbered); partners' Contests run on the daily round with winners every day (§3.15) | Brief, 2026-12-16 and 17 |

---

## 3. Architecture

### 3.1 Modules and the rules between them

| Module | What it holds | Rules |
|---|---|---|
| **core** | Game rules: scoring, round picking, the date check, the timer check, limits, `isPlus` over entitlement rows | Pure functions. May import the geo engine; nothing from React, TanStack, Drizzle, the database or the DOM. Takes data in, returns data out. Settings (timer, caps, limits) and the current time are passed in, not read |
| **geo engine** | Projection, distance, point-in-region (`hit`), country centres, map loading | Framework-free and DOM-free; runs in the browser, the app server and the rooms service |
| **geo view** | The canvas globe and flat map: drawing, drag, flick, pinch, wheel, insets, zoom limits, idle spin, marks | Framework-free; may use the DOM and canvas; never imported by server code. Exposes `destroy()` |
| **Globe component** | The small React wrapper that mounts the geo view in an effect and disposes it on unmount | Lives with the shared UI kit, not inside geo, so geo stays framework-free |
| **UI kit** | Sticker map components: buttons, chips, panels, sheets, rows, tiles, pips, timer bar, tabs, toast | No feature logic |
| **features** | One folder per feature: its screens, server functions, schema file | A feature may import core, geo, the UI kit, db and auth. A feature does not reach into another feature's internals; it imports what that feature exports from its index |
| **routes** | Thin route files | Import from features only |
| **rooms service** | WebSocket server for rooms | Imports core and the geo engine only; has no database; talks to the app through signed tokens and the signed server-to-server calls in §3.8 |

### 3.2 Where state lives

| State | Lives in | Notes |
|---|---|---|
| Everything persistent | Postgres | Plays, guesses, entitlements, settings, audit log, stats |
| Who the player is | Better Auth session cookie | The browser calls `signIn.anonymous()` once after load when there is no session, and waits for it before any call that needs a user. A plain HTTP request never creates a user |
| A room in progress | Rooms service memory | A restart drops open rooms (accepted) |
| Settings | One `settings` row (json) | Read per request with a short cache that is cleared on write; changes apply without a deploy |
| Screen state (which view, sheet, pin before lock-in) | The browser | Never trusted by the server |
| Places practice | The browser | Client scored with the core function, by spec; it reveals no entry. The server still creates the play and counts the limit (§3.5) |

### 3.3 Data model (Drizzle, Postgres)

Better Auth owns `user` (with `isAnonymous`, `role`, `banned`, `banReason`,
`banExpires`), `session`, `account`, `verification`. We add `nickname` to `user`.

```
entries: id, name, initials, kind ('brand'|'athlete'), label, category, tier (1|2|3), year,
  city, lat, lon, country, region,                                 -- based in, or born in
  originCity, originLat, originLon, originCountry, originRegion,   -- nullable: founded elsewhere
  domain (nullable), logoKey (nullable), logoHidden (bool, default false), status ('live'|'review'|'hidden'), checkedAt, notes, createdAt, updatedAt
categories: id, name, slug (unique), sortOrder       -- entries.category holds the slug
rounds: id, date (unique, YYYY-MM-DD), number, entryIds (int[5]), source ('auto'|'manual'),
  locked, flagged (bool: auto-fill had to break the 180 day rule), createdAt
plays: id, userId, roundId (nullable), mode ('daily'|'archive'|'practice'|'places'),
  startedAt, finishedAt, total, hintsUsed, clientDate, tz, ipCountry (nullable, two letters),
  entryIds (int[5], nullable: set for brands practice; null where roundId gives the entries)
  -- unique (userId, roundId) where mode = 'daily'
guesses: id, playId, userId, entryId, idx (0-4), shownAt, guessedAt, lat, lon, pinCountry, pinRegion,
  kmOff, matchedAnswer ('base'|'origin'|null), points, hinted, timedOut, createdAt
  -- unique (playId, idx); indexes (entryId), (userId, createdAt), (playId)
reports: id, entryId, userId, reason ('country'|'region'|'founded'|'other'), note,
  status ('open'|'fixed'|'rejected'), clientDate, resolvedNote, createdAt, resolvedAt   -- unique (userId, entryId)
entitlements: id, userId, kind ('monthly'|'yearly'|'lifetime'|'pass30'|'pass365'),
  provider ('stripe'|'paystack'|'admin'), providerRef, activeUntil (null = lifetime), createdAt
payments: id, userId, provider, providerRef, amount, currency, kind, status, createdAt
dailyUsage: userId, date, practiceRounds, adHints
rooms: id, code (unique where closedAt is null), hostId, mode, size, roundSpec (json), createdAt, closedAt
roomResults: roomId, userId (nullable), nickname, total, place, createdAt
entryStats: entryId, plays, countryPct, regionPct, avgKm, updatedAt          -- nightly
dailyStats: date, players, newPlayers, plays, finished, avgScore, signups, plusBuys, revenue  -- nightly
settings: id = 1, json                             -- includes exchange rates to US dollars
auditLog: id, adminId, action, target, before (json), after (json), createdAt
```

**Changes from the spec's model, listed (not silent):**

| Change | Reason |
|---|---|
| `entries.kind` stays `brand|athlete`; new `label`; `sport` and `isPerson` removed | Brief Q3. The data's descriptor ("Soft drinks", "Football") had no column; `isPerson` duplicated `kind` |
| `rounds.flagged` added | D19: the Rounds calendar must show days where auto-fill broke the 180 day rule |
| `entitlements.provider` gains `'admin'` | The admin grants Plus by hand (gifts, refunds); the spec's enum had no value for it (OQ7, accepted) |
| `entries.logoHidden` added | D24: the owner can pull one brand's logo at once (initials show instead); the switch is audited |
| `entries.domain` added | D24: logo.dev finds a logo by the brand's website domain (`safaricom.co.ke`). Never sent to the browser, since a domain often names the country |
| `guesses.shownAt` moves to the reward time on a verified ad hint | D17 restarts the entry's clock without a new column |
| `plays.ipCountry` added | Analytics shows where players are from; `startRound` sets it through the IP-country interface |
| `userId` is nullable on `plays`, `guesses`, `payments`, `roomResults`; so is `rooms.hostId` | Deleting a user keeps these rows (§3.6) |
| `plays.entryIds` added | A practice play has no round, so its five entries need a home |
| `reports.clientDate` added | The report limit counts the player's local day |
| `guesses` unique `(playId, idx)`; the row is created when the entry is shown | It holds the clock start and the spent hint before the guess, and one index is guessed once |
| `rooms.code` is unique among open rooms only | Codes are reused after a room closes |
| `rooms.players` (text[], the user ids of the seats handed out, host first) added; `rooms.mode` is `brands` or `places` | 7.2a: the app holds a Free room to its size before the rooms service counts live connections (7.2b); a seat is keyed by user, so a rejoin takes the same one |
| `entries.category` holds the category's slug | A rename does not rewrite entries |
| `dailyStats.revenue` is in US cents | Payments come in several currencies; others convert at the rate in settings when the nightly rollup runs, just after the day ends |
| `payments.entitlementId` added | A refund or chargeback names a payment, and the Plus it bought is the entitlement to end (§3.7) |
| `entitlements.subscriptionEndedAt` added | `activeUntil` says how long Plus lasts, not whether the provider's subscription can still charge the player. Stripe's `customer.subscription.deleted` and Paystack's `subscription.disable` set it and nothing else does (Paystack's `subscription.not_renew` is cancel at period end and can be turned back on, so it leaves it null); checkout, the Plus page, the billing portal and account deletion read it (§3.7) |

**What deleting a row does**, as foreign key actions, so each table carries its
own rule from the card that creates it:

| Reference | On delete |
|---|---|
| `userId` on `plays`, `guesses`, `payments`, `roomResults`; `rooms.hostId` | set null |
| `userId` on `entitlements`, `reports`, `dailyUsage` | cascade |
| `guesses.playId` | cascade |

Seeding: `entries.json` maps `kind` (descriptor) to `label`; `isPerson` true to
`kind = 'athlete'`, false to `'brand'`; one `categories` row is created per
distinct `category` name, and `entries.category` holds its slug, which a rename
does not change. Each entry's `region` and `originRegion` are recomputed with
the geo engine's hit test (D18), and every difference from the file's region is
printed for the owner. The file has no `checkedAt`; the seed sets it to the
seeding date.

Every save of a location (seed, admin form, CSV import) computes `region` and
`originRegion` with `hit`, never trusting a given value, and refuses
coordinates (base or origin) that hit nothing, or hit a country other than the
one given. An empty region is allowed only where the map has no regions for
that country. The admin form and CSV import reject a refused location. The seed
does not stop: it imports a refused entry with `status = 'review'` and an empty
region for the refused location, and lists it. It stays out of rounds until the
owner moves its pin in the admin (3.3).

### 3.4 Game rules (core)

| Rule | Detail |
|---|---|
| Round | 5 entries, 30 s each, in a fixed order |
| Mix | 2 world famous, 2 well known, 1 local hero; at most 2 athletes |
| No repeats | No entry repeats within 180 days. The tier mix and the athlete cap always hold; the 180 day rule is the one that gives. When no entry of a tier is both unused for 180 days and within the cap, take the longest-unused entry of that tier that keeps the cap, and flag the day (D19) |
| Right answers | Brand: where it is based, plus where it was founded if different. Athlete: birthplace only. A places-practice item is its own answer |
| Scoring one answer | Pin within 25 km of the answer: right region. Else the pin's region and country come from `hit`. Right region: 1,000. Right country: max(100, min(990, round(1000 × e^(−km/1500)))). Wrong country or sea: 0. No pin: 0. One core function, `scoreGuess(entry, pin, hinted, map)`, used by the app and the rooms service |
| Two answers | Score each; best points win; tie goes to the shorter distance (D15) |
| Sea pins | A pin within about 30 km of a coastline belongs to that land (the prototype's snap) |
| Hints | 1 free per round. A hint shows the country of every right answer ("X or Y" when they differ; the map jumps to the first) and caps that entry at 500. More hints: Plus (unlimited) or a rewarded ad (M8, capped per day in settings; see §3.5 on verification). No hints in rooms. No hint on a "pin this country" places item |
| Timing | A guess more than 30 s + 3 s grace after `shownAt` scores 0. Nothing pauses the clock (D17), with one exception for ad hints (OQ15): from the moment the server issues an ad token for an entry, that entry is held open for at most 60 s; a granted reward restarts its 30 s, an abandoned ad times it out once the 60 s are up. One ad per entry. The timer bar counts down from the server's `msLeft`, never from the browser's own start time. At zero the browser locks a placed pin, or sends a guess with no pin (timed out, 0) |
| Day | Each player's round flips at their local midnight. The client sends its local date; the server accepts it only if that date exists somewhere on Earth now (UTC−12 h to UTC+14 h) |
| Daily once | One daily play per user per round; a started one resumes (D16). A daily play is refused if the user already has any other play of that round. An archive play is refused until the round's date is past everywhere (UTC−12). A second guest session gets round this; the spec accepts that (its 7.3). An archive round can be replayed; the score shown for a round is the user's first finished play of it (the daily one if there is one) |
| Streak | Finishing the daily round on consecutive local days. Accounts only |
| Practice | Brands: server picked and scored, excluding entries in yesterday's, today's and tomorrow's rounds (OQ9, accepted). Places: 1 country, 2 regions, 2 cities; regions only from countries with at least 12 entries; client scored; a pin anywhere inside the country or region counts. The places scoring lives in core, so the browser and the rooms service run the same function |
| Which day | Daily limits (practice rounds, ad hints, reports) count the player's local date, checked like the round's `clientDate`. A player who moves their date gains at most two extra days of allowance (accepted, like the second guest session). `dailyStats.date` is the UTC day of `startedAt` |
| Free limits | Practice 3 rounds a day (brands and places together). Archive: last 7 days. Rooms: host needs an account, up to 4 players |
| Plus | Unlimited practice, every past round, unlimited hints, no ads, rooms up to 12 with the round chosen. `isPlus(entitlements, now)` is the only check anywhere |
| Results title | ≥ 4,500 "Brand master!", ≥ 3,200 "Sharp eye!", ≥ 1,800 "Getting there", else "Tough round" |
| Grades | Right region: good (lime). Right country: close (sun). Missed: bad (coral) |
| Share text | `<name> #<round>  <total>/5,000` then one square per entry: 🟩 region, 🟨 country, 🟥 missed. `<name>` comes from config until the final name is chosen (OQ1) |
| Reports | One per user per entry, with a per-user daily count limit held in settings. An entry with 3 open reports moves to `review` and leaves future rounds until resolved |

### 3.5 Server functions and routes

All inputs validated with zod. All scoring on the server. "Owner" means the
play belongs to the caller.

| Function | Who | Does |
|---|---|---|
| `startRound({ mode, date? })` | anyone | Creates a play, or returns the unfinished daily play for that date (D16). Applies the daily-once and archive rules (§3.4). Practice and places: `date` is the player's local date; checks that day's limit unless Plus, and counts the round. Archive: older than 7 days needs Plus. Sets `ipCountry`. Returns the play id and the index to resume at, never an entry |
| `nextEntry({ playId })` | owner | The only call that shows an entry and starts its clock: it inserts the guess row for that index (`shownAt` set, the rest null), once. First closes a shown entry whose time has passed as `timedOut` (D16). Returns the index, name, initials, kind, label, year, tier, logo (a `/api/logo/<entryId>` path, or none; D24), and `msLeft` (time left on the server's clock). Never coordinates, country or region |
| `guess({ playId, idx, lat?, lon? })` | owner | Scores the pin (no `lat, lon` = timed out, 0), fills the guess row once (a filled row is refused), returns the reveal (answers, km, points, grade, crowd numbers if stats exist) |
| `hint({ playId, idx, ad? })` | owner | Spends the free hint or Plus; sets `hinted` on the guess row; returns the distinct countries of the right answers, and `msLeft`. With `ad: true` it instead returns a one-time ad token (OQ12, below); the hint is granted by `/api/ads/reward` |
| `finishPlaces({ playId, total })` | owner | Saves a places round's total, as reported by the client and untrusted |
| `playResult({ playId })` | owner | The reveal of every filled guess row of the play, and the total; nothing for a row not yet filled. Used after a resume, on Results after a reload, for "See today's result" and the share text |
| `listArchive({ before? })` | anyone | Past rounds up to the caller's local date, the score of the caller's first finished play of each (the daily one if there is one), which ones are locked, and which cannot be replayed yet (not past everywhere) |
| `reportAnswer({ entryId, reason, note, date })` | anyone | One per user per entry, daily count limit |
| `homeStickers()` | anyone | About 60 entries, name and position only. One set per UTC day, the same for every caller, never holding an entry from yesterday's round or from any round already scheduled (D21, tightened by OQ13) |
| `placesSet()` | anyone | Countries, regions and cities for places practice; no entry names |
| `myStats()`, `leaderboard({ date })`, `crowdStats({ roundId })` | anyone | Read only. The leaderboard lists accounts only and never banned users; its `date` passes the same "exists somewhere now" check as `startRound`; equal totals rank by the earlier `finishedAt`; it returns the top 50 plus the caller's own row and rank |
| `createRoom({ mode, size, roundSpec })` | signed in | Checks Free or Plus limits; returns the code and a host token |
| `joinRoom({ code, nickname })` | anyone | Returns a player token for the rooms service |
| `startCheckout({ plan, provider })` | signed in | Returns a Stripe or Paystack checkout URL |
| `billingPortal()` | signed in | Stripe portal link; for a Paystack card subscription, Paystack's hosted manage-subscription link (confirmed by 6.1); for a pass, its details |

Routes: `/api/health` (app up and database reachable), `/api/auth/*`,
`/api/logo/<entryId>` (D24, below),
`/api/stripe/webhook`, `/api/paystack/webhook`, `/api/ads/reward`, and the
rooms service's calls `/api/rooms/room`, `/api/rooms/round`,
`/api/rooms/result` and `/api/rooms/closed` (§3.8, signed with
`ROOMS_SECRET`).

Ad rewards: Google offers server-side verification for apps only; on the web
the reward is the browser event `rewardedSlotGranted`. So `/api/ads/reward`
cannot be a Google callback. Accepted answer (OQ12): before showing an ad,
`hint` with `{ ad: true }` issues a one-time token bound to the play, the
index and the user, valid 60 s (§3.4 Timing); the browser posts it to
`/api/ads/reward` on `rewardedSlotGranted`; the server checks the token once,
the daily cap in `dailyUsage`, and that the caller is not Plus. The daily cap
is the limit on abuse.

Logos (D24): `/api/logo/<entryId>` returns 404 for an entry with `logoHidden` set, and `nextEntry` then returns no logo. Otherwise it serves, in order, the owner's upload
(`logoKey`, through the storage interface), else the logo.dev image for the
entry's `domain` (fetched by the server with `LOGO_DEV_TOKEN`, asking for a
404 rather than a generated monogram, passed through, not written to disk,
sent with a 24 h browser cache), else 404, and the card shows the initials.
Athletes never get a logo. With the logos flag off, `nextEntry` returns no
logo. When a logo.dev logo can show, the footer and How to play carry "Logos
provided by Logo.dev" with a link (the free plan's attribution rule for
commercial use). The rooms service shows the same path.

### 3.6 Accounts
- On first load the browser creates an anonymous user (`signIn.anonymous()`, §3.2). Guests play the daily round, practice and join rooms with a nickname.
- Sign-in methods (D6): Google, magic link, email and password, and Facebook when its flag is on. Email and password: sign up sends a verification email and password sign-in works only once the email is verified (so nobody can claim someone else's address); forgot password sends a one-time reset link that expires; change password in Your account needs the current password. An email that already has an account links to it whatever the method (Better Auth's account linking, for Google and Facebook only when the provider reports the email verified).
- An account (any sign-in method) is needed to keep progress across devices, keep a streak, appear on the leaderboard, host a room and buy Plus. The sign-in sheet opens with a line saying why it is being asked for (prototype wording), then Google, then Facebook (when on), then email (magic link, or password).
- Signing up links the guest: `plays`, `guesses`, `reports` and `roomResults` move to the new user and `dailyUsage` is added together. Where both have a daily play of the same round, or a report on the same entry, the account's row wins and the guest's is deleted (a deleted play takes its guesses).
- A new account's nickname defaults to the Google name or the first part of the email. It can be changed in Your account and need not be unique.
- Roles: `user` and `admin` (admin plugin). The owner is the only admin: a user created with an email listed in `ADMIN_EMAILS` gets `admin`. Bans use the same plugin; banned users can still play as guests but never appear on leaderboards.
- Delete account (settings): a running Stripe or Paystack subscription is cancelled first; `plays`, `guesses`, `payments` and `roomResults` keep their rows with `userId` null (`rooms.hostId` too); `entitlements`, `reports` and `dailyUsage` are deleted; then the user. After the cancel, deleting the `user` row does the rest through the foreign key actions in §3.3.
- Stale guests are deleted nightly, treated the same way: anonymous, and the last play (or creation, if they never played) is over 90 days old.

### 3.7 Plans and payments

Prices below are the spec's, and are the seed values of the price settings.

| Plan | Price | Stripe | Paystack |
|---|---|---|---|
| Plus monthly | $2.99 | Subscription | Subscription (cards only) |
| Plus yearly | $24 | Subscription | Subscription (cards only) |
| Plus lifetime | $50 | One-off | One-off |
| M-Pesa pass (Kenya only) | 30 or 365 days, KES set in settings | n/a | One-off pass; reminder email 3 days before it ends |

- Both webhooks are verified, write `payments` and `entitlements`, and are idempotent on `providerRef`. `entitlements` has one row per subscription (`providerRef` is the subscription id; a renewal moves `activeUntil`) or per one-off purchase (the payment intent id for Stripe, the transaction reference for Paystack). `payments` has one row per charge (`providerRef` is the invoice id for a subscription charge, the payment intent id for a Stripe one-off, the transaction reference for Paystack).
- Refunds are issued in the Stripe and Paystack dashboards, not in the admin (OQ10); the refund or chargeback webhook marks the payment and revokes the Plus it bought.
- Prices are admin settings (D25, OQ17): one amount per plan and currency (USD for Stripe; the Paystack currencies 6.1 finds; KES for the two M-Pesa passes). The plans page and `startCheckout` read the same setting, so what is shown is what is charged. Stripe checkout sends the amount inline (`price_data`), so no Stripe price has to exist beforehand. Paystack subscriptions need a plan per amount: checkout finds the plan named for plan, currency and amount, or creates it. A price change applies to new purchases; running subscriptions keep the price they started at. Every price change is in the audit log.
- 6.2 and 6.4 each ship an idempotent setup command that creates the product (Stripe, found by its fixed id `geobrand-plus`, since a Stripe product has no lookup key) or the plans for the current prices (Paystack, found by name) in the account the keys point at.
- M-Pesa passes (D26, OQ11) are offered only when the player's IP country is Kenya, whatever the provider switch says; `startCheckout` refuses a pass from anywhere else. Their KES prices are settings like the rest; they start empty, and passes stay hidden until the owner sets them.
- On return from Paystack checkout the app also confirms the purchase with Paystack's verify-transaction call (same idempotent write), so a local run needs no webhook. Locally, Stripe webhooks arrive through `stripe listen`.
- Stripe and Paystack send the receipts; the app sends none.
- Paystack shows to players in Kenya, Nigeria, Ghana and South Africa, by an IP-country lookup behind an interface (Cloudflare's header in production, a development override locally), with a switch on the plans page. Everyone else sees Stripe.
- Buying always needs an account first.
- Paystack's current recurring rules are checked before M6 (OQ3).

### 3.8 Rooms
- `createRoom` returns a code (`WORD-NN`, the prototype's look, from a list of at least 200 words; unique among open rooms, retried on a clash) and a host token; `joinRoom` returns a player token; the browser connects to the rooms service with it. Tokens are signed with `ROOMS_SECRET` and carry only room id, user id, nickname and role, never entries.
- The service holds the timer, entries and players in memory and scores with core. After every entry everyone sees each player's points for it and the running order.
- Server-to-server calls, all signed with `ROOMS_SECRET`. Service to app: fetch the room (mode, size, timer) when it is first opened; fetch the round (entries with answers) when it starts and on Play again; post the standings to `/api/rooms/result`; post "leave" when a player leaves for good (the app frees their seat; added in 7.2b); post "closed" when a room has been empty 30 minutes (the app sets `closedAt`). App to service (its address comes from an environment variable): list live rooms with player counts; close a room.
- Environment variables: `ROOMS_SECRET` (both services), `ROOMS_URL` (the service's address, for the app) and `ROOMS_WS_URL` (the public WebSocket address, which `createRoom` and `joinRoom` return to the browser).
- A game needs at least 2 players to start. A dropped connection rejoins the same seat with the same token; entries missed score 0. Someone who joins while a game is running waits in the lobby and plays from the next one.
- A Plus host's category or label round is five entries drawn at random from it, with no tier mix, still excluding the three-day window (OQ9); the choice is refused if fewer than five are left. A past daily round must be past everywhere (UTC−12).
- Join by link with a nickname only. Hosting needs an account. Free hosts: up to 4 players, the normal mix. Plus hosts: up to 12, and choose the round: a category, one label (for example one sport), places, or a past daily round.
- No hints in rooms. When the host leaves, the host role passes on. A room closes after 30 minutes empty. Rooms do not count for the daily leaderboard or streaks.
- Whether rooms run inside the app or as a separate service is decided before M7 (OQ4). Until then the plan assumes the spec's separate service in Docker Compose.

### 3.9 Super-admin
Routes under `/admin`. Every admin server function checks `role = 'admin'` on
the server. Every change writes `auditLog` with before and after. Until the
sign-in sheet exists (4.1), the owner signs in at a bare `/admin/sign-in` page
with a magic link (printed to the console in development).

| Screen | Does | Milestone |
|---|---|---|
| Overview | Today's players, plays, finish rate, average score, signups, Plus buys, revenue; 30 day charts from `dailyStats`; open reports; server health (database size, job queue, last backup) | M3 (counts), M4 (charts), M8 (backup) |
| Entries | Search and filter (kind, category, label, tier, country, status, brands with no logo). Logo preview, the domain field, a logo upload and a "hide logo" switch (initials instead, audited) on each brand. Create and edit with a map picker for the location and an optional founding location; region assigned by `hit`. Hide, or send to review. CSV import with a preview and errors before saving. Export CSV. Run the factcheck on one or all | M3 |
| Categories | Add, rename, order | M3 |
| Rounds | Calendar of the next 60 days; each day's five; swap an entry, lock a day, regenerate a day; warnings for a broken tier mix, the 180 day rule, or a locked day holding a `review` or `hidden` entry; flagged days (D19). Days past the filled 14 show empty; a swap or lock on one creates the round. A round dated today + 1 (UTC) or earlier is read-only | M3 |
| Review queue | Entries with status `review` or open reports, or `checkedAt` older than a year; reports and factcheck result side by side; fix the entry or reject the report in one step | M3 |
| Players | Search by email or nickname; their plays, entitlements, reports; ban, unban, delete; grant or revoke Plus by hand | M4 (grant in M6) |
| Payments | The `payments` log filtered by provider and status; links to the Stripe and Paystack dashboards | M6 |
| Rooms | Live rooms and player counts; close a room | M7 |
| Analytics | Entries most players get right or wrong, which countries' entries players know best, hardest and easiest rounds, where players are from (IP country), day 1 and day 7 return | M4 |
| Settings | Timer, hint caps, practice limit, room sizes, feature flags (ads, rooms, Paystack, logos, Facebook; logos on and Facebook off by default), exchange rates, prices per plan and currency (D25; the screen gains the price fields in M5); apply without a deploy | M3 |
| Audit log | Who changed what, when, before and after | M3 |

The first import of `entries.json` is done by a seed script; after that the
admin is the only way to change entries.

### 3.10 Jobs (pg-boss)

| Job | When | Does | Milestone |
|---|---|---|---|
| nightly | 03:00 UTC and once at app start | Rounds step: make sure the rounds from yesterday (UTC) to 14 days ahead exist; re-pick any `review` or `hidden` entry in unlocked rounds dated after today + 1 | M2 |
| nightly | 03:00 UTC | Roll guesses into `entryStats`, and the UTC day that just ended into `dailyStats` with an upsert, so a re-run changes nothing; delete stale guests | M4 |
| nightly | 03:00 UTC | Expire passes and send reminder emails | M6 |
| nightly | 03:00 UTC | Close rooms left open for more than a day (a service restart lost them) | M7 |
| launch-mail | every minute | After go-live, send the launch email to the waitlist in list order, at most 70 in any 24 hours; a send with no answer is tried again for 12 hours (§3.15) | M10C |
| factcheck | on demand (admin) and from the command line | Check entries against Wikidata; results land in the review queue. For a brand with no `domain`, fill it from the matched item's official website (Wikidata P856); a filled domain is never overwritten | M3 |

The app runs as a single instance, so pg-boss's schedule runs once. pg-boss
starts from a server start hook, guarded so a `pnpm dev` reload does not start
a second one. If a start hook does not run under `pnpm dev`, start it once from
the server entry behind a global guard, and log which was used.

Round numbers: settings hold a "round 1 date" (the seed sets it to the day
before seeding); a round's number is the days since it, plus 1.

### 3.11 Globe engine port
Copied from `made-in-engine` with types added. Reference modes: engine and data
cards follow `reuse` (copy, change only what is wrong); only `made-in-ui` is
`port`. Behaviour that must survive, each covered by a test or a runtime check:

- Globe and flat map on one canvas, real country and region borders; regions show from a zoom depth, countries with regions draw one outline from afar.
- Insets: the map centres and fits in the space the cards leave free.
- Zoom out past "whole world" (to 0.35 to 0.4 of the fit size); zoom in to a cap.
- Drag to turn or pan; let go while moving to flick, slowing like a real globe; pinch and wheel zoom; a short press is a tap that returns lat and lon.
- Idle spin that also eases the tilt back; a hard spin reports speed so the home stickers scatter, and `idle` once it settles.
- Dots from afar fading into solid land as you zoom in.
- The flat map fades into the sea at its top and bottom edges.
- Marks: the pinned region, the answer regions, pins, and a dashed line (straight on flat, a great circle on the globe); `fit` frames two places; `jump` flies to a country.
- Reduced motion: no animation, no spin, no flick.

The map data is built from `borders.topojson` by a build step with regions for
every country (D18). From the prototype's `build-map.js` it reuses the
projection, path packing and name fixes (lines 51 to 80). It drops `locate`,
the full-detail `tmp/full.geojson` (not in the repo) and the entries output.
`topojson-client` (`feature`, and `merge` for country outlines) replaces
`mapshaper`. The geo view builds the land-dot mask in the browser, as the
prototype does; the server never builds it.

Files: `data/borders.topojson` is the input, except that New York's region is
the borders file's mainland plus the islands of `data/new-york.geojson` (Natural
Earth admin-1 10m, public domain; the borders file has no land at lower
Manhattan; owner decision 2026-12-09, cards 2.5d and 3.3b). The build writes the map as two files
(card 10.0f): `public/map/map.<content hash>.json` (the outlines, no regions) and
`public/map/regions.<content hash>.json` (the regions), and their file names to a small module in
`shared/geo`. Both are committed, so no image build needs the map tooling. The
browser fetches them as static files, the outlines first so the home globe draws fast and the regions
after; the app server and the rooms service load
the same files from disk, in the folder named by `MAP_DIR` (default
`public/map`), which both Dockerfiles set after copying `public/map/` in.

### 3.12 Look and flow
The `made-in-ui` reference is the specification for every screen: Today (home
globe with stickers, Round N, date, Play today, Practice, Play friends, next
round countdown, Go Plus), Play (pips, score chip, entry card with initials,
name, label and year, tier tag, timer bar (always the globe, zoomed by pinch and
wheel, owner 2026-12-15), dock with pin label, Hint and Lock it in, reveal card with status,
place, km, points, meter, crowd line, report flag and Next), Results, Archive,
Stats, Plus, Play friends (start, join, lobby), and the sheets (How to play,
Practice, Out of free hints, Report this answer, Save your progress, Your
account, Leave this round?). The phone layout is a single column; once the app
is 900 px wide it becomes the two-column web layout with the nav pill in the
header and play as a full-window map. Background colour changes per view
(ocean, sun on results, pink on Plus, lime on rooms). Credits line in the
footer and How to play: "Map data: Natural Earth, and OCHA for Kenya's
counties. City data: GeoNames (CC BY 4.0)."

Changed from the prototype on purpose: the quit sheet's daily wording (D16);
the crowd line, "better than x%" and the leaderboard show real numbers or are
hidden until there are any; the hint sheet's ad button shows only when the ads
flag is on.

### 3.13 Running it

| Where | How |
|---|---|
| Local | Docker Compose runs Postgres (and from M7 the rooms service); the app runs with `pnpm dev`; magic links print to the console; IP country comes from a development override; files go to a local folder; `ADMIN_EMAILS` names the owner; `LOGO_DEV_TOKEN` (optional: without it only uploaded logos show); `FACEBOOK_CLIENT_ID` and `FACEBOOK_CLIENT_SECRET` (optional, with the flag) |
| Production (any host) | One app image built from the Dockerfile: runs migrations, then starts the server; a second image for the rooms service from M7; environment variables as spec section 13, plus `ADMIN_EMAILS` and `LOGO_DEV_TOKEN` |
| Host, edge, backups | M8: the host (Dokploy on one European VPS, OQ6), Cloudflare (DNS, SSL, caching, WebSockets, IP country), R2 storage, monthly backups to R2 until the game earns money, then weekly or nightly (owner, 2026-12-21; the host's own backup feature where it has one) |

### 3.14 Do not port

Known defects and prototype-only shortcuts in the references. Each is avoided
by the named task and proven by the named test.

| In the prototype | Instead | Task | Proven by |
|---|---|---|---|
| Land-dot mask drawn with a DOM canvas inside the geometry file | Geometry is DOM-free; the view builds the mask | 1A.7 (removes), 1B.2 (adds to the view) | Engine tests run in a Node environment with no DOM |
| Map view never removes its resize listener, ResizeObserver or animation loops | `destroy()` removes them all; the Globe component calls it on unmount | 1B.2 | Unit test: after `destroy()` no listeners remain and no frame is requested |
| Clock pauses while a sheet is open | Server clock never pauses (D17) | 2.5a | Integration test: a guess at 34 s scores 0 |
| Leaving a daily round lets you start again | Resume (D16) | 2.6 | Integration test: second `startRound` returns the same play and the next unguessed index |
| Scoring runs in the browser | Server scores (places practice excepted) | 2.5a | Integration test: the client's claimed points are ignored; S3 |
| Hard-coded daily list and round number from a fixed date | Rounds table, auto-filled | 2.4 | Integration test: 14 future rounds exist after the job |
| Sample streak, best score, history, leaderboard, crowd and percentile numbers | Real numbers or hidden | 2.6, 4.4, 4.5, 4.6 | Tests on empty and filled stats |
| Home stickers drawn from every entry on the client | Server sticker set (D21) | 2.8b | Integration test: no sticker is in yesterday's round or any scheduled round; two callers on one UTC day get the same set |
| Entry regions assigned with full-detail borders, pins judged with simplified ones | Same hit test for both (D18) | 2.1 | Seed test: an entry that misses land or hits another country is `review`; Atlanta is in Georgia, Porto in Porto |
| Map draws regions only for countries that had entries | Regions for every country (D18) | 1A.5 | Build test: every country in the borders file with regions has them in the map |
| Local date as `2026-12-7` (unpadded) | ISO `YYYY-MM-DD` | 2.3 | Unit test |
| HTML built with string concatenation and a hand-made escape | React rendering | all UI tasks | Lint bans `dangerouslySetInnerHTML` |
| Global `window.MI` singletons | ES modules | 1A.7, 1B.2 | Lint (no globals) |
| Play-through waits fixed times (flaky on the ad step) | End-to-end tests wait for state | 1B.4 onward | The phase gate runs the end-to-end suite 3 times in a row |

---

### 3.15 Preview and contests

Players and partners see contests as **challenges** (owner, 2026-12-21); the code keeps the name contest.

**The preview is a waitlist** (owner, 2026-12-22): a visitor signs up (joins the waitlist), plays that day's daily round once, then waits for launch on a screen with their score, a countdown, their place on the list and Share. Challenges open at launch. Play with friends is locked for waitlisted players too; rooms open at launch. Go-live is 1 January 2027 00:00 Kenya time; everyone on the list gets one launch email, at most 70 a day. Promoter links (`?ref=`) are counted in Admin. This replaces the earlier rule that a preview account plays every day.

Settled in the brief on 2026-12-16 and 17. Terms: Contest, Partner, Preview (glossary).

| Rule | Choice |
|---|---|
| Preview | A `preview` setting (Admin Settings, audited), on until launch. While on: every play needs an account, and a guest sees a landing page (sign up, the running contests); Plus checkout and ads are off; a day before the Round 1 date shows "Preview" instead of a number and is not in the archive. Turning it off at launch brings guest play back. Preview plays, scores and contest results are kept |
| Contest | Made by the admin: partner name and logo (an upload through the storage interface), prize text, country and a city label, first and last day, winners per day (1 or 2), claim window in days (14 by default), terms text, a unique join code. Saved in Postgres. Not a room: rooms stay live, small and in memory (§3.8) |
| Joining | By the contest page's link, its code or its QR code (drawn in the browser). Needs a signed-in, not banned account with a verified email, and a connection in the contest's country (the IP-country interface). One membership per person per contest; any number of contests; only while the contest has not ended |
| Contest day | The contest country's local date (a country with several zones uses its capital's). A day's board holds the members' daily-round plays of that date, counting a play only if it started after the player joined. An entry that used a hint beyond the one free hint counts 0 on the board; the daily score is unchanged. Equal totals go to the earlier finish. Disqualified players are left off |
| Winners | When a contest day has ended in its country, a job settles the top N (winners per day), skipping disqualified players and anyone who has already won this contest. A settled day does not change, except that disqualifying a settled winner passes the place to the next in line. A re-run settles nothing twice |
| Prize | The admin enters a voucher code or instruction per winner; only that winner sees it, on the contest page, and it is emailed to them; the claim window is in the terms; an unclaimed prize is not passed on |
| Disqualify | Admin, per contest, with a reason; audited |
| Player views | The daily result screen shows the player's place in each contest they are in; a Contests page lists their contests and the open ones in their country, each with today's board; a contest member is warned before a hint that will count 0 ("this entry won't count in <contest>") |
| Ban note | A ban carries a short reason only the admin sees; the ban and its reason are written to the audit log (owner, 2026-12-19) |
| Go-live | Admin Settings hold a go-live date and time (Kenya time) and a sign-up count (accounts, not guests, not banned), either or both, and a "Go live now" button with a confirm step. A job takes the site live when the first condition is met: the preview turns off, that Kenya date becomes Round 1, the owner is emailed, and it is audited. Plus and ads stay their own switches. Going live cannot be undone from Admin (owner, 2026-12-19) |
| Countdown | With a go-live date set, the landing page counts down to it; the sign-up count shows only in Admin |
| Consent | None in the preview (only the strictly necessary sign-in cookie). Before ads show to players in the EEA, the UK and Switzerland, Google's certified consent message (IAB TCF) loads before any ad request there (11.1) |
| Partner | No login. The contest page, its link and QR code are public; the owner sends the partner the results |
| Legal | Entry free, no purchase, skill decides; short terms on each contest page (dates, prize, winners per day, country, how and by when to collect). The owner checks the terms with a lawyer in Kenya before the first prize (11.0) |

## 4. Layout

```
docker-compose.yml        Postgres (and the rooms service from M7)
Dockerfile                production image of the app
data/                     entries.json, borders.topojson, the pipeline (first import only)
public/map/               the built map (committed)
scripts/                  verify.sh, smoke.sh, seed, factcheck, map build
src/
  core/                   game rules, framework free
  features/
    play/  archive/  practice/  report/  help/  stats/  account/  billing/  rooms/  ads/  admin/
    health/               the `/api/health` check (app up, database reachable); routes reach the database only through it
  shared/
    geo/                  geo engine (server-safe) and geo view (browser)
    db/                   Drizzle client and the schema index (each feature owns its schema file)
    ui/                   Sticker map components and the Globe component
    platform/             small interfaces with a local and a production side: mail, storage, IP country
  routes/                 thin route files (admin under /admin)
rooms/                    the WebSocket rooms service (`ws`) and its Dockerfile (M7)
e2e/                      Playwright end-to-end tests
docs/                     PRD, TASKS, BRIEF, STANDARDS, REFERENCES, ADRs, the reference prototype
```

One package and one lockfile. `rooms/` is a second entry point with its own
build script that bundles it, core and the geo engine into one file for its
image. The WebSocket library is `ws`.

Reference rules (checked by lint, section 5):

| From | May import | Must not import |
|---|---|---|
| core | geo engine | React, TanStack, Drizzle, db, geo view, DOM globals |
| geo engine | nothing in the app | React, TanStack, Drizzle, DOM globals |
| geo view | geo engine | React, TanStack, server code |
| shared/ui | geo view, geo engine | features |
| features/* | core, shared/*, another feature's index only | another feature's internal files |
| routes | features | db directly |
| rooms service | core, geo engine | features, db, React |

---

## 5. Tooling and rules

| Kind | What | Where |
|---|---|---|
| Checked by `verify.sh` | Typecheck (strict); Vitest unit and integration tests; ESLint including the import-boundary rules in section 4, no `dangerouslySetInnerHTML`, no globals | `scripts/verify.sh` runs `pnpm run typecheck`, `pnpm run test`, `pnpm run lint` |
| Checked by `smoke.sh` | Runtime criteria: health answers and the end-to-end suite passes on phone and web viewports, against its own database (seeded once 2.1 exists). Playwright's `webServer` setting starts and stops the built app with `TEST_MODE=1`; `smoke.sh` only creates and migrates the database, seeds it, and runs `playwright test` | `scripts/smoke.sh`, written in 1B.2; 2.1 adds the seed step; later cards only add tests |
| Checked by tests | Admin authorisation: one data-driven test calls every admin server function as a guest and as a user and expects a refusal | 3.1 |
| Checked by tests | Nothing leaks before a pin: responses of `startRound`, `nextEntry`, `hint` and `playResult` are scanned for the coordinates, region and domain of the play's unguessed entries, and for their country except in a spent hint; `homeStickers` is checked only for holding no entry from yesterday's round or any scheduled round | 2.5a, 2.6, 2.7a, 2.8b, 3.5 |
| Judgement (STANDARDS) | Copy fidelity: a copied file differs from its reference only where the vet report or the PRD says; Sticker map fidelity: a screen matches the prototype at both layouts | `docs/STANDARDS.md`, added at the first gate |
| Convention | zod at every server function boundary; money in the smallest currency unit; dates as ISO strings at boundaries | AGENTS.md gotchas |

Integration tests and `verify.sh` need Postgres from Docker Compose. Tests use
their own database, created and migrated by the test setup. If Postgres is not
reachable, verify fails at once with "start Docker Compose first". Integration
test files run one at a time, and each test cleans the tables it writes.

---

## 6. Testing

Time comes from one `now()` source passed into core and the server functions.
With `TEST_MODE=1` (never set in production) a test-only route sets an offset
that is added to the real clock, so time keeps running while the end-to-end run
moves the date. A test of the timer running out advances the server offset and
the page's clock (Playwright's clock API) by 31 s instead of waiting.

The local side of the mail interface also keeps the last message per address in
memory, and a test-only route behind the same variable returns it; end-to-end
tests read magic links, verification links and reset links there, not from the console.

| What | Test kind | Notes |
|---|---|---|
| core (scoring, picking, date, timer, limits, isPlus) | Unit | Fixture pins from the prototype play-through (S2); boundary cases: 25 km, 33 s, the UTC−12/+14 edges, empty tier pool |
| geo engine (projection, km, hit, centres, map loading) | Unit, Node environment | Known places hit their region and country; sea pins snap within about 30 km; no DOM |
| geo view | Unit with a fake canvas where it pays; otherwise end-to-end | `destroy()` cleanup; tap returns lat/lon; zoom limits |
| Server functions | Integration against the test database | Auth, ownership, limits, resume, timing, idempotent webhooks, no-coordinate scans |
| Jobs | Integration | Run the job function directly, not through the scheduler |
| Screens and flows | End-to-end (Playwright), phone 390×844 and web 1366×800 | Rebuilt from the prototype's play-through checks (`made-in-ui`): every check that still applies becomes a test |
| Payments | Integration with signed sample webhook payloads; a test-mode purchase signed off by the owner | |
| Rooms | Integration (service with two clients) and end-to-end (two browsers) | |

CI: none in v1 (no remote repository is set up). `verify.sh` and `smoke.sh`
are the gates; CI is parked (section 8).

---

## 7. Implementation plan

Phases follow the milestones. M1, M2 and M4 are each split in two (1A/1B,
2A/2B, 4A/4B) to keep each phase at about 10 cards. Every phase ends
with a gate. "Runtime" marks a criterion `/review` runs instead of trusting
the log. Human-only steps are preconditions.

### Phase 1A: M1 platform and engine

| # | Task | Read | Done when |
|---|---|---|---|
| 1A.1 | Scaffold: TanStack Start (node-server: the Nitro preset set through the Nitro Vite plugin, built to `.output/server/index.mjs`), TypeScript strict, Tailwind v4, Vitest, ESLint with the section 4 boundary rules, `/api/health`, the three convention lines of §5 in AGENTS.md gotchas | §3.1, §4, §5 | `verify.sh` passes; runtime: `pnpm dev` serves `/api/health` with 200; a lint test file importing React from core fails lint |
| 1A.2 | Local services and the production image: Docker Compose with Postgres, Drizzle client and migrations, a small `health` feature that checks the database for `/api/health`, Sentry wired (no-op without a DSN), production Dockerfile, the Postgres check in `verify.sh` | §2 D4 D10 D11, §3.13, §5 | Precondition (human): a Docker-compatible runtime with `docker compose` running (the owner uses Kiri, not Docker Desktop). Runtime: with Compose up, health reports the database; the built image starts, runs migrations and answers health against the Compose Postgres; integration test setup creates the test database; with Postgres stopped, `verify.sh` fails with "start Docker Compose first" |
| 1A.3 | Guests: Better Auth with the Drizzle adapter, anonymous plugin, admin plugin, `nickname` on user, the client's one-time `signIn.anonymous()` | §2 D6, §3.2, §3.6 | Integration test: a page request with no cookie creates no user; anonymous sign-in creates a user and a session; with a session the client does not sign in again |
| 1A.4 | Vet `made-in-data` | §3.3, §3.11 | `/vet made-in-data` report written; a verdict that needs the owner is logged as a question and blocks only the cards that use that file |
| 1A.5 | Map build: copy `borders.topojson` to `data/`; build the packed map from `borders.topojson` with regions for every country; measure gzipped size against 254 KB; if over 381 KB gzipped (1.5× today's, OQ8), add card 1A.5b (country-only main file, one regions file per country, lazy loading) | §2 D18, §3.11, §4 | Ref: made-in-data. Build test: every country with regions in the borders file has them in the output; the measured sizes are logged on the card; 1A.5b is added only if the threshold is passed; the map is committed under `public/map/`, is served as a static file with its hash in the name, and is in the app image |
| 1A.6 | Vet `made-in-engine` | §3.11, §3.14 | `/vet made-in-engine` report written; a verdict that needs the owner is logged as a question and blocks only the cards that use that file |
| 1A.7 | Geo engine, copied into TypeScript: projection, km, `hit` with coastal snap, country centres, map loading; typed, DOM-free | §3.1, §3.11, §3.14 | Ref: made-in-engine. A test runs `hit` on all 1,326 entries in `docs/reference/made-in-prototype/data/entries.json` (base and origin) and logs on the card how many miss land or hit another country; a country the map lacks altogether is logged as a question for the owner, since no pin could be saved there. Unit tests in a Node environment: Atlanta hits Georgia, United States; Porto hits Porto, Portugal; a pin 10 km off a coast snaps to land; open ocean returns nothing |
| 1A.G | Phase 1A gate | | Gate steps logged |

### Phase 1B: M1 globe and UI kit

| # | Task | Read | Done when |
|---|---|---|---|
| 1B.1 | Vet `made-in-ui` | §3.12, §3.14 | `/vet made-in-ui` report written; a verdict that needs the owner is logged as a question and blocks only the cards that use that file |
| 1B.2 | Geo view, copied into TypeScript, and the Globe component, on a development page with Globe/Flat and zoom buttons; install Playwright and write `smoke.sh` | §3.1, §3.11, §3.14, §5 | Ref: made-in-engine. Unit test: `destroy()` leaves no listeners or frames. Runtime (`smoke.sh`): tapping a known screen point returns its lat/lon within 1°; zooming out goes below the fit size; switching to flat keeps the centre; in a production build every `/dev/*` page answers 404 |
| 1B.3 | UI kit: Sticker map tokens in the Tailwind theme and every component in §3.1, shown on a development gallery page | §3.12, §3.1, §2 D9 | Ref: made-in-ui. Runtime (end-to-end): the gallery renders every component at both viewports with no sideways scroll |
| 1B.4 | App shell and Today: views, tabs pill, sheets, toast, phone and web layouts, home globe spinning with flick | §3.12, §5 | Ref: made-in-ui. Runtime: `smoke.sh` passes with the new tests: Today renders at both viewports, the How to play sheet opens and closes, the globe fits the hero |
| 1B.G | Phase 1B gate (adds the first STANDARDS lines) | | Gate steps logged |

### Phase 2A: M2 daily round, rules and one entry

| # | Task | Read | Done when |
|---|---|---|---|
| 2.1 | Entries, categories and rounds schema; copy `entries.json` to `data/`; the seed script (descriptor to `label`, `isPerson` to `kind`, one category row per name with entries holding the slug, regions re-assigned by `hit`, differences printed); default settings row (with the round 1 date); add the seed step to `smoke.sh` | §3.3, §3.4, §3.10, §4 | Ref: made-in-data. Integration test: the seed loads 1,326 entries and is idempotent; every entry that misses land or hits a country other than the file's (base or origin) is `review` and listed on the card; Atlanta is in Georgia and Porto in Porto |
| 2.2 | Core scoring: `scoreGuess`, answers, points, 25 km rule, two answers best points (D15), hint cap, timeout, no pin | §3.4 | Ref: made-in-engine. Unit tests: the S2 fixtures; Danone pinned at Perpignan (42.6986, 2.8956) scores against Paris (633); a tie goes to the shorter distance |
| 2.3 | Core picking and dates: tier mix, at most 2 athletes, 180 day rule, longest-unused fallback with a flag, local-date check, ISO dates | §3.4 | Unit tests: 1,000 consecutive days of seeded picks never break the mix or the cap, and the test logs how many days are flagged; an empty tier pool falls back and flags; a tier with only athletes left, in a round that has two, takes the longest-unused brand of that tier and flags; dates at UTC−12 and UTC+14 accepted, one past rejected |
| 2.4 | Rounds step: pg-boss from a server start hook, auto-fill yesterday to 14 days ahead (nightly and at start), round numbers, skip locked days, re-pick `review` or `hidden` entries | §3.10 | Integration test: after a run on an empty table the rounds from yesterday to 14 days ahead exist with consecutive numbers; a locked day is unchanged; a second run changes nothing; a hidden entry is replaced in an editable round |
| 2.5a | `plays` and `guesses` schema; `startRound` (daily), `nextEntry`, `guess`; the `now()` source and the test clock (§6); the IP-country interface (development override locally); a bare page that pins and shows the points | §3.3, §3.4, §3.5, §6, §3.7, §3.13 | Integration: no-leak scan; a guess at 34 s scores 0; claimed points ignored; a second `guess` for one index is refused; `ipCountry` is stored. Runtime (end-to-end): a guest pins entry 1 and sees its points |
| 2.5b | The play screen and reveal for one entry: entry card, timer, pin, Lock it in, auto-lock at zero, reveal with marks, line and fit | §3.4, §3.12, §6 | Ref: made-in-ui. Runtime (end-to-end): a guest pins entry 1 and sees its reveal; with the server offset and page clock advanced 31 s and no pin, the reveal says "Out of time" |
| 2A.G | Phase 2A gate | | Gate steps logged |

### Phase 2B: M2 daily round, the full round

| # | Task | Read | Done when |
|---|---|---|---|
| 2.6 | The full round: five entries, pips, score chip, results (title, rows, grades), share text, Today's "See today's result", resume and the quit sheet (D16), `playResult` | §3.4, §3.5, §3.12, §5 | Integration: second `startRound` returns the same play and the next unguessed index; an entry left past its time scores 0; after a wait, `nextEntry` on a shown entry returns `msLeft` under 30 s; `playResult` is owner only and passes the no-leak scan. Runtime (end-to-end): a guest plays 5 entries, sees results, copies the share text; leaving and returning resumes |
| 2.7a | Hint: the free hint, then the Out of free hints sheet pointing to Plus. The Plus check is a stub `isPlus` that returns false, logged; 5.1 replaces it | §3.4, §3.5, §3.3 | Integration: a second hint without Plus is refused; a hinted right region scores 500; the no-leak scan covers `hint`; a brand with two countries returns both. Runtime (end-to-end): hint shows the country |
| 2.7b | Report: the `reports` table, the sheet, `reportAnswer`, 3 open reports move an entry to review | §3.4, §3.5, §3.3 | Integration: the third report flips status; the daily count limit refuses the next one. Runtime (end-to-end): the report button is used up after sending |
| 2.8a | Rollover: round number and date, next-round countdown, local-date check on start, How to play with credits, footer credits | §3.4, §3.12 | Integration: a client date outside the window is refused. Runtime (end-to-end): with the test clock past local midnight, Today shows the next round number |
| 2.8b | Home stickers from `homeStickers` (D21: one set per UTC day, no entry from yesterday's or any scheduled round) | §2 D21, §3.5, §3.12 | Ref: made-in-ui. Integration: no sticker from yesterday's round or any scheduled round; two callers on one UTC day get the same set. Runtime (end-to-end): stickers pop on the home globe, scatter on a hard flick and return |
| 2B.G | Phase 2B gate | | Gate steps logged |

### Phase 3: M3 super-admin

| # | Task | Read | Done when |
|---|---|---|---|
| 3.1 | Admin shell: magic link sign-in at `/admin/sign-in`, `ADMIN_EMAILS`, role guard on every admin function, the `auditLog` table, audit log writer and the Audit log screen | §3.6, §3.9, §3.13, §3.3, §6 | Integration: the data-driven refusal test covers every admin function; one change writes before and after; a listed email gets `admin`, another does not. Runtime (end-to-end): the owner signs in with the magic link read from the test-only route; a non-admin gets no admin page |
| 3.2 | Entries list with search and filters, and the Categories screen | §3.9, §3.3 | Integration: filters combine correctly; a category rename and reorder persist, and a rename leaves its entries in the category. Runtime (end-to-end): the owner filters to tier 1 athletes in Kenya |
| 3.3 | Entry create and edit with the map picker (base and founding place), region assigned by `hit`; hide and send to review | §3.9, §3.11, §3.3 | Integration: a saved entry's region equals `hit` at its coordinates; a point at sea or in another country is refused; hidden entries leave future auto-fills. Runtime (end-to-end): create an entry by picking a map point |
| 3.4 | CSV import (preview and row errors before saving) and CSV export | §3.9, §2 D22, §3.3 | Integration: a file with one bad row saves nothing and reports the row; export then import round-trips unchanged; a wrong `region` column is recomputed; a row that misses land or hits another country is reported |
| 3.5 | Logos (D24): storage interface (local disk), `entries.domain`, logo upload, domain field, logo preview and the no-logo filter in the entry editor, `/api/logo/<entryId>` (upload, else logo.dev, else 404), the per-entry "hide logo" switch (audited), the logo on the play card with initials as the fallback, the Logo.dev attribution line, the logos flag (on) | §2 D22 D24, §3.3, §3.5, §3.9, §3.13 | Integration (logo.dev stubbed): an upload wins over logo.dev; a brand with a domain gets the logo.dev image; an unknown domain or an athlete gets 404; nothing is written to disk for a logo.dev image; the no-leak scan finds no domain in any play response; with the flag off `nextEntry` returns no logo; with "hide logo" on, `/api/logo` returns 404, `nextEntry` returns no logo, and the audit log holds the change. Runtime (end-to-end, no `LOGO_DEV_TOKEN` set): the play card shows the uploaded logo for a brand that has one and initials for one that has none; without the token `/api/logo` serves uploads only and never calls logo.dev |
| 3.6 | Rounds calendar: next 60 days, swap, lock, regenerate, warnings, flagged days, read-only near days | §3.9, §3.4, §6 | Integration: swap keeps five entries and warns on a broken mix; regenerate skips locked; a change to a round dated today + 1 or earlier is refused; a lock on day 30 creates the round. Runtime (end-to-end, S5): an entry created in 3.3 and swapped into the day after tomorrow shows in that round once the test clock reaches it |
| 3.7 | Review queue: `review` entries, open reports and stale `checkedAt`; fix or reject in one step | §3.9 | Integration: fixing resolves every open report for the entry and returns it to `live` |
| 3.8 | Factcheck as a pg-boss job and a command, results in the review queue; it fills a missing brand `domain` from Wikidata's official website | §3.9, §3.10 | Ref: made-in-data. Integration with recorded Wikidata responses: a known mismatch lands in the queue; the cache prevents a second request; a brand with no domain gets the recorded website's domain, and a domain the owner set is left alone. The card logs how many brands got a domain from the first full run |
| 3.9 | Settings screen (live, no deploy) and Overview counts, database size and job queue | §3.9, §3.2 | Integration: a changed practice limit is what the next settings read returns, without a restart (5.2 enforces it); Overview counts match a fixture; database size and job queue are shown |
| 3.G | Phase 3 gate | | Gate steps logged |

### Phase 4A: M4 accounts

| # | Task | Read | Done when |
|---|---|---|---|
| 4.2 | Guest linking (before the sign-in methods, so no sign-up deletes a guest's plays): plays, guesses, reports move on sign-up (later cards add usage and room results), with the conflict rules | §3.6 | Integration, signing in through the real magic link endpoint, never by calling the move function (4.1a, 4.1b and 4.1c each add their sign-in method to this test): a guest's daily play and report belong to the new account; where both have the same round or report, the account's row stays |
| 4.1a | Player sign-in: the Save your progress sheet with the reason line, Google, then the magic link from 3.1; ask-on-need flow | §2 D6, §3.6, §6 | Runtime (end-to-end): a magic link, read from the test-only route, signs in; the reason line matches the trigger; a new account has the default nickname; the 4.2 linking test also passes for Google sign-up (Google's token exchange stubbed, no real Google keys needed); with no Google keys in the env the Google button is hidden and the magic link still works |
| 4.1b | Email and password: sign up with email verification, sign in, forgot password and reset, change password in Your account | §2 D6 D7, §3.6, §6 | Integration: password sign-in is refused until the email is verified; a wrong password is refused; a reset link works once and not after it expires; change password refuses a wrong current password; signing up with an email that already has an account does not create a second user. Runtime (end-to-end): sign up, verify through the link from the test-only route, sign out, reset the password through its link, sign in with the new one; the 4.2 linking test also passes for email-and-password sign-up sign-up |
| 4.1c | Facebook sign-in behind the `facebook` flag (off by default) | §2 D6, §3.6, §3.9 | Integration (Facebook's token exchange stubbed): with the flag off there is no Facebook button and the Facebook sign-in route refuses; with it on the callback creates a user, and signs in the existing user for a verified email that already has an account. With no Facebook keys in the env the button stays hidden even with the flag on. Runtime (end-to-end): the button shows only with the flag on and keys set; the 4.2 linking test also passes for Facebook sign-up |
| 4.3 | Your account sheet: nickname, sign out, delete account (subscription cancel stubbed until M6) | §3.6 | Integration: after delete the user is gone, plays and guesses remain with no user, reports and entitlements (where those tables exist) are gone |
| 4.4 | Streaks and Stats: `myStats`, tiles, last-rounds bars | §3.4, §3.12 | Integration: streak counts consecutive local days, breaks on a gap, guests have none. Runtime (end-to-end): Stats renders for an account |
| 4.5 | Today's leaderboard (accounts only, no banned) and "better than x%" on results | §2 D20, §3.5, §3.6 | Integration: guests and banned users never appear; percentile is hidden with no other players; equal totals rank by the earlier finish; a caller outside the top 50 gets their own row; an impossible date is refused |
| 4A.G | Phase 4A gate | | Gate steps logged |

### Phase 4B: M4 stats and admin players

| # | Task | Read | Done when |
|---|---|---|---|
| 4.6 | Nightly stats: the `entryStats` and `dailyStats` tables (revenue stays 0 until 6.2), the crowd line on the reveal, stale guest deletion | §3.6, §3.10, §3.3 | Integration: rollup numbers match a hand-made fixture; a second run changes nothing; guests whose last play, or creation if they never played, is 91 days old are deleted with the §3.6 treatment; one who played 10 days ago is kept |
| 4.7 | Admin Players: search, plays, reports, ban, unban, delete | §3.9 | Integration: a banned user drops off the leaderboard but can still play as a guest |
| 4.8a | Admin Analytics | §3.9 | Integration: each analytics query matches a fixture |
| 4.8b | Overview 30 day charts from `dailyStats` | §3.9 | Integration: the chart data matches a fixture |
| 4.9 | Email through Resend for every auth email (magic link, verification, password reset) when a key is set | §2 D7 | Integration (Resend's API stubbed, no real key needed): with a key set the mailer sends each auth email (magic link, verification, reset) to Resend with the right recipient and link, a Resend error is logged and surfaced, without a key it prints the link |
| 4B.G | Phase 4B gate | | Gate steps logged |

### Phase 5: M5 archive and practice

| # | Task | Read | Done when |
|---|---|---|---|
| 5.1 | Entitlements table and core `isPlus`; Archive list and replay with the 7 day rule | §3.3, §3.4, §3.5 | Integration: day 8 is locked without Plus and open with an `admin` entitlement; archive plays never count for streaks or the leaderboard. Runtime (end-to-end): replay a 3 day old round. Integration: the list keeps the first finished score after a replay; deleting a user removes their entitlements; with an entitlement a second hint in a round is granted |
| 5.2 | Brands practice: server picked and scored, the exclusion window (OQ9), 3 a day via the new `dailyUsage` table, which guest linking adds together | §3.4, §3.3, §3.6 | Integration: the fourth practice round in a day is refused without Plus; no practice entry is in yesterday's, today's or tomorrow's round; signing up adds the guest's usage to the account's; deleting a user removes their usage; with an entitlement the fourth practice round starts |
| 5.3 | Places practice: `placesSet`, `startRound` for places with the daily limit, core places scoring, `finishPlaces`, 1 country, 2 regions, 2 cities | §3.4, §3.5 | Ref: made-in-engine. Unit: a pin inside Kenya scores 1,000 for the Kenya card. Integration: places rounds count towards the 3 a day. Runtime (end-to-end): a places round finishes with no hint on the country card |
| 5.4 | Free-limit surfaces: Practice sheet with rounds left, locked archive rows to the Plus page, Plus page (prices read from the price settings, buying stubbed until M6); the price fields on the Settings screen | §3.12, §3.7, §3.9 | Integration: a price changed in Settings is the price the next Plus page read returns, and the change is in the audit log. Runtime (end-to-end): the Practice sheet shows rounds left; the fourth round opens Plus; a locked archive row opens Plus; buying as a guest asks for an account |
| 5.G | Phase 5 gate | | Gate steps logged |

### Phase 6: M6 Plus

| # | Task | Read | Done when |
|---|---|---|---|
| 6.1 | Paystack recurring rules: look up the current rules, write the findings, including which currency Kenya, Nigeria, Ghana and South Africa are each charged in, and whether a Paystack call returns a hosted manage-subscription link, and a recommendation into OQ3 | §3.7, §9 | OQ3 holds the findings with sources and a recommendation; precondition for 6.4: the owner's answer is logged |
| 6.2 | Stripe checkout and webhook: monthly, yearly, lifetime; the `payments` table, writes to it and `entitlements`, idempotent; revenue (US cents) and Plus buys in the nightly rollup; the Stripe setup command; the checkout amount from the price settings (inline `price_data`) | §3.7, §3.3, §3.10 | Integration: running the setup command twice (Stripe stubbed) creates the product once; after a price change in settings the next checkout session carries the new amount; a replayed webhook creates one entitlement; deleting a user keeps their payments with no user; a non-dollar payment rolls up in US cents. Runtime (end-to-end, Stripe stubbed): a checkout completed through a signed test webhook (a test secret, not a real key) unlocks the archive |
| 6.3 | Stripe billing portal and subscription lifecycle (renew, cancel, expire), refunds and chargebacks (refunds issued in the Stripe dashboard, OQ10) | §3.7, §3.3 | Integration with signed sample events: a renewal moves `activeUntil` on the same entitlement and adds one payment; a refund and a chargeback each revoke Plus; cancel keeps Plus to period end; expiry removes it; deleting an account cancels its subscription first |
| 6.4 | Paystack checkout and webhook: card subscriptions and lifetime; the Paystack setup command; a plan per price (found by name or created); the manage-subscription link in `billingPortal` | §3.7, §3.3, §9 | Precondition (human): OQ3 answered. Integration: running the setup command twice (Paystack stubbed) creates each plan once; after a price change the next checkout uses a plan with the new amount and running subscriptions keep theirs; a cancel event keeps Plus to the period end; a renewal moves `activeUntil` on the same entitlement; a refund and a chargeback each revoke Plus; replayed webhook is idempotent; verify-on-return and the webhook together create one entitlement; deleting an account cancels its subscription first. Runtime (end-to-end, Paystack stubbed): a payment completed through a signed test webhook (a test secret, not a real key) unlocks Plus |
| 6.5 | M-Pesa passes (30 and 365 days, Kenya only, KES prices from settings), nightly expiry and the 3-day reminder email | §2 D26, §3.7, §3.10 | Integration: a pass ends on its day; the reminder is sent once, 3 days before; a pass checkout from outside Kenya is refused; with no KES price set, no pass is offered |
| 6.6 | Provider by country with the switch on the plans page | §3.7 | Integration: KE, NG, GH, ZA see Paystack, others Stripe; the switch overrides; M-Pesa passes show for KE only, whatever the switch says |
| 6.7 | Admin Payments log; grant and revoke Plus by hand (`admin` provider, OQ7) | §3.9 | Integration: a grant shows in `isPlus` and the audit log; revoke ends it |
| 6.G | Phase 6 gate | | Gate steps logged |

### Phase 7: M7 rooms

| # | Task | Read | Done when |
|---|---|---|---|
| 7.1 | Rooms host check: is TanStack Start (Nitro) WebSocket support stable? Write the findings into OQ4 and offer `/decide` | §3.8 | OQ4 holds the findings and a recommendation; the owner's answer is logged before 7.2a |
| 7.2a | Create and join, app side: the `rooms` table, `createRoom`, `joinRoom`, room codes, tokens, the signed room fetch (`/api/rooms/room`) | §3.8, §3.3, §3.5 | Integration: a guest cannot host; a fifth player cannot join a Free room; a code clash is retried and a closed room's code can be reused; deleting the host keeps the room with no host; an unsigned room fetch is refused |
| 7.2b | The rooms service and the lobby: the service and its Dockerfile (in Compose unless OQ4 says otherwise), lobby with live player list and invite link | §3.8, §3.11, §4 | Integration: the rooms image holds the map. Runtime (end-to-end): two browsers meet in a lobby |
| 7.3 | Live play: the signed round fetch, service-held timer and entries, scoring with core, the per-entry scoreboard on the reveal | §3.8, §3.4 | Integration (service with two clients): both get the same entries; a late pin scores 0; a dropped player rejoins the same seat; a mid-game joiner waits for the next game; one player cannot start |
| 7.4 | Results: final standings, signed post to `/api/rooms/result`, the `roomResults` table, Play again (fetches a new round); guest linking covers room results | §3.8, §3.3 | Integration: an unsigned post is refused; deleting a user keeps their results with no user. Runtime (end-to-end, S7): two browsers finish a room and see the standings |
| 7.5 | Room rules: host hand-off, 30 minute empty close with the signed "closed" post, Plus size 12 and round choice (category, label, places, past daily) | §3.8 | Integration: host leaving promotes the next player; a Plus host's category round only has that category; a category with fewer than five eligible entries is refused; a past round not yet past everywhere is refused |
| 7.6 | Admin Rooms (live rooms and close, through the signed calls to the service) and the nightly close step | §3.8, §3.9, §3.10 | Integration: closing a room disconnects its players |
| 7.G | Phase 7 gate | | Gate steps logged |

### Phase 8: M8 ads and deploy

| # | Task | Read | Done when |
|---|---|---|---|
| 8.1 | Rewarded ad hints behind the ads flag: the one-time ad token from `hint`, `/api/ads/reward`, daily cap in `dailyUsage`, the 60 s hold while the ad plays and the restarted 30 s (D17, OQ12, OQ15); a test ad provider for development. First check Google's consent requirements for showing ads to players in Europe and log them | §3.4, §3.5, §2 D17 | Integration: a reused, expired or other player's token is refused; a second ad on one entry is refused; the cap holds; an accepted reward restarts the 30 s; an ad abandoned past 60 s times the entry out; the consent findings are logged; a Plus player is never offered an ad. Live ads wait on OQ5 |
| 8.2 | Legal pages (privacy, terms, refunds) and footer links | §3.12 | Runtime: pages render at both viewports. The owner approves the texts and gives the contact address at launch (8.7; moved by the owner 2026-12-13) |
| 8.2a | Legal texts and contact address on the Admin Settings screen (live, no deploy, audited), starting from the drafts | §3.9, §3.12 | Integration: a saved text and contact address are what the next legal page read returns, and the changes are in the audit log; saved text never renders as HTML. Runtime (end-to-end): a text changed in Settings shows on the privacy page without a restart |
| 8.3 | R2 storage behind the interface | §2 D22, §3.13 | Runtime (a local S3-compatible store standing in for R2; the real bucket and keys moved to 8.7 by the owner 2026-12-13): a file uploads through the R2 storage and is served through the interface |
| 8.3a | Ads: cancelling Leave keeps a running ad; a reward after the flag goes off mid-ad is still granted (owner 2026-12-13) | §3.5, §3.12 | Runtime (end-to-end, test ad provider): Leave then cancel, the ad finishes and the hint shows; a confirmed Leave ends it. Integration: the flag off between issue and reward still grants |
| 8.3b | Admin Rooms names the current host after a hand-on; a failed join over the network says the connection was lost | §3.8, §3.9 | Integration: after a hand-on the Admin Rooms read returns the new host. Runtime: the closed-by-admin text is unchanged |
| 8.3c | R2 storage: request timeout, pinned stand-in image, one config place | §2 D22, §3.13 | Integration: a bucket that never answers fails a read within the timeout and `/api/logo` answers |
| 8.4 | Host and deploy: the services on the chosen host (OQ6), migrations on deploy; load the content tables (`entries`, `categories`, `rounds`, `settings`) from a dump of the owner's local database, replacing what is there | §3.13, §3.9, §9 | Launch is Round 1 (OQ14): a Round 1 date on the Admin Settings screen (audited) that the round numbers count from; the owner sets it to the launch day in production at 8.7. Precondition (human): host account and server (the Google, webhook and Resend items moved to 8.7 by the owner). Runtime: health answers on the public URL; the production entry count and one spot-checked edited entry match local. Integration: a saved Round 1 date numbers that day's round 1 |
| 8.G | Phase 8 gate | | Gate steps logged |

### Phase 9: Preview and contests

| # | Task | Read | Done when |
|---|---|---|---|
| 9.1 | Preview mode: the `preview` setting; while on, playing needs an account, a guest gets the landing page, Plus checkout and ads are off | §3.15, §3.9, §3.7 | Integration: preview on, a guest's `startRound` and a checkout are refused and a signed-in player's round starts; preview off, a guest plays; the change is audited. Runtime (end-to-end): a guest on `/` sees the landing page and the sign-up, and after signing in plays today's round |
| 9.2 | Preview days: a day before the Round 1 date reads "Preview" instead of a number and is not in the archive; its plays are kept | §3.15, §3.10 | Integration: with the Round 1 date ahead, today's round has no number and the archive lists no Preview day; moving the date back numbers it and lists it. Runtime: the result screen shows "Preview" |
| 9.3 | Contests in Admin: the contest data, an Admin Contests screen to create, edit and list them (audited), the partner logo through the storage interface | §3.15, §3.9, §3.3 | Integration: a saved contest reads back; a last day before the first, winners per day other than 1 or 2, or a used code is refused; saves are in the audit log. Runtime: the screen at both viewports, screenshots named |
| 9.4 | The contest page and joining: a public page by code (partner, logo, prize, dates, terms, claim window), Join with its rules, the share link and the QR code | §3.15, §3.6 | Integration: an unverified, banned or other-country player is refused with a reason; a second join changes nothing; an ended contest refuses. Runtime (end-to-end): a player opens the link, joins, and the page shows them as a member; the QR code encodes the page's URL |
| 9.5 | The contest day board on the contest page | §3.15, §3.4 | Integration: a play started before joining is left off; an entry with an extra hint counts 0 while the daily score is unchanged; equal totals go to the earlier finish; a disqualified player is left off; the day follows the contest country's midnight. Runtime: the page shows today's board |
| 9.6 | Player views: places on the result screen, the Contests page, the warning before a hint that counts 0 | §3.15, §3.12 | Runtime (end-to-end): after the daily round the result screen shows the player's place in their contest; the Contests page lists it and an open one in their country; a member asking for a second hint sees the warning first. Screenshots at both viewports named |
| 9.7 | Settling winners and disqualifying: the job after a contest day ends, the days and winners on the Admin contest screen, disqualify with a reason | §3.15, §3.10, §3.9 | Integration (test clock): after the country's midnight the top N are settled, a previous winner of the contest is skipped, a re-run settles nothing twice; disqualifying a settled winner (audited, with the reason) passes the place to the next in line |
| 9.8 | Prizes: the admin enters a voucher or instruction per winner; the winner sees it on the contest page and gets it by email | §3.15, §2 D7 | Integration (mailer stubbed): saving a voucher sends one email to that winner; no other player's read of the contest contains it. Runtime (end-to-end): the winner sees the voucher and the claim window on the contest page |
| 9.9 | A reason on bans, seen only by the admin | §3.15, §3.6 | Integration: a ban saved with a reason returns it in the Admin player read and in no player-facing read |
| 9.10 | Remove Sentry (owner, 2026-12-17): the package, its setup on server and client, its settings, and its line in the privacy draft | §2 D10, §3.12 | `verify.sh` passes with no Sentry package or import left (a search of `src` and `package.json` finds none); the privacy draft names no error-report service. Runtime: the app boots and an error still reaches the server log |
| 9.G | Phase 9 gate | | Gate steps logged |

### Phase 9B: Polish from the owner's testing

| # | Task | Read | Done when |
|---|---|---|---|
| 9B.1 | Globe spin is smooth: profile the spinning globe and fix the lag the owner saw (2026-12-19) | §3.11, §3.12 | Runtime (end-to-end perf test, kept in the suite): the globe auto-spins and is dragged for 5 s while frame times are recorded with `requestAnimationFrame`; on the web profile the median frame is at most 17 ms, and with Chrome's CPU throttled 4x (the phone stand-in) the median is at most 33 ms and the 95th percentile at most 50 ms |
| 9B.2 | Start screen: the globe shows fast and never after the cards; globe and cards pop in with a playful grow-past-then-settle animation (owner, 2026-12-19) | §3.12 | Runtime (end-to-end, phone and web, screenshots): with the network slowed and the CPU throttled 4x, no start-screen card is visible before the globe is drawn; the time from navigation to the globe drawn is logged before and after the change; the globe and the cards play a scale pop (up past full size, then back to it, under about 400 ms) and play none with `prefers-reduced-motion: reduce`. |
| 9B.3 | Desktop: the Play screen's cards sit centred at the top and the bottom of the screen, not on the left (owner, 2026-12-19) | §3.12 | Runtime (end-to-end, screenshots): at the web viewport the top card's and the bottom card's horizontal centres are within 2 px of the viewport's centre, on the start screen, during a round and on the result; the phone layout is unchanged (its screenshots match). |
| 9B.4 | One colour for Play with friends: the button and the rooms pages it leads to use the same colour (owner, 2026-12-19) | §3.12 | Runtime (end-to-end, screenshots): the Play with friends button's background and the rooms page's main action and accent read the same computed colour on phone and web; the log names the colour chosen and why (the prototype first; else the owner's answer on this card). |
| 9B.5 | Brand logos missing on a friend's phone: reproduce on phone browsers, find the cause, fix it (owner, 2026-12-19) | §3.12, §3.4 | Runtime (end-to-end on Playwright's WebKit iPhone and Chromium Android profiles, against a local production build): every entry of a round shows its logo (the image loaded with a natural width above 0, or the designed fallback when an entry has no logo), and the log names the cause found and the device details from the owner's answer on this card. |
| 9B.5b | Landing page: the home stickers pop up on the preview globe, as on Today (owner, 2026-12-20) | §3.15, §3.5 | Runtime (end-to-end, signed out): stickers appear on the landing globe with the same name tags as Today's home globe (name tags, no logos), none under reduced motion; the same sticker layer and server function as Today are reused, not copied |
| 9B.6 | Analytics tells practice from real rounds: every figure can be read for daily, archive, practice and places plays, daily by default (owner, 2026-12-19) | §3.9 | Integration: each analytics query, given plays of all four modes, counts only the chosen mode, and with no mode chosen counts daily only |
| 9B.7 | Analytics redesign in the spirit of DataFast's dashboard: headline numbers with change against the previous period, one main chart, breakdown panels (owner, 2026-12-19) | §3.9, §3.12 | Runtime (end-to-end, phone and web, screenshots): a range picker (7, 30, 90 days); a top row of headline numbers (players, plays, new players, returning share, Plus starts), each with its change against the previous range; a main chart of daily players with plays; breakdown panels drawn as rows with a bar behind the label (countries with flags, devices, modes, contests); a live count of players in a round now |
| 9B.G | Phase 9B gate | | Gate steps logged |

### Phase 10: Edge and preview opening

| # | Task | Read | Done when |
|---|---|---|---|
| 10.0c | A ban writes its reason to the audit log (owner, 2026-12-19) | §3.9, §3.15 | Integration: a ban writes one audit row with its reason |
| 10.0d | Go-live: Admin conditions (date and time, sign-up count), "Go live now", a job that takes the site live (preview off, Round 1 that day, owner emailed, audited) | §3.15, §3.10, §3.9 | Integration: each condition takes the site live once; Runtime: the button confirms, then a guest can play |
| 10.0e | Landing page countdown to the go-live date | §3.15, §3.12 | Runtime: the countdown shows with a date and not without, phone and web |
| 10.1 | Edge: Cloudflare DNS and SSL, cache rules (assets and the map long, never HTML, server functions or admin), WebSockets for rooms, IP-country header wired to the interface | §3.13 | Precondition (human): domain and Cloudflare account. Runtime: response headers show the cache rules; the IP-country interface reads the header |
| 10.2 | Postgres backup to R2 by Dokploy's scheduled backup, monthly (`0 0 1 * *`, owner 2026-12-21, to keep R2 costs down; weekly or nightly later), the last 14 kept; last backup on Overview, read as the newest object in the bucket through the storage interface | §3.13, §3.9, §9 | Runtime: a backup lands in R2. Integration: Overview shows the newest object's time. The restore test moved to 11.2 (owner 2026-12-21) |
| 10.3 | ~~Uptime checks on health and the rooms service~~ dropped by the owner 2026-12-21; parked in §8 | §3.13 | none |
| 10.4 | Open the preview: sign-in email through Resend, partner logos in R2, guests see the landing page (split 2026-12-21: Google sign-in to 11.2, first contest to 11.0) | §3.15, §3.13 | Precondition (human): Resend and the R2 keys in production. Runtime: a logo through R2 served by `/api/logo`; health 200; a guest gets the landing page. Owner sign-off: a magic link arrived |
| 10.G | Phase 10 gate | | Gate steps logged |

### Phase 10B: Partner-ready (owner, 2026-12-21)

| # | Task | Read | Done when |
|---|---|---|---|
| 10B.1 | AdSense site verification: the publisher meta tag and ads.txt, with no ad script loaded (owner, 2026-12-21) | §3.5, §3.15, §2 D17 | Runtime (e2e, signed out): every page's `<head>` has `<meta name="google-adsense-account" content="ca-pub-2122729043211307">`; `GET /ads.txt` answers 200 `text/plain` with exactly `google.com, pub-2122729043211307, DIRECT, f08c47fec0942fa0`; no page requests `pagead2.googlesyndication.com` (ads stay off until launch and consent, 11.1) |
| 10B.2 | Contests are called Challenges everywhere players and partners see them (owner, 2026-12-21) | §3.15 | Every player-, partner- and admin-facing word says challenge, not contest: page text, headings, buttons, the Admin menu and screens, emails, the share text, the result screen, the landing page and the legal texts |
| 10B.3 | Disqualify reasons removed when the account is deleted, like ban reasons (owner, 2026-12-21) | §3.15, §3.6 | Integration: after a disqualified player deletes their account, and after the admin deletes it, no `contest.disqualify` audit row holds the admin's reason (the row keeps action, target and time); the same place as `scrubBanReason` does it, and the privacy text in `src/core/legal.ts` still matches what is kept. |
| 10B.4 | A short fact about each brand or athlete on the result screen (owner idea, 2026-12-21) | §3.3, §3.9 | Each entry can hold one short fact (one or two sentences, at most about 200 characters), editable in Admin → Entries |
| 10B.G | Phase 10B gate | | Gate steps logged |

### Phase 10C: The preview becomes a waitlist (owner, 2026-12-22)

| # | Task | Read | Done when |
|---|---|---|---|
| 10C.1 | The preview is a waitlist: joining gives one game, then the player waits for launch (owner, 2026-12-22) | §3.15, §3.3 | During the preview a signed-up player can play that day's daily round once (the full reveal and result screen as now); after it, and on every later visit, they get the waitlist screen (10C.2) instead of a new round |
| 10C.2 | Waitlist screen: the one game's score, the countdown to launch, the player's place on the list, and Share (owner, 2026-12-22) | §3.15 | The waitlist screen shows the player's score from their one game, the countdown to the go-live date (the existing countdown), "You're #N on the list" (N is the order of sign-up among accounts with a verified email; guests, banned and admin accounts are not counted), and a Share button: the phone's share sheet where there is one, else copy to clipboard, with the text "I scored <score> on GeoBrand, can you beat me?" and the site link (keeping the player's own ref link if 10C.3 gave them one is not needed) |
| 10C.3 | Promoter links: ?ref= links counted in Admin, so the owner sees what each promoter brought in (owner, 2026-12-22) | §3.15, §3.9 | A link with `?ref=<name>` (lower-case letters, digits and dashes, at most 32; anything else is ignored) is remembered from the first visit (first ref wins, kept 30 days) and saved on the account when that visitor signs up, and on their plays |
| 10C.3a | Play with friends is locked in the preview (owner, 2026-12-22) | §3.15, §3.8 | Integration test: creating and joining a room refused in the preview, allowed after go-live and for admins; runtime: the locked message on phone and desktop |
| 10C.4 | Launch email: at go-live, everyone on the waitlist is told the game is live, within Resend's free daily limit (owner, 2026-12-22) | §3.15, §3.6 | When the site goes live (by date, by count or Go live now), a job emails each waitlist account (verified email, not banned) once: GeoBrand is live and today's round is ready, with the link, and a line that they get it once because they joined the waitlist |
| 10C.5 | Challenges open at launch: during the preview their pages say when they start, and joining waits (owner, 2026-12-22) | §3.15 | During the preview a challenge's page and the challenges list show it as starting on the go-live date, and Join is closed (the join action refuses it too); the admin can still create and edit challenges |
| 10C.G | Phase 10C gate | | Gate steps logged |

### Phase 11: Launch

| # | Task | Read | Done when |
|---|---|---|---|
| 11.0a | Preview landing page on the web: card beside the globe, as Today (owner, 2026-12-21) | §3.12, §3.15 | Runtime (e2e, web profile): the landing card and globe sit side by side, as on Today; phone unchanged |
| 11.0b | Sign-in email: a clear Sent state, and Try again when sending fails (owner, 2026-12-21) | §3.6 | Runtime (e2e): Sending, then Sent naming the address with Send again; a failed or thrown send shows Try again and frees the button |
| 11.0c | Ban reasons removed when the account is deleted, so the privacy text stays true (from 10.G) | §3.15, §3.6 | Integration: after delete, no audit row holds the ban reason |
| 11.0d | A fact the admin cleared stays cleared (from 10B.G) | §3.3, §3.9 | Integration: a cleared fact is not filled again; an entry that never had one still is |
| 11.0e | Admin button on player pages for admin accounts (owner, 2026-12-22) | §3.9, §3.12 | Test: the link shows for an admin only; runtime: an admin clicks it and lands on Admin |
| 11.0f | Clear test data in Admin, preview only (owner, 2026-12-22) | §3.9, §3.15, §3.3 | Integration: non-admin accounts, plays, analytics, challenge joins and winners gone; entries, rounds, settings, challenges kept; refused after go-live |
| 11.0g | Challenge pages write dates as "31 January 2027" (from 10C.G) | §3.15, §3.12 | Unit test of the formatter; runtime: no ISO date on a challenge page |
| 11.0 | First real contest: partner prize agreed, contest made in Admin, its page checked (lawyer check dropped by the owner 2026-12-21) | §3.15 | Precondition (human): prize agreed. Owner sign-off: the contest page checked |
| 11.1 | Consent before ads for players in the EEA, the UK and Switzerland: Google's certified consent message (IAB TCF) before any ad request there (from 8.1) | §3.5, §3.15, §2 D17 | Precondition: the Google ad account approved (OQ5) and its GDPR message published. Runtime: no ad request before the consent answer from Germany; no message from Kenya |
| 11.2 | Launch checklist (was 10.5; spec section 15; was 8.7): final name, factcheck and empty review queue, 360 world-famous entries and spare brands beyond the 540 that 180 days need, keys for Stripe and Paystack (deferred from 6.2 and 6.4 by the owner on 2026-12-11): with test keys and the Stripe CLI, a test-mode purchase unlocks Plus through Stripe and through Paystack (S6); then live payments with one real purchase each and refund, restore tested, legal texts approved and the contact address set on the Admin Settings screen (moved from 8.2 by the owner 2026-12-13), ads approved or flag off, the Facebook app keys set and a real sign-in checked if the facebook flag is on (deferred from 4.1c by the owner on 2026-12-11), a logo.dev account with `LOGO_DEV_TOKEN` set in production (deferred from 3.5 by the owner on 2026-12-09) and the production URL verified in the logo.dev dashboard with the attribution link live, the KES pass prices set, the Round 1 date set to the launch day on the production Admin Settings screen (days before it stay as Preview, owner 2026-12-17), the preview turned off, 20 people first. Resend and the R2 bucket moved to 10.4 (owner 2026-12-17); Google sign-in moved to this card from 10.4 (owner 2026-12-21) | §9, §3.15 | Precondition (human): each item signed off by the owner (S9) |
| 11.G | Phase 11 gate | | Gate steps logged |

---

## 8. After v1 (parked)

| Item | Trigger that brings it back |
|---|---|
| Weekly and all-time leaderboards | Players ask for them, or day-7 return drops after the first month |
| Rooms on Cloudflare Durable Objects | One rooms server is not enough |
| App on Cloudflare Workers | Traffic grows across many regions |
| Hono API and a mobile app | A mobile app is planned |
| Sponsored logos | A brand asks to sponsor |
| Uptime checks on health and the rooms service (was 10.3, dropped by the owner 2026-12-21) | The game earns money, or an outage goes unnoticed |
| CI | A remote repository exists |
| Cloudflare Access in front of /admin | A second person gets admin access, or the admin is attacked |
| Languages other than English | A market asks for it |
| M-Pesa passes (card 6.5, D26, OQ11), parked by the owner 2026-12-12 | The owner asks for them, after launch |

---

## 9. Risks and open questions

### 9.1 Risks

| Risk | Mitigation | Checked by |
|---|---|---|
| Too few entries for the 180 day rule: 320 world famous for 360 slots, and 580 brands for the at least 540 brand slots the athlete cap forces | Fallback and flag (D19); the owner tops up world famous and brands before launch | 2.3, 3.6, 8.7 |
| The all-region map is too heavy on mobile | Measure; split loading if over the threshold | 1A.5 (and 1A.5b) |
| Re-assigned regions disagree with the data file | Seed prints every difference for the owner | 2.1 |
| Guest linking loses or duplicates plays | Linking test incl. the daily-once rule | 4.2 |
| Webhooks arrive twice or out of order | Idempotent on `providerRef`; replay tests | 6.2, 6.4 |
| Local-date window lets players play tomorrow early | That is by design (UTC+14); stickers and practice exclude the three-day window | 2.3, 2.8b, 5.2 |
| Wikidata rate limits during factcheck | Cache and wait between requests (as the prototype) | 3.8 |
| Paystack recurring rules differ from the spec | Checked first | 6.1 |
| Start's WebSocket support not stable | Separate rooms service (spec default) | 7.1 |
| Google OAuth needs app verification for production | Owner submits early in M8 | 8.4 |
| logo.dev's free plan: 500K requests a month, no storing logos on our server (a paid-plan feature), attribution required | The 24 h browser cache keeps it to about one request per player per logo per day; uploads cover brands logo.dev lacks; past the quota, logos fall back to initials until a paid plan or more uploads | 3.5, 8.7 |
| Local brands missing from logo.dev or Wikidata | The no-logo filter shows the gaps; the owner uploads those | 3.5, 3.8 |

### 9.2 Open questions

Still open (answered by the card that researches them):

❓ **OQ3 - Paystack recurring rules** (needed by 6.4): findings by 6.1 (2026-12-12, from web search result snippets only; no page was opened in full and no Paystack call was made).
- **Subscription channels.** Paystack's Subscriptions page says it supports "Card and Direct Debit (Nigeria) only". Mobile money authorizations are not reusable. So subscriptions are card only, which matches §3.7. Source: https://paystack.com/docs/payments/subscriptions/ and https://paystack.com/docs/v2/payments/recurring
- **M-Pesa.** Paystack's help centre says recurring payments are not supported with Pay with M-PESA at the moment and points to cards for subscriptions. So the M-Pesa passes must stay one-off, as §3.7 has them. No date for change was found. Source: https://support.paystack.com/hc/en-us/articles/9741649633052-Pay-with-M-PESA
- **Currency by country.** Paystack's settlement list by merchant country: Nigeria NGN and USD, Ghana GHS, Kenya KES and USD, South Africa ZAR. This is the currency of the Paystack account for that country, not of the player. A Chargebee guide adds that one account generally runs one currency, except Nigeria and Kenya, where USD can sit beside the base currency. I found no official table of charge currency per player country. Taking it as the account's country: Nigeria NGN (or USD), Ghana GHS, Kenya KES (or USD), South Africa ZAR. A third-party guide lists plan intervals daily, weekly, monthly, quarterly, annually, with minimum plan amounts about NGN 100, GHS 2, ZAR 1, KES 3 (old, unconfirmed). Sources: https://paystack.com/docs/v2/api/supported-currencies, https://support.paystack.com/hc/en-us/articles/360009882060, https://www.chargebee.com/docs/payments/paystack.html
- **Hosted manage link.** Yes. `GET /subscription/:code/manage/link` returns `data.link`, a Paystack-hosted page to update the card; `POST /subscription/:code/manage/email` emails it to the customer. One OpenAPI listing shows POST for the link; the docs and wrappers show GET. Source: https://paystack.com/docs/api/subscription/
- **Not confirmed.** Whether a subscription plan can be created in a currency other than the account's; whether one account can serve all four countries (Paystack accounts are per business country); the exact current fee and minimums. These need a check in the owner's Paystack dashboard or with Paystack support.
- **Recommendation.** Keep §3.7 as written: card subscriptions and lifetime through Paystack, M-Pesa as one-off passes, and the manage link in `billingPortal` through the GET call. Set the Paystack price settings only for the currencies the owner's account can charge (start with the owner's account currency, e.g. KES and USD if Kenya-registered) and hide Paystack plans for a currency with no price set, as is already done for the M-Pesa passes. Owner to confirm: which country the Paystack account is registered in, and which of NGN, GHS, ZAR, KES, USD it can charge.
➡️ Owner's answer is the precondition for 6.4; log it in 6.4's card with a date.
✅ **Owner's answer (2026-12-12):** Kenya account, charging KES and USD only. Recommendation accepted: Paystack plans are offered only in a currency with a price set.

❓ **OQ18 - Clerk or Better Auth** (needed by 10.4): the owner may move sign-in to Clerk. Until then everything is built on Better Auth (D6). Owner, 2026-12-17: keep Better Auth for now; the Google production client for 10.4 is made for Better Auth.
➡️ Decided by the owner before launch. Choosing Clerk means new cards for the move (sign-in methods, guest linking from 4.2, the admin role guard from 3.1, sessions), placed before 8.7.

❓ **OQ4 - Rooms inside the app or a separate service** (needed by 7.2a): filled in by 7.1.
➡️ Separate service in Compose (the spec's default) unless 7.1 finds Start's WebSocket support stable.
**Findings (7.1, 2026-12-12).** Read from the installed packages only; I ran no WebSocket connection and fetched no Nitro docs.
- Sourced: Nitro v3 is in public beta (nitro.build/blog/v3-beta), and TanStack Start has no documented WebSocket support on Nitro v3; community threads report socket handlers breaking between Start versions. This was read by the reviewer's web search, not by me.
- The app is on Nitro `3.0.261103-rc` (a release candidate), preset `node-server`, with `crossws` 0.4.17 and `h3` 2.0.8 under it. Nitro has a `features.websocket` switch (the older `experimental.websocket` is marked deprecated in its types). The node-server runtime attaches an upgrade handler when it is on, and the dev server does too. `vite.config.ts` does not turn it on today.
- `@tanstack/react-start` has no WebSocket support of its own; a socket would be a Nitro route handler beside Start's request handler, on the same Node process.
- Rooms keep timers, entries and players in memory (§3.8). Inside the app, every deploy or restart of the app drops every live game, and running two app instances would split a room between them. The app also runs the pg-boss jobs (`src/jobs.ts`). The host is answered in OQ6 (Dokploy on one European VPS), so today there is one app instance and no room is split between two. Every deploy still restarts the app and drops each live game, and that is the real argument against folding rooms into the app.
- Not confirmed: whether the pinned RC's upgrade handler holds up under Start's server entry in a production build (`.output/server/index.mjs`) and behind Cloudflare; both need a spike.
**Recommendation.** Keep the separate rooms service in Compose (§3.8, 7.2b as written). The RC status, the restart on every deploy and the in-memory state all count against folding it into the app, and the spec's signed server-to-server calls already assume two services. One VPS does not change this: it removes the two-instance split, not the restart. Revisit only if a spike on the production build shows sockets stable and deploys can be made not to drop live games.
➡️ Owner's answer is the precondition for 7.2a; log it in 7.2a's card with a date. Offer: `/decide` can record it as an ADR.
✅ **Owner's answer (2026-12-12):** separate rooms service in Compose, as recommended.

❓ **OQ19 - Play screen: Globe/Flat switch, zoom and reset buttons** (raised at 9B.G, 2026-12-20): §3.12 lists "Globe/Flat switch, zoom and reset buttons" on Play, but commit 9a9a88f (2026-12-15, "Game is always the globe") removed them; the play map is the globe only and zooms by pinch and wheel.
**Recommendation.** Accept the removal and edit the §3.12 line to say so, since the game is always the globe and the switch has nothing to switch. If the owner wants buttons for players without a wheel or pinch, add a zoom and reset pair as a new card.
➡️ **Answered (owner, 2026-12-15 and 2026-12-21):** removed; the game is always the globe. §3.12 edited.

❓ **OQ20 - What "the start screen" means for the web card layout** (raised at 9B.G, 2026-12-20): 9B.3 centred the top and bottom cards on the web viewport and read "the start screen" as the play screen before a pin. Today and the landing page, which 9B.2 also calls the start screen, still show their card beside the globe on the web.
**Recommendation.** Keep that reading: the play screen is centred, and Today and the landing page keep the card beside the globe, as in the prototype (§3.12, D2). Centre them too only if the owner asks.
➡️ **Answered (owner, 2026-12-21):** on the web the landing (preview) page puts its card beside the globe, as Today does; card 11.0a.

### 9.3 Answered (2026-12-07)

| # | Question | Answer | Applied in |
|---|---|---|---|
| OQ1 | Final name | "GeoBrand" stays the working title in config; decided before 8.7 | §3.4 share text, 8.7 |
| OQ2 | Logos at launch | Logos at launch, whichever way possible: owner upload, else logo.dev by domain, else initials (D24) | D24, §3.3, §3.5, §3.9, 3.5, 3.8 |
| OQ5 | Ad Manager | Apply once a public URL exists; ads flag off until approved | 8.1, 8.7 |
| OQ6 | Host | Dokploy on one European VPS | §3.13, 8.4 |
| OQ7 | Hand-granted Plus | `admin` provider on entitlements | §3.3, 5.1, 6.7 |
| OQ8 | Map split threshold | Split if over 381 KB gzipped (1.5× today) | 1A.5 |
| OQ9 | Practice and the three-day window | Brands practice and the Free room mix skip yesterday's, today's and tomorrow's entries | §3.4, §3.8, 5.2 |
| OQ10 | Refunds | In the Stripe and Paystack dashboards; the webhook revokes Plus | §3.7, 6.3, 6.4 |
| OQ11 | M-Pesa passes | Kenya only; KES prices in settings (with OQ17 no exchange-rate pricing is needed) (D26) | D26, §3.7, 6.5, 6.6 |
| OQ12 | Ad reward proof | One-time server token per entry, the browser's reward event, the daily cap | §3.5, 8.1 |
| OQ13 | Sticker harvesting | One set per UTC day for everyone, never an entry from yesterday's or any scheduled round | D21, §3.5, 2.8b |
| OQ14 | Launch numbering | Launch day is Round 1; local rounds dropped | 8.4 |
| OQ15 | Clock during an ad | Entry held open up to 60 s while the ad plays, one ad per entry, then 30 s restart | §3.4, 8.1 |
| OQ16 | Short pool | Mix and athlete cap always hold; the 180 day rule gives, day flagged | §3.4, 2.3 |
| OQ17 | Prices | Admin settings, not code (owner overrode the recommendation); shown and charged from the same setting (D25) | D25, §3.7, §3.9, 5.4, 6.2, 6.4 |

---

Tier: full. Review converged (`docs/PRD_REVIEW.md`, 3 rounds); owner answers applied (§9.3). Next: `scripts/run-tasks.sh` (OQ3 and OQ4 are answered later by cards 6.1 and 7.1).
