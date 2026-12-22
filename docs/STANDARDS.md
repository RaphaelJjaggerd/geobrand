# Standards

Read by `/review`, not by `/task`. The implementer has the most context
pressure; the reviewer has a diff and nothing else, so judgement lives here.

Two rules decide what goes in this file:

- A **mechanical** rule (a banned API, a naming pattern, a file location, a
  required parameter) does not belong here. It becomes a check in
  `scripts/verify.sh` (lint rule, analyzer, grep, test). The phase gate does
  that conversion.
- A **judgement call** (consistency with surrounding code, whether an
  abstraction earns its place) belongs here, one line each, with an example
  if the line alone is ambiguous.

## Project standards

<!-- Added by the phase gate from repeated review findings. One line each. -->

- A PRD rule is loosened only as a logged deviation that names the sections and the real reason; check they really disagree before calling it an open question.
- A test fails when the thing it is named for breaks: no assertion that would still pass if the named case were missing (a hint test checks the country the hint names, not only that a hint line is there). The card's log lists each new test with how it was broken, one line per test, so a test never seen failing shows up as a missing line; one that was not is checked that way at review. A test for a done-criterion clause is broken and seen failing before the card closes: one logged as `not seen failing` is a `[must]` (8.3, 8.3a, 8.3b and 8.3c closed with such tests, and 8.3a's could not fail). The break must make the clause's own assertion fail, not an earlier one in the test, and a clause is broken on every project it runs on (9B.4's "did not re-break", 9B.5's break that stopped before the clause, 9B.5b's clause that failed on one project only).
- A test that something is absent, or fast, first waits for the state in which it would appear or run, and measures that wait instead of fixing it: a fixed `waitForTimeout` with nothing measured behind it, or a perf figure taken from a page that is not drawing, passes whether or not the thing works (8.3a's `toHaveCount(0)` passed because the sheet had not drawn yet; 9B.1, 9B.5b, and `today.spec.ts`'s reduced-motion case until 9B.G). Assert the thing happened (the globe turned, a sticker appeared in the motion half, and how long it took) before the absence or the number counts. A heading the server renders is visible before the app runs: wait for something only the client draws (10B.1).
- Before a log calls something an open decision, search the PRD for it (the section, the locked D-numbers and §9.3 Answered, where OQ4 and OQ6 sit; 7.1 called hosting undecided with OQ6 answered); a decision the PRD already made is followed, not retaken, and a field or rule that belongs to a later card is stubbed, not filled in early (5.3 restarted the 30 s against D17, logged "one hint per round" as open when §3.4 had set it, and 5.4 added KES fields ahead of 6.1).
- A card that adds a feature-shaped thing reads PRD §4 and puts it where §4 lists it.
- A card that adds or changes a screen or sheet reads §3.12, matches the prototype or logs the departure, and views a screenshot at phone and web before it closes; the card's log names the `Logs/screens/` files it viewed (`bash scripts/smoke.sh e2e/screens.spec.ts` makes them).
- A test for a done criterion meets the conditions the real app does: it goes in through the screen where the criterion is about the owner or a player, runs later than the data it reads was written, and uses the seeded or recorded data where the criterion names it (3.3, 3.4, 3.6 and 3.8 were returned for a direct action call, a frozen clock, an SQL insert and hand-written answers).
- A done criterion is covered clause by clause, and every thing it names is asserted (4.1a was returned for the clause "with no Google keys … plays and reports move", which no test checked; 4.1b's screen test moved a play but not the report it names). A gap written in the log does not stand in for the test, and where a criterion names a pairing or a position (the fact under its own row) the test asserts that pairing (10B.2 left the Admin and legal pages unswept; 10B.4 passed with two facts swapped).
- A type or list that already names a set of values (`Provider`, `PlusGrant['kind']`, `PAYSTACK_CURRENCIES`, `PLAY_MODES`, a schema's `enum:` list) is imported, not written out again as a string union, a second list or a `Record<string, string>` (6.6, 6.7, 7.2a, 7.5, 7.5b, 9B.6 and 9B.7 each had a copy; no lint rule can tell which string union stands for which type, so this stays a review line; the list lives in `src/core/` (`device.ts`, `play-mode.ts`) so the schema, the browser code and the tests all import it; check an import really cannot run the other way before writing a list out again, and say why in the log).
- A webhook or provider test uses the provider's documented payload, not a shape the builder invented, and says where it was read; a field the docs leave silent is listed for 8.7, not guessed (6.3 and 6.4 each had `[must]`s from `invoice.subscription`, a missing `plan`, and a string `amount`).
- A screen is matched to the prototype element by element, naming the prototype's class (`.daynum`, `.tag.pill`, `.pts`) for each piece you draw, not only checked for clipping; opening the prototype's files did not stop 7.3 and 7.4 reading a plain `.tag` or `.pts` as a pill. A place on a new screen reuses the shared helper another screen already has for it (7.5b's country shading drifted in a copy of practice's).
- A test that checks a figure compares it exactly; `toContainText('0')` matches the " / 5,000" beside it and passes whatever the total is (7.4). A date is a figure too (10C.1 accepted any date as the go-live date).
- A rule reached by more than one path is tested down each path: each way of going live, each way of deleting an account, each kind of play (11.0c, 10C.3 and 10C.4 were returned with one path tested).
- A send to an outside service that gets no answer may still have arrived: its test delivers, then loses the answer, and counts deliveries and the day's quota, not calls (10C.4).
- A connection the user does not control (a socket, a poll) is mended by the client when it drops without a reason, and the task has a test that cuts it; the service tests alone did not show that the browser never reconnected (found at 7.G).
- An audit row names its target as `<thing> <id>`, the same for create and change.
- A value from the address bar can be anything: a screen ignores it or goes back to a list, never to the bare error page. `verify.sh` wants an end-to-end case for each (`e2e/long-address.ts`, `e2e/invalid-search.ts`).
- A card closes only on a `verify.sh` run that passed as a whole. A test that fails in the full run and passes alone is a `[must]`: find the cause, do not rerun past it (8.4 was returned for this).
- Text that tells a player what the app does (legal pages, How to play) is checked against the schema and PRD §8's parked list before it is written (8.2 promised a deletion the app does not do and offered parked M-Pesa passes; 3.9c stated a fixed timer).
- Before writing a rule or a flow another feature already has, grep for it and import it: a ban "still in force", a ranked board, a logo upload and a round's name were each copied and then drifted (9.2 `roundName`, 9.3 logo upload, 9.4 ban rule, 9.5 ranking); a copy that cannot be avoided is logged with the reason (9B.2's entrance flow in `Landing.tsx` and `Today.tsx`, 9B.5's `logos-phones.spec.ts` copying `logos.spec.ts`, 9B.6's found/in-region share counted a third time, 9B.7's `firstPlays` all repeated one); the log says which copy it is and why.
- An end-to-end or screens case that seeds players, contests or plays removes them in a `finally` or before it runs, so later shots (Stats, Contests, the landing list) do not show another spec's fixtures (9.5, 9.6 and 9.7 left `shotboard-*`, `shotview-*` and `E2E*` rows behind).

## Smell baseline

Applies even when the list above is empty. Every item is a judgement call,
labelled "possible", never a hard violation. A project standard above wins
where they disagree.

- **Speculative generality**: a parameter, hook, interface or abstraction
  for a need the card did not have. Delete it; inline until a real need shows.
- **Duplicated code**: the same shape in two places in the diff. Extract once.
- **Mysterious name**: a name that does not say what the thing does or holds.
  Rename; if no honest name comes, the design is murky.
- **Shotgun surgery**: one logical change scattered across many files. Gather
  what changes together.
- **Middle man**: a class that mostly delegates. Cut it.
- **Primitive obsession**: a string or int standing in for a domain concept
  that deserves its own small type.
