# made-in-ui  (vetted 2026-12-08, mode port)

## Summary
The clickable prototype's markup, CSS and player flow: every screen and sheet
PRD §3.12 lists is there. It is a good specification of look and flow. The code
is throwaway (DOM ids, HTML strings, localStorage, bots, sample numbers), so
every file is summarised and written fresh. No question for the owner.

All findings come from reading the code. Nothing was run in a browser.

## Files
"Port" means summarise the pattern and write fresh. Paths are under
`docs/reference/made-in-prototype/`.

| File | Verdict | Pattern to take | Cards | Notes |
| --- | --- | --- | --- | --- |
| index.html | port | Screen and sheet inventory, copy text, inline SVG icons, one dialog shell with a title per sheet | 1B.3, 1B.4, 2.x, 4.x, 5.x, 7.x | F1, F14 |
| styles/base.css | port | Fixed-height shell, each view scrolls; `container: app` with the web layout at 900 px; map full-bleed with floating cards; `--dock-h` places the map buttons; sheets bottom on phone, centred on web | 1B.3, 1B.4, 2.5b | F2, F3, F15 |
| styles/sticker.css | port | Tokens (ocean `#3d6bff`, lime, pink, sun, paper, ink, coral, mist; 3 px edge, 4 px hard drop, 16 px radius), component looks, per-view background, animations | 1B.3 | F2, F3, F15, F16 |
| src/app.js | port | View switch (scroll to top, repaint), tabs state, one sheet at a time (scrim and Escape close it), one toast (2.6 s), 700 ms count-up off under reduced motion, next-round countdown | 1B.4, 2.8a | F4, F5 |
| src/features/home.js | port | Stickers: at most 6, one per 500 ms, near side and right of the globe, kept apart, 3 to 4.8 s life; scatter above spin speed 0.45, return when idle; none under reduced motion | 1B.4, 2.8b | F6 |
| src/features/play.js | port | Phases guess then reveal; 100 ms timer, low at 5 s, auto-lock at 0; pin label; hint order (free, Plus, sheet); reveal wording, marks, fit; map insets from the cards | 2.5b, 2.6, 2.7a, 2.7b, 8.1 | F7, F8, F9 |
| src/features/results.js | port | Results tag, title, rows and grades, share text, "See today's result", practice sheet wording, "Again" by mode | 2.6, 5.x | F10 |
| src/features/archive.js | port | Row: day number, round, date, then score, Play or Plus; a locked row toasts and opens Plus | 5.1, 5.4 | F11 |
| src/features/stats.js | port | Four tiles, last-rounds bars with the number on top, leaderboard with your row lit and a note per state | 4.4, 4.5 | F5, F12 |
| src/features/plus.js | port | Plan buttons (single choice, middle one preselected), perks, buying asks for an account first | 5.4, 6.x | F5 |
| src/features/account.js | port | Ask for an account only when needed, with a reason line, then carry on with what the player was doing | 4.1a, 4.3 | F5 |
| src/features/rooms.js | port | Start or join, lobby rows with Host or Ready, start disabled under 2 players, scoreboard after each entry, final standings and place title | 7.2b, 7.3, 7.4 | F13 |
| tools/play-through.py | port | The flow checks, at frame, web and phone sizes | 1B.2, 1B.4 onward | F17 |

## Fixes
Do-not-port notes. The rows of PRD §3.14 still apply and are not repeated.

- F1 index.html:13-17, 187, 210, 243 - prototype-only pieces (Phone/Web switch, "Prototype:" notes, "Reset this prototype") and sample values in the markup -> leave out; the credits line of §3.12 is not in the prototype, so take it from the PRD.
- F2 base.css:9, 90-98; sticker.css:166-169, 183 - phone frame and view switch styles -> leave out.
- F3 sticker.css:53-57 (`.search`), 25 (`.next`), 11 (`.muted`), base.css:75 (`.results .stats`) - rules no screen uses -> leave out. The later "override" blocks (203-214) should be folded into the rules they override.
- F4 app.js:83-84 - round number and date are set once at load and go stale after midnight -> derive them with the countdown (2.8a).
- F5 app.js, stats.js, plus.js, account.js - `localStorage` state, sample stats and players, fixed prices, name-only sign-in -> server data, Better Auth, price settings.
- F6 home.js:18 and 34-47 - an empty sticker pool throws (`c.lat` of undefined) and the frame loop never stops -> do nothing for an empty set; cancel the frame and timeouts on unmount.
- F7 play.js:81-84 - the ad countdown is never cancelled: close the sheet or leave, and it still closes whatever sheet is open and hints whatever entry is current -> tie it to the entry and cancel it (8.1).
- F8 play.js:44 - the prototype pauses under a sheet, so time never ran out with one open. With the server clock (D17) it can: auto-lock must close the Hint or Leave sheet -> handle it in 2.5b/2.6.
- F9 play.js:134 - the report is marked sent before anything is sent, and the reason and note are dropped -> send both; disable the flag only on success (2.7b).
- F10 results.js:23, 36 - invented "better than x%"; when the clipboard fails the share text only shows in a 2.6 s toast -> real number or nothing (4.5); leave the text somewhere it can be copied (2.6). Share text follows §3.4.
- F11 archive.js:6 - lists only 30 days, while its note says any past round can be replayed -> page through `listArchive` (5.1).
- F12 stats.js and index.html:140 - `role="img"` on the bars hides the scores from screen readers -> a list, or a label that includes the numbers.
- F13 rooms.js - bots; leaving a game from play keeps `room` and its timers alive; an empty join code invents a room; the `?room=` invite link is never read -> real service; leaving the game leaves the room; require a code; open the join from the link (7.2b).
- F14 index.html:28, 59 (with play.js:62), 200 - `aria-label="Account"` hides the shown name; the pips label sits on a plain `div`; the dialog never takes, traps or returns focus (only text inputs get it) -> drop the first label, give the pips a role, use a dialog that manages focus (1B.3).
- F15 base.css:57 and 86 - the toast (z 20) sits under the scrim (z 30), so "Type a name first." is hidden behind the sheet -> toast above the scrim.
- F16 index.html:5 uses `viewport-fit=cover` but only the tabs respect the safe area -> add the insets to the dock, sheets and header.
- F17 play-through.py - fixed waits (§3.14), a check that cannot fail (line 65, `or True`), an empty loop (line 39), a hard-coded `/usr/bin/google-chrome`, entry names from the hard-coded daily list -> wait for state, seed the entries, assert the total again.

## Adaptation
- `window.MI`, `data-act` delegation, `data-bind` and `onView` painters become React components, props and routes.
- CSS variables become the Tailwind theme (1B.3). Keep ocean as 6-digit hex (see the `made-in-engine` report).
- "made in" (logo, "Made In Plus", share text) comes from the name in config (OQ1).
- Bricolage Grotesque is loaded from Google Fonts (index.html:7-8); serving it from the app avoids a third-party request. 1B.3 decides.
- Ink text on the ocean background (`.page-note`, 14 px) is about 4.3:1, just under 4.5:1. The look must match, so it is noted, not changed.
- `src/boot.js` and `build.py` are outside the scope and not needed.

## Tests
`tools/play-through.py` is the only test. Not run: Python Playwright is not
installed here and the script points at a Linux Chrome. Bring the checks, not
the code: stickers pop, scatter on a flick and return; the globe sits between
the cards; zoom goes out past the default; hint caps at 500; second hint opens
the sheet; report disables the flag; results total adds up; daily counts once;
places have no hint or report; leaving asks first; day 8 locked; buying asks
for an account; no hints in a room; no sideways scroll.

It drives the map through `window.__mi` (`jump`, `locate`, `zoomBy`,
`setFirst`). The end-to-end setup (1B.2) needs a test-only equivalent.
