# PRD review

Rounds on `docs/PRD.md`, newest last.

## Round 1 (reviewer, 2026-12-07)

Read: the whole PRD, `docs/BRIEF.md`, `docs/REFERENCES.md`, the tech spec v3,
and the prototype files the findings cite. Facts looked up are marked "Fact".
Not checked: whether Docker and pnpm are installed on this machine (the
commands were blocked in this session; Node is v26.3.1).

The PRD's own OQ1 to OQ10 stand as written and are not repeated here. The
earliest ones the plan hits: OQ8 (card 1A.5), OQ2 (3.5), OQ7 and OQ9 (5.1, 5.2).

### Must

1. `[must]` **The owner cannot sign in to the admin in M3.** §3.6, §3.9, cards
   3.1 to 3.9, 4.1. Phase 3 builds and end-to-end tests the admin (S5 in 3.6),
   but until 4.1 the only users are anonymous guests, and nothing says how
   the owner's user gets `role = 'admin'`.
   Fix: move the magic link sign-in (console link in development) into 3.1
   with a bare `/admin/sign-in` page; an `ADMIN_EMAILS` environment variable
   gives `admin` to a user created with that email. 4.1 keeps the player
   sheet, the ask-on-need flow and Google. Add the variable to §3.13.

2. `[must]` **End-to-end criteria exist before the end-to-end tooling.** §5,
   cards 1A.1, 1B.2, 1B.3, 1B.4. 1B.2 and 1B.3 are done on "Runtime
   (end-to-end)" checks, but Playwright is not in the 1A.1 scaffold and
   `smoke.sh` is written in 1B.4. Nothing says which database the end-to-end
   run uses or who starts the app.
   Fix: 1B.2 installs Playwright and writes `smoke.sh` (starts the app
   against its own seeded database, runs the suite at both viewports); 1B.4
   only adds tests. Say so in the §5 `smoke.sh` row.

3. `[must]` **S3 and the §5 scan contradict §3.5.** S3 says no response
   before a pin contains an entry's country; `hint` returns the country by
   design. The §5 row scans `homeStickers` for coordinates; stickers are
   positions (the prototype places them at the entry's real `lat, lon`,
   `home.js` line 18). A test written from either line fails on correct code.
   Fix: S3 and §5 read "no coordinates or region before the pin, and no
   country except from a hint the player spent, for the entries of the play";
   the `homeStickers` check is only "no entry from yesterday's, today's or
   tomorrow's round" (already in 2.8).

4. `[must]` **Rooms: nothing says how the entries and their answers reach
   the rooms service.** §3.1, §3.8, §3.5, cards 7.2, 7.3, 7.6. The service
   has no database and "talks to the app through signed tokens and one
   signed result post". If the round travels in the host token, the host's
   browser holds the answers (breaks principle 2). The same sentence also
   rules out what 7.6 and §3.10 need: the admin's live list and "close a
   room", and "rooms the service reported empty".
   Fix: tokens carry only room id, user id, nickname and role. Define the
   server-to-server calls, all signed with `ROOMS_SECRET`, in §3.5 and §3.8:
   the service fetches the round (entries with answers) from the app when
   the room starts and on Play again; posts the result; posts "closed" when
   a room has been empty 30 minutes (the app sets `closedAt`); the app asks
   the service for live rooms and tells it to close one. The nightly step
   then only closes rows left open for more than a day (a restart lost them).

5. `[must]` **Analytics by IP country has no data.** §3.3, §3.9, card 4.8.
   "Where players are from (IP country)" needs a stored country; no table has
   one (`plays` has `tz` only).
   Fix: add `plays.ipCountry` (nullable, two letters, set by `startRound`
   through the IP-country interface) and list it under "Changes from the
   spec's model". Move the IP-country interface from 4.8 to the card that
   writes `plays` (2.5), so the data exists from day one as the spec's
   "every pin, from day one" intends.

### Should

6. `[should]` **Running out of time with no pin has no server call.** §3.5,
   cards 2.5, 2.6. `guess` requires `lat, lon`. The prototype settles a
   timeout with a null guess ("Out of time", 0 points) and auto-locks a pin
   that was placed but not locked (`play.js` lines 46 and 85 to 98). Also
   unclear: `startRound` "returns the current entry" and `nextEntry` "sets
   `shownAt`", so which one starts the clock.
   Fix: `lat, lon` optional in `guess` (absent = timed out, 0); `startRound`
   returns the play id and the index to resume at, never an entry;
   `nextEntry` is the only call that shows an entry and starts its clock, and
   it first closes a shown entry whose time has passed as `timedOut` (D16).

7. `[should]` **The server clock must be replaceable in tests.** §6, cards
   2.5, 2.6, 2.8, 3.6, 4.4. "A guess at 34 s scores 0", streaks, the
   countdown and resume all depend on time. The S5 test in 3.6 plays
   "tomorrow's round", but tomorrow's date exists somewhere on Earth only
   from 10:00 to 24:00 UTC, so it fails for ten hours a day.
   Fix: one `now()` source passed into core and the server functions, with a
   test-only override the end-to-end run can set. Say it in §6.

8. `[should]` **Rounds have gaps a card would guess at.** §3.4, §3.9, §3.10,
   cards 2.4, 3.6.
   - A fresh database has no rounds until 03:00 UTC. Fix: the rounds step
     also runs once when the app starts.
   - `rounds.number` has no rule (the prototype counts from a fixed date,
     which §3.14 bans). Fix: a "round 1 date" in settings; number = days
     since it, plus 1.
   - The calendar shows 60 days, the job fills 14. Fix: say days 15 to 60
     show empty until filled, and a swap or lock on one creates the round.
   - Nothing stops a swap or regenerate on a round players are already on.
     Fix: a round dated today + 1 (UTC) or earlier is read-only.
   - An entry that goes to `review` or `hidden` while already scheduled.
     Fix: the rounds step re-picks that slot in unlocked rounds that are
     still editable; a locked day gets a calendar warning.

9. `[should]` **An account can see a round's answers, then play it as the
   daily.** §3.4, §3.5, card 5.1. With a local date of tomorrow (valid 14
   hours a day) today's round is "past" and can be replayed from the archive;
   the same account can then play it as the daily with yesterday's date and
   top the leaderboard.
   Fix: `startRound` refuses a daily play of a round the user already has any
   play of, and an archive play of a round whose date is not yet past
   everywhere (UTC−12). A second guest session still gets round this; the
   spec accepts that (its 7.3).

10. `[should]` **Create the guest from the browser, not on the first HTTP
    request.** §3.2, §3.6, card 1A.3. Fact: Better Auth's anonymous plugin
    signs in through the client call `signIn.anonymous()`. Creating a user
    for every cookieless request makes one row per crawler, uptime check and
    share-link preview.
    Fix: the app calls `signIn.anonymous()` once after load when there is no
    session; change 1A.3's test to match.

11. `[should]` **Guest linking: conflicts and one thing to verify.** §3.6,
    card 4.2. Not stated: what happens when the guest and the account both
    have a daily play for the same round (unique index), or both reported
    the same entry, and what happens to `dailyUsage`.
    Fix: the account's row wins and the guest's duplicate is deleted;
    `dailyUsage` is added together. Fact: `onLinkAccount` has a bug report
    of not firing for a Google link (v1.2.12), and the docs found do not
    cover magic link. So 4.2's test must sign in through both real flows,
    not call the move function directly.

12. `[should]` **Deleting users leaves rows undefined.** §3.3, §3.6, cards
    4.3, 4.6. "Keeps their guesses with `userId` null" does not say what
    happens to `plays` (guesses point at them), `payments`, `entitlements`,
    `reports`, or a running subscription. "Guests with no plays in 90 days"
    reads as "no recent plays", but 4.6 tests "a guest with no plays at
    all"; a guest who last played 100 days ago is undefined.
    Fix: on delete, `plays`, `guesses`, `payments` and `roomResults` keep
    their rows with `userId` null; `entitlements` and `reports` are
    deleted; a Stripe or Paystack subscription is cancelled first. Stale
    guest = anonymous, last play (or creation, if none) over 90 days ago;
    same treatment. Make 4.6's test say that.

13. `[should]` **Scoring needs the hit test, but core may import nothing.**
    §3.1, §4, cards 2.2, 7.3. The prototype's `settle` calls `km` and reads
    the pin's country and region from `hit`. With core and geo forbidden to
    know each other, the join would be written twice (app and rooms
    service), and 2.2's "Atlanta hinted 500" fixture cannot be a core unit
    test.
    Fix: let core import the geo engine (both are pure); drop "geo engine:
    core types only". One `scoreGuess(entry, pin, hinted, map)` in core,
    used by the app and the rooms service.

14. `[should]` **"Port" means two things.** D13, §3.11, cards 1A.7, 1B.2,
    `docs/REFERENCES.md`. The PRD says "ported" for the engine, whose
    reference mode is `reuse` (copy, change only what is wrong). In
    REFERENCES, `port` means "summarise, close the file, write fresh", which
    would lose the globe's behaviour.
    Fix: one line in §3.11: engine and data cards follow `reuse`; only
    `made-in-ui` is `port`. Rename 1A.7 and 1B.2 to "Geo engine: copy into
    TypeScript" or similar.

15. `[should]` **1A.5 cannot reuse the map builder as it stands, and carries
    a conditional second job.** D18, §3.11, cards 1A.5, 1A.7. Fact:
    `build-map.js` needs `tmp/full.geojson` (not in the repo) and the
    `mapshaper` package, and only emits regions for countries with entries.
    Fix: the card says what is reused (the projection and path packing,
    lines 51 to 80, with the name fixes) and what is dropped (`locate`, the
    full-detail file, the entries output), and names the decoder dependency.
    KISS: 1A.5 builds the all-region map and logs the size. The split files
    and lazy loading are a separate card that is added only if the size is
    over the OQ8 threshold; remove "(and lazy region loading if 1A.5 split)"
    from 1A.7.

16. `[should]` **The land-dot mask has two possible homes and the wrong
    card.** §3.11, §3.14. "Built in the browser or precomputed by the build
    step" is left open, and §3.14 gives it to 1A.7, which is the DOM-free
    card.
    Fix: the view builds it in the browser, as the prototype does; 1A.7
    removes it from the geometry, 1B.2 adds it to the view.

17. `[should]` **The vet cards have a done criterion they do not control.**
    Cards 1A.4, 1A.6, 1B.1. "No verdict needs an owner decision" cannot be
    made true by the card.
    Fix: "report written; a verdict that needs the owner is logged as a
    question and blocks only the cards that use that file".

18. `[should]` **Cards too big for one session.** §7.
    - 2.5: three server functions, the `plays` and `guesses` schema (named
      in no card), the whole play screen and the reveal. Fix: 2.5a schema,
      `startRound`, `nextEntry`, `guess` with a bare page that pins and
      shows the points; 2.5b the play screen and reveal from the prototype.
    - 2.7: hint and report share nothing. Fix: two cards.
    - 2.8: rollover, countdown, credits and stickers. Fix: stickers get
      their own card.
    - 4.8: analytics, Overview charts and the IP-country interface. Fix:
      the interface moves (finding 5); charts and analytics split.

19. `[should]` **Places practice: the Free limit and the rooms case.** §3.2,
    §3.4, §3.5, cards 5.3, 7.5. If places is client only, nothing counts it
    against the 3 a day. A Plus room can play places, and the rooms service
    scores with core.
    Fix: `startRound({ mode: 'places' })` checks and counts the limit and
    creates the play; the client reports the total, saved as untrusted. The
    places scoring (`whole` country or region) lives in core, so the browser
    and the rooms service run the same function.

20. `[should]` **Payment and email runtime checks need things the plan does
    not name.** §3.7, cards 4.9, 6.2, 6.4. A test-mode purchase needs the
    webhook to reach a local app. Stripe has `stripe listen`; Paystack has
    no forwarder, and there is no public URL until M8. "An email arrives"
    cannot be checked by an unattended review.
    Fix: 6.2 precondition (human): Stripe CLI logged in. 6.4 also confirms a
    purchase on return from checkout with Paystack's verify-transaction
    call, so the local run needs no webhook; the webhook is covered by the
    signed sample payloads. 4.9, 6.2 and 6.4 runtime lines become
    "Precondition (human): the owner signs off".

21. `[should]` **A rewarded web ad cannot be verified on the server.** D17,
    §3.4, §3.5, card 8.1, OQ5. Fact: Google Ad Manager says server-side
    verification is app only; on the web the reward is the browser event
    `rewardedSlotGranted`. So `/api/ads/reward` cannot be a Google callback.
    See owner question Q2. Also check in 8.1, before building: Google's
    consent requirements for showing ads to players in Europe.

22. `[should]` **Three done criteria that cannot be checked.** 5.4 ("the
    play-through's limit checks pass": name them: practice sheet shows
    rounds left, the fourth round opens Plus, a locked archive row opens
    Plus, buying asks for an account). 3.9 has no check for Overview counts
    (add: counts match a fixture). 3.2 has none for Categories (add: rename
    and reorder persist).

23. `[should]` **Docker is assumed, not checked.** §5, card 1A.2,
    `scripts/run-tasks.sh`. From 1A.2 on, `verify.sh` fails without Postgres
    from Compose, and the unattended loop does not start it.
    Fix: 1A.2 precondition (human): Docker Desktop installed and running;
    1A.2 adds the "start Docker Compose first" check to `verify.sh` (§5
    promises it, no card writes it).

24. `[should]` **6.1 should also settle Paystack's currencies.** §3.7, card
    6.1. Prices are in dollars. Fact: Paystack in Kenya takes KES and USD; a
    third-party page says USD works only in Kenya and Nigeria. Fact:
    Paystack's own help says M-Pesa cannot be charged again automatically
    (the PRD's pass design is right).
    Fix: add "which currency each of the four countries is charged in" to
    6.1's findings for OQ3.

### Minor

25. `[minor]` S2: "Prague for a Czech brand 900 to 999"; right country tops
    out at 990 (§3.4). Say 900 to 990.
26. `[minor]` D3: the "`node-server` target" is the Nitro preset set through
    the Nitro Vite plugin; the build is `.output/server/index.mjs` (checked
    against the hosting docs). Worth one line so 1A.1 and 1A.2 do not search.
27. `[minor]` `entries.json` has no `checkedAt`. Say what the seed sets, or
    all 1,326 entries open in the review queue as "older than a year".
28. `[minor]` The spec's Resend list includes receipts; the PRD is silent.
    Say the providers send receipts.
29. `[minor]` §3.14 last row: "passes 3 runs in a row" has no runner. Give
    it to the phase gate.
30. `[minor]` 8.2 reads §1.5 (non-goals), which has nothing on legal pages.
31. `[minor]` §3.2: the settings cache should be cleared on write, or 3.9's
    "the next `startRound`" test is flaky.
32. `[minor]` "Rate limited" (reports) names no mechanism. A per-user daily
    count in settings is enough on one instance.
33. `[minor]` 2.4 starts pg-boss "in the app": name where (a server start
    hook), and that `pnpm dev` must not start two.

### Owner

❓ Q1 - M-Pesa pass prices: §3.7 gives the passes no price, and neither the spec nor the prototype has one. Price the 30 day pass as the monthly plan and the 365 day pass as the yearly plan, in KES at a rate you set in settings?
➡️ Yes; one price ladder to explain, and the rate lives in settings so it changes without a deploy.

❓ Q2 - Ad hints without server proof: the spec says ad rewards are verified on the server, but Google gives web pages no way to do that (finding 21). Accept the browser's "reward granted" event, tied to a one-time token the server issued for that entry, with the daily cap as the limit on abuse?
➡️ Yes; the worst a cheater gains is a few extra hints a day on entries capped at 500, and the other choice is no ad hints at all.

Sources for the facts above:
- [Ad Manager help: rewarded ads, server-side verification is app only](https://support.google.com/admanager/answer/9116812?hl=en)
- [Google Publisher Tag: display a rewarded ad](https://developers.google.com/publisher-tag/samples/display-rewarded-ad?hl=en)
- [TanStack Start hosting guide](https://tanstack.com/start/latest/docs/framework/react/guide/hosting)
- [Better Auth anonymous plugin](https://better-auth.com/docs/plugins/anonymous)
- [Better Auth magic link plugin](https://better-auth.com/docs/plugins/magic-link)
- [onLinkAccount not triggered report (v1.2.12)](https://www.answeroverflow.com/m/1395219117732007996)
- [Paystack: Pay with M-PESA](https://support.paystack.com/en/articles/2128322)
- [Paystack Kenya pricing](https://paystack.com/ke/pricing)
- [Chargebee's Paystack page (currency note, may be dated)](https://chargebee.com/docs/payments/2.0/paystack.html)

must: 5, should: 19, minor: 9, owner: 2

## Round 1 (author, 2026-12-07)

All changes are in `docs/PRD.md`. Split cards are numbered 2.5a/b, 2.7a/b,
2.8a/b and 4.8a/b, so other card numbers did not move.

1. Applied: magic link and `ADMIN_EMAILS` in 3.1; 4.1 keeps the player sheet and Google.
2. Applied: Playwright and `smoke.sh` move to 1B.2.
3. Applied: S3 and the §5 scan reworded.
4. Applied: tokens carry no entries; signed calls in §3.5 and §3.8. Added to the fix: the service also fetches the room (mode, size, timer) when first opened, since it must enforce the size in the lobby and the token does not carry it.
5. Applied: `plays.ipCountry`; the IP-country interface moves to 2.5a.
6. Applied.
7. Applied: `now()` source; the override is a test-only route behind `TEST_CLOCK=1`.
8. Applied. Two changes to the fix: the rounds step fills from yesterday (UTC), because players behind UTC need that round on a fresh database; and S5 in 3.6 swaps into the day after tomorrow and advances the test clock, because the new read-only rule blocks "tomorrow". The seed sets the round 1 date to the day before seeding.
9. Applied. "Any play" is worded "any other play", so resuming the daily still works.
10. Applied.
11. Applied. The Google flow in 4.2's test runs the real callback with only the token exchange stubbed, so it can run unattended.
12. Applied. `dailyUsage` is deleted too, and `rooms.hostId` is nulled.
13. Applied.
14. Applied. D13's "Ported" is left as it is (locked decision); §3.11 states the mode.
15. Applied: `topojson-client` replaces `mapshaper`; the split is card 1A.5b, added only if needed.
16. Applied.
17. Applied.
18. Applied.
19. Applied: `finishPlaces` is the call that saves the total.
20. Applied.
21. Applied the facts and the consent check. How a web reward is accepted is left to Q2, now a precondition of 8.1.
22. Applied. 3.9 no longer tests through `startRound`'s practice check, which does not exist until 5.2.
23. Applied.
24. Applied.
25 to 33 (minor): applied, all trivial. 26 is noted on card 1A.1; D3 is unchanged.

Disputed: none. Open for the owner: Q1 (M-Pesa pass prices), Q2 (ad reward proof).

## Round 2 (reviewer, 2026-12-07)

Read: the whole PRD, round 1, `docs/BRIEF.md`, `docs/REFERENCES.md`, the tech
spec v3, `scripts/verify.sh`, `scripts/run-tasks.sh`, and the prototype's
`game.js`, `geo.js`, `play.js`, `rooms.js`, `archive.js`, `stats.js` and
`data/README.md`. Facts looked up are marked "Fact".
Not checked: whether Docker, pnpm and the Stripe CLI are installed
(`docker`, `pnpm`, `stripe` and `node` were all blocked in this session
again), so finding 23 of round 1 still rests on the human precondition.

Round 1's fixes are all in the PRD and hold together. Round 1's Q1 and Q2
are still open and are not repeated (see finding 4).

### Must

1. `[must]` **A guess has nowhere to live before it is made, and a practice
   play has nowhere to keep its five entries.** §3.3, §3.5, cards 2.5a,
   2.6, 2.7a, 5.2, 8.1. `shownAt` and `hinted` are columns of `guesses`,
   but §3.5 says `guess` "saves the guess", so between `nextEntry` and
   `guess` there is no row to hold the clock start (D16 resume, the 33 s
   check), the spent hint (2.7a), or the restarted clock (D17). Separately,
   `plays.roundId` is null for practice and no column holds the picked
   entries, so `nextEntry` cannot know what entry 2 of a practice play is.
   Nothing stops `guess` being sent twice for one index either.
   Fix: say in §3.5 that `nextEntry` inserts the guess row (`shownAt` set,
   the rest null), `hint` sets `hinted` on it, `guess` fills it once and
   refuses a row already filled; add unique `(playId, idx)` to §3.3. Add
   `plays.entryIds` (int[5], nullable; set by `startRound` for practice,
   null where `roundId` gives the entries) and list it under "Changes from
   the spec's model", as the brief requires for any model change.

2. `[must]` **`dailyUsage` is tested before it exists, and no card creates
   it.** §3.6, cards 4.2, 5.2. 4.2's done criterion says "usage is added",
   but the first card that needs the table is 5.2 (phase 5), and no card
   names creating it. 4.2 cannot pass as written.
   Fix: 5.2 creates `dailyUsage` and extends guest linking with the "added
   together" rule and its test; drop `dailyUsage` from 4.2's task and done
   line (as 4.2 already does for room results, "and later").

3. `[must]` **Seven cards create a table without being told to read its
   columns.** §3.3, cards 2.7b (`reports`), 3.1 (`auditLog`), 4.6
   (`entryStats`, `dailyStats`), 5.2 (`dailyUsage`), 6.2 (`payments`), 7.2
   (`rooms`), 7.4 (`roomResults`). AGENTS.md has the builder read only the
   sections on the card, so each of these would invent its schema.
   Fix: add §3.3 to the Read column of those seven cards, and name the
   table in the task text where it is missing (3.1, 4.6, 5.2, 6.2, 7.2,
   7.4).

### Should

4. `[should]` **Round 1's owner questions live only in this file.** §3.5,
   §3.7, §9.2, cards 6.5, 8.1. §3.7 still gives the M-Pesa passes no
   price, card 6.5 has no precondition for it, and §3.5 and 8.1 point at
   "Q2 in `docs/PRD_REVIEW.md`", a section the builder never reads.
   Fix: copy Q1 and Q2 into §9.2 as OQ11 and OQ12 (and Q3 below as OQ13);
   point §3.5 and 8.1 at OQ12; add "Precondition (human): OQ11 answered"
   to 6.5 and §9 to its Read column.

5. `[should]` **Delete and stale-guest rules must be re-applied by every
   later table, and only 7.4 says so.** §3.3, §3.6, cards 4.3, 4.6, 5.1,
   5.2, 6.2, 7.2, 7.4. 4.3 and 4.6 are built in phase 4; `entitlements`,
   `dailyUsage`, `payments`, `rooms` and `roomResults` arrive later, and
   nothing tells those cards to revisit delete.
   Fix: state the §3.6 rules in §3.3 as foreign key actions (`on delete set
   null` for `plays`, `guesses`, `payments`, `roomResults`, `rooms.hostId`;
   `on delete cascade` for `entitlements`, `reports`, `dailyUsage`). Then
   each table carries its own rule, 4.3 and the nightly delete are one
   `delete from user`, and each later card adds one line to the delete
   test.

6. `[should]` **2.1's main check is circular, and misses cannot fail it.**
   §3.3, cards 2.1, 3.3, 3.4. "Every entry's own coordinates hit its
   stored region" is always true when the region was just assigned by that
   hit. Fact: `hit` returns null for a point more than about 30 km from any
   land outline, and a feature with an empty region for a country drawn as
   one shape (`geo.js` lines 57 to 59 and 98 to 105). The PRD does not say
   what the seed stores in either case.
   Fix: the seed stops with a list when an entry's coordinates (base or
   origin) hit nothing, or hit a country other than the file's; an empty
   region is allowed only where the map has no regions for that country.
   Done criterion: those two counts are zero, plus named fixtures (Atlanta
   is Georgia, Porto is Porto). Card 3.4: the CSV import recomputes
   `region` and `originRegion` with `hit` and never trusts the column, and
   applies the same two refusals per row.

7. `[should]` **Nothing says where the data and the built map live, or how
   the browser and the two images get the map.** §3.11, §4, cards 1A.2,
   1A.5, 1A.7, 2.1, 7.2. Fact: `entries.json` and `borders.topojson` exist
   only under `docs/reference/made-in-prototype/data/`; §4 puts them in
   `data/`, and no card copies them. The built map must be a file the
   browser fetches (cached long, 8.5) and that the app server and the rooms
   service load from disk, and the plan does not say whether it is
   committed or built in the Dockerfile.
   Fix: 1A.5 copies `borders.topojson` to `data/`, writes the built map to
   one committed path, and serves it as a static file with a content hash
   in its name; 2.1 copies `entries.json` to `data/`; both Dockerfiles copy
   the built map. Committing it keeps the image build free of the map
   tooling.

8. `[should]` **Room codes run out.** §3.3, §3.8, card 7.2. Fact: the
   prototype's code is one of 4 words and a number from 10 to 99, so 360
   codes (`rooms.js` line 8). With `rooms.code` unique over all rows,
   `createRoom` fails for good after 360 rooms, and a stranger can try
   every code in a minute.
   Fix: keep the `WORD-NN` look with a word list of at least 200 (18,000
   codes); make the code unique among open rooms only (`closedAt` is
   null); `createRoom` retries on a clash.

9. `[should]` **Rooms: five cases a card would guess.** §3.8, cards 7.2,
   7.3, 7.5.
   - A player's connection drops (a phone locks). Fix: reconnecting with
     the same token rejoins the same seat; entries missed score 0.
   - Someone joins while a game is running. Fix: they wait in the lobby
     and play from the next game.
   - How many players to start. Fix: 2, as the prototype (`rooms.js` line
     17).
   - A Plus host's category or label round. Fix: five entries drawn at
     random from that category or label, no tier mix, the three-day window
     still excluded (OQ9); the choice is refused if fewer than five are
     left.
   - A Plus host's "past daily round". Fix: only a round whose date is past
     everywhere (UTC−12), the same line as the archive rule, or a room
     shows today's answers.

10. `[should]` **A hint for a brand with two countries.** §3.4, §3.5, card
    2.7a. "Returns the country" does not say which. Fact: the prototype
    shows every right answer's country, "X or Y", and jumps the map to the
    first (`game.js` line 20, `play.js` lines 56 and 74).
    Fix: `hint` returns the list of distinct countries; say so in §3.4 and
    §3.5.

11. `[should]` **Archive replays and the score the list shows.** §3.4,
    §3.5, card 5.1. `plays` is unique only for daily, so an archive round
    can be played many times; `listArchive` returns "their scores" without
    saying which. Fact: the prototype keeps a played row tappable
    (`archive.js` lines 9 to 10 and 16 to 19).
    Fix: replays are allowed; the list shows the score of the user's first
    finished play of that round (the daily one if there is one), so a
    replay with known answers does not raise it.

12. `[should]` **How the owner's content reaches production.** §3.9,
    §3.13, card 8.4. From M3 the admin is "the only way to change entries",
    so by M8 the true content (entries, categories, settings, locked
    rounds) is in the owner's local database. 8.4 only checks health, and
    a fresh seed in production would lose every edit.
    Fix: 8.4 loads production from a dump of the local database's content
    tables (`entries`, `categories`, `rounds`, `settings`); done when the
    production entry count and a spot-checked edited entry match local.
    Also move the launch preconditions that the risk table hangs on 8.4
    into its precondition line: Google OAuth production client and
    verification, live webhook endpoints in Stripe and Paystack, the
    Resend sending domain.

13. `[should]` **Payments: three things 6.2 to 6.4 would guess.** §3.3,
    §3.7, cards 4.6, 6.2, 6.3, 6.4.
    - "Idempotent on `providerRef`" covers one event, not a renewal. Fix:
      one `entitlements` row per subscription (`providerRef` is the
      subscription id; a renewal moves `activeUntil`); one `payments` row
      per charge (`providerRef` is the charge or invoice id).
    - OQ10's recommended answer has the refund webhook revoke Plus, but no
      card handles or tests a refund or a chargeback. Fix: add both events
      to 6.3 and 6.4 with a test each (applies if OQ10 is "yes").
    - `dailyStats.revenue` is one number over several currencies. Fix:
      store it in US cents, other currencies converted at the rate held in
      settings on the day.

14. `[should]` **Categories: the link between the two tables is not
    stated.** §3.3, cards 2.1, 3.2. Fact: `entries.json` holds `category`
    as a display name ("Cars and transport"; all 746 athletes are
    "Sport"). If `entries.category` keeps the name, 3.2's rename must
    rewrite every entry.
    Fix: the seed creates one `categories` row per distinct name;
    `entries.category` holds the category's slug, which a rename does not
    change.

15. `[should]` **The leaderboard leaves three choices open.** §3.5, §3.6,
    cards 4.1, 4.5. Fix: equal totals rank by the earlier `finishedAt`;
    the response is the top 50 plus the caller's own row and rank; a new
    account's nickname defaults to the Google name or the email's first
    part, can be changed in Your account (4.3), and need not be unique.

### Minor

16. `[minor]` Read columns: 1B.3 cites "every component in §3.1" but reads
    only §3.12 (add §3.1 and §2 D9); 2.5a builds the IP-country interface
    described in §3.7 and §3.13 (add §3.13).
17. `[minor]` S4 says "one daily play per local date"; the rule (§3.4) is
    one per round. An account that moves its date can play two rounds in
    one real day. Word S4 as the rule.
18. `[minor]` §3.8 and §3.13: name the two rooms variables (the service's
    address for the app, and the public WebSocket address for the browser)
    next to `ROOMS_SECRET`, so 7.2 and 8.5 use the same names.
19. `[minor]` §3.5 `leaderboard({ date })`: say the date passes the same
    "exists somewhere now" check as `startRound`, or D20's "today only" is
    not enforced.

### Owner

❓ Q3 - Home stickers can be harvested: `homeStickers` sends about 60 names with their true positions per call, so calling it again and again collects the answer to nearly every entry, including rounds already scheduled for next week (D21 only keeps out three days). Make the set the same for everyone for a whole UTC day, and also leave out every entry in a round that is already scheduled?
➡️ Yes; the home screen looks the same, a caller learns at most 60 answers a day, and none of them is in a coming round.

must: 3, should: 12, minor: 4, owner: 1

## Round 2 (author, 2026-12-07)

All changes are in `docs/PRD.md`.

1. Applied: `nextEntry` inserts the guess row, `hint` and `guess` fill it; unique `(playId, idx)`; `plays.entryIds`.
2. Applied: 5.2 creates `dailyUsage` and extends guest linking; 4.2 no longer tests usage.
3. Applied.
4. Applied: Q1, Q2 and Q3 are now OQ11, OQ12 and OQ13 in §9.2, unanswered. 2.8b also gets "OQ13 answered" as a precondition, as 6.5 and 8.1 do for theirs.
5. Applied: foreign key actions in §3.3; each later card adds its line to the delete test.
6. Applied. The two refusals also cover the admin entry form (3.3), so all three ways of saving a location behave the same.
7. Applied: the built map is committed under `public/map/`, with its hashed name in a module in `shared/geo`.
8. Applied.
9. Applied.
10. Applied.
11. Applied.
12. Applied.
13. Applied. Two additions: 6.2 adds revenue and Plus buys to the nightly rollup, since `payments` does not exist at 4.6; OQ10 is now needed by 6.3, not 6.7.
14. Applied.
15. Applied.
16 to 19 (minor): applied, all trivial. The rooms variables are `ROOMS_URL` and `ROOMS_WS_URL`.

Disputed: none. Open for the owner: OQ11 (Q1, M-Pesa pass prices), OQ12 (Q2, ad reward proof), OQ13 (Q3, home stickers), alongside OQ1 to OQ10.

## Round 3 (reviewer, 2026-12-07)

Read: the whole PRD, round 2, `AGENTS.md`, `docs/REFERENCES.md`,
`scripts/verify.sh`, `scripts/run-tasks.sh`, the prototype's `game.js`,
`geo.js` (lines 50 to 110), `data/README.md`, `pipeline/build-map.js`,
`pipeline/group.sh`, and counts taken from `entries.json`. Facts looked up are
marked "Fact"; anything from memory and not looked up is marked "Unverified".
Not checked: whether Docker, pnpm and the Stripe CLI are installed (`docker`
and `pnpm` needed approval in this session, a third time), and nothing here
was run: the seed finding (3) is reasoned from the files, not measured.

Round 2's fixes are all in the PRD and hold together. OQ1 to OQ13 stand as
written and are not repeated. Nothing found blocks a card outright; the
findings below are things a card would otherwise guess.

### Should

1. `[should]` **The athlete cap and the 180 day rule cannot both hold for
   long, and the fallback does not say which one gives.** §3.4, D19, §9.1,
   card 2.3. Fact: by tier, `entries.json` has 320 world famous (172
   athletes, 148 brands), 474 well known (217 and 257) and 532 local heroes
   (357 and 175). "At most 2 athletes" means at least 3 brands a day, so
   540 different brands every 180 days out of 580. A random picker runs a
   tier out of brands long before that. D19 only covers "a tier's pool is
   empty"; it is silent when the pool still has athletes but the round
   already has two.
   Fix: say in §3.4 that the cap and the tier mix always hold and the 180
   day rule is the one that gives: the fallback takes the longest-unused
   entry of that tier that keeps the cap, and flags the day. Add that case
   to 2.3's tests, and run 2.3's "1,000 picks" as 1,000 consecutive days so
   the test logs how often a day is flagged. Change the §9.1 row and 8.7's
   "360 world-famous entries": the tight pool is brands (580 for 540
   slots), not only tier 1.

2. `[should]` **No function returns a play's own results.** §3.5, cards 2.6,
   4.4, 5.1. Today's "See today's result", the pips and score chip after a
   resume, the Results screen after a reload, and the share text all need
   the finished guesses of a play. `startRound` returns only an id and an
   index; `guess` returns one reveal once.
   Fix: add `playResult({ playId })`, owner only: the reveal of every
   filled guess row and the total; nothing for a row not yet filled. Add it
   to the §5 no-leak scan and to 2.6's task.

3. `[should]` **The seed stops on a refused entry, and nothing says what
   the card does next.** §3.3, D18, cards 1A.7, 2.1. Fact:
   `borders.topojson` is the simplified file (5%, islands under 150 km²
   removed, `group.sh` line 16); the prototype assigned regions with the
   full-detail borders, which are not in the repo. Entries sit in Monaco,
   Hong Kong (3), Singapore (5), Luxembourg (2), Antigua and Barbuda,
   Barbados and Saint Lucia, the places most likely to miss or to snap to a
   neighbour. If one does, 2.1's "no entry misses land or hits another
   country" cannot be met, and a `reuse` card may not edit the data.
   Fix: measure it early: 1A.7 gets a test that runs `hit` on all 1,326
   entries (base and origin) and logs the count that miss or land in
   another country. In 2.1 a refused entry is imported with `status =
   'review'` and listed, not a stop: it stays out of rounds and the owner
   moves its pin in the admin (3.3). 2.1's done line becomes: 1,326 loaded,
   the refused ones are `review` and listed on the card, and the named
   fixtures pass.

4. `[should]` **The browser is never told how much time is left.** §3.5,
   cards 2.5a, 2.5b, 2.6, 8.1. `nextEntry` returns the entry but no clock.
   On a resume in the middle of an entry (D16) the timer bar has to start
   part-way, and after an ad hint it has to restart (D17).
   Fix: `nextEntry` and `hint` return `msLeft` from the server's clock; the
   timer bar counts down from that, never from the browser's own start
   time. 2.6's resume test checks `msLeft` is under 30 s after a wait.

5. `[should]` **The test clock: frozen or offset, and how the timer tests
   pass.** §6, cards 2.5a, 2.5b, 2.8a, 3.6. "Fix or advance the date" lets
   a card freeze time, which stops the 30 s check, pg-boss and session
   expiry from behaving.
   Fix: the override is an offset added to the real clock, so time keeps
   running. For "at zero the reveal says Out of time" (2.5b), the test
   advances the server offset and the page's clock (Playwright's clock API)
   by 31 s instead of waiting.

6. `[should]` **End-to-end tests cannot read a magic link from the
   console.** §3.9, §6, cards 3.1, 4.1. Both cards sign in "with the
   console link"; Playwright does not see the server's output.
   Fix: the local side of the mail interface also keeps the last message
   per address in memory, and the test-only route (behind `TEST_CLOCK=1`,
   which then wants a wider name such as `TEST_MODE=1`) returns it.

7. `[should]` **`smoke.sh` starting and stopping the app by hand is fragile
   on this machine.** §5, card 1B.2. Fact: the repo runs under Git Bash on
   Windows 11 (`run-tasks.sh` line 15). Unverified: killing `pnpm` there
   leaves its child `node` holding the port, so a second run fails.
   Fix: Playwright's `webServer` setting starts and stops the app (built,
   with the test mode on); `smoke.sh` only creates and migrates its
   database, seeds it once the seed exists (2.1), and runs `playwright
   test`.

8. `[should]` **Integration tests share one database.** §5, §6, card 1A.2.
   Vitest runs test files in parallel by default, so two files writing
   `plays` or `rounds` at once fail at random.
   Fix: one line in §5: integration test files run one at a time (or one
   database per worker), and each test cleans the tables it writes.

9. `[should]` **Plus perks are granted in M5 and M6 but only the archive is
   tested.** §1.4 S6, §3.4, cards 2.7a, 5.1, 5.2, 8.1. 2.7a is built before
   `isPlus` exists (5.1), and no later card checks that Plus lifts the hint
   limit, the practice limit, or hides ads.
   Fix: 2.7a stubs the Plus check behind `isPlus` and logs the stub. 5.1
   adds: with an entitlement a second hint is granted. 5.2 adds: with an
   entitlement the fourth practice round starts. 8.1 adds: a Plus player is
   never offered an ad.

10. `[should]` **Which day a daily count belongs to.** §3.3, §3.4, cards
    2.7b, 4.6, 5.2, 8.1. `dailyUsage.date` (practice rounds, ad hints), the
    report limit and `dailyStats.date` each say "a day" without saying
    whose.
    Fix: the limits use the player's local date, the same checked
    `clientDate` as the round (a player who moves their date gains at most
    two extra days of allowance; accepted, like the second guest session).
    `dailyStats.date` is the UTC day of `startedAt`; the 03:00 job rolls up
    the UTC day that just ended and writes it with an upsert, so a re-run
    changes nothing.

11. `[should]` **Where the plan prices live at the providers.** §3.7, §3.9,
    cards 5.4, 6.2, 6.4. Stripe subscriptions need Price objects and
    Paystack subscriptions need Plans; nothing creates them, and the admin
    setting "prices shown" could then differ from what is charged.
    Fix: 6.2 and 6.4 each ship an idempotent setup command that creates the
    products, prices or plans in the account the keys point at (Stripe by
    lookup key, Paystack by plan name), and checkout finds them by that
    key. The prices shown come from one plan table in code, not settings;
    drop "prices shown" from the Settings screen. Only the M-Pesa rate
    stays in settings (OQ11).

12. `[should]` **A Paystack card subscriber has no way to cancel.** §3.5,
    §3.7, cards 6.1, 6.4. `billingPortal` returns a Stripe portal link "or
    pass details for Paystack"; 6.4 tests a renewal but no cancel.
    Unverified: Paystack has a call that returns a hosted "manage
    subscription" link.
    Fix: 6.1 confirms that call and adds it to its findings; `billingPortal`
    returns that link for a Paystack subscription; 6.4 adds a test that a
    cancel event keeps Plus to the period end.

13. `[should]` **How the rooms service is built is not said.** §3.1, §4,
    cards 1A.1, 7.2. `rooms/` imports `src/core` and `src/shared/geo`, has
    its own Dockerfile and no database, but nothing says whether it is a
    second package or a second entry point, or which WebSocket library.
    Fix: one package and one lockfile; `rooms/` is a second entry point
    with its own build script that bundles core and the geo engine into one
    file for its image; the library is `ws`. Say it in §4.

14. `[should]` **7.2 is two sessions.** Card 7.2 holds the table, two
    server functions, codes, tokens and the signed fetch, and also the new
    service, its Dockerfile, its Compose entry and the lobby screen.
    Fix: 7.2a, the app side (table, `createRoom`, `joinRoom`, codes,
    tokens, `/api/rooms/room`), keeps the integration tests that need no
    service. 7.2b, the service and the lobby, keeps "the rooms image holds
    the map" and the two-browser check.

15. `[should]` **The backup is built before the host is known.** §3.13,
    cards 8.3, 8.4, OQ6. 8.3 does not say what makes the backup. A pg-boss
    job needs `pg_dump` of the right version inside the app image.
    Unverified: Dokploy has scheduled database backups to S3-compatible
    storage, which would cover R2 with no code.
    Fix: move the backup half of 8.3 after 8.4. If the host is Dokploy, use
    its backup, and Overview's "last backup" reads the newest object in the
    bucket through the storage interface; build the job only if the host
    has none.

### Minor

16. `[minor]` §3.9 Overview lists database size and job queue under M3, but
    3.9 only tests "counts". Add them to 3.9's task and done line.
17. `[minor]` §5 says the conventions (zod, money, dates) live in "AGENTS.md
    gotchas", which is empty and has no card. 1A.1 adds the three lines.
18. `[minor]` §3.11: the server "loads the same file from disk", but the
    path differs between `pnpm dev` (`public/map/`) and the built app. Name
    one variable (for example `MAP_DIR`, default `public/map`) that both
    Dockerfiles set.
19. `[minor]` §5 `smoke.sh` row says "its own seeded database" from 1B.2;
    there is no seed until 2.1. Say "seeded once 2.1 exists".
20. `[minor]` 2.4 starts pg-boss "from a server start hook". Unverified
    whether Start's Nitro build runs a start hook in `pnpm dev`. Let the
    card fall back to starting it once from the server entry, guarded by a
    global, and log which it used.

### Owner

❓ Q4 - Launch day is Round 1: card 8.4 copies your local settings and rounds to production, so the first public round would carry whatever number local testing had reached by M8, and the share text shows it. Reset at launch, so the first public day is Round 1 and the rounds from local testing are dropped?
➡️ Yes; "#1" on the first shared results reads as a launch, and it is one step in 8.4.

❓ Q5 - The clock while an ad plays: D17 says nothing pauses the 30 s and a verified ad hint restarts it, but the ad itself takes time, so the entry can time out (score 0) before the reward arrives. Hold the entry open while an ad is playing (one ad per entry, for at most 60 s), then restart its 30 s when the reward is granted, or time it out if the ad is abandoned?
➡️ Yes; otherwise the ad hint fails whenever the ad outlasts the time left, and one ad per entry with a 60 s limit keeps it from becoming a pause button.

must: 0, should: 15, minor: 5, owner: 2

## Round 3 (author, 2026-12-07)

All changes are in `docs/PRD.md`.

1. Applied: the mix and cap always hold, the 180 day rule gives; 2.3, the §9.1 row and 8.7 updated.
2. Applied: `playResult`. The no-leak scan now covers the play's unguessed entries, since a reveal holds answers by design.
3. Applied. Two additions: the review queue (§3.9, 3.7) also lists `review` entries, or a refused entry with no reports would never appear; and 1A.7 raises a question if the map lacks a country altogether, since no pin could then be saved there.
4. Applied.
5. Applied.
6. Applied: the variable is now `TEST_MODE`.
7. Applied.
8. Applied: one file at a time.
9. Applied.
10. Applied. To count reports by local day, `reports.clientDate` is added (listed under model changes) and `reportAnswer` takes `date`.
11. Applied. This departs from the tech spec, which lists "prices shown" under Settings; §3.7 says so.
12. Applied: 6.1 confirms the Paystack call, which is still unverified.
13. Applied.
14. Applied: 7.2a and 7.2b.
15. Applied: 8.3 is R2 storage only; the backup is 8.4b, after the deploy. Dokploy's backup feature is still unverified, so 8.4b checks it.
16 to 20 (minor): applied, all trivial.

Q4 and Q5 are not answered. They are copied into §9.2 as OQ14 and OQ15, with preconditions on 8.4 and 8.1, as round 2 did for earlier questions.

Disputed: none. Open for the owner: OQ1 to OQ15.
