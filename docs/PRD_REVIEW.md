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
