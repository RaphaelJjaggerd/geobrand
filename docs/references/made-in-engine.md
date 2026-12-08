# made-in-engine  (vetted 2026-12-08, mode reuse)

## Summary
The globe engine, its colours and the rules: four plain-JavaScript files. The
geometry, drawing, gestures and scoring are sound and worth copying. The fixes
are in the map view (cleanup and three edge cases) and the parts the PRD already
replaces. No owner decision is needed.

## Files
Paths are under `docs/reference/made-in-prototype/src/`.

| File | Verdict | Notes |
| --- | --- | --- |
| geo.js | fix | F1 |
| map-view.js | fix | F2 to F5 |
| skin.js | keep | Colours match what map-view.js reads |
| game.js | fix | F6. Reuse only the parts listed under Adaptation |

## Fixes
- F1 geo.js:107-144 `landMask`, `isLand`, `landDots` - build the mask on a DOM
  canvas inside the geometry file (PRD §3.14) -> move these three to the geo
  view. 1A.7 leaves them out of the engine; 1B.2 adds them to the view.
- F2 map-view.js:235-318 - nothing removes the `ResizeObserver`, the window
  `resize` listener, the three animation loops, the element listeners or the
  canvas and pin elements -> add `destroy()` that cancels `anim`, `spinId` and
  `flingId`, disconnects, removes every listener and removes what it appended
  (1B.2).
- F3 map-view.js:62 `unproject`, flat - a tap beside or above the flat map
  (possible once zoomed out) returns a longitude past ±180 or a latitude past
  the map's edge, which would be sent as a pin -> return `null` when the map x
  is outside 0..W or y outside 0..H, as the globe branch does off the sphere.
- F4 map-view.js:228-233 `fit`, flat - centres on the great-circle midpoint and
  sizes by great-circle distance, so two far places can fall off screen. Tokyo
  and Atlanta on a 390 px wide free area put Tokyo at x = 401 -> in flat mode,
  take the centre and the size from the two `toMap` points (larger of the x and
  y extents against `aw()` and `ah()`).
- F5 map-view.js:215-221 `setMode`, 234 `reset` - a running `animateTo` keeps
  the mode it started in, so after a switch it moves the other mode's centre;
  neither call stops a fling -> cancel `anim` and `flingId` (set it to 0) in
  both.
- F6 game.js:43-44, 90 - "athlete" is `g === 'Sport'`, the prototype's category
  -> use the entry's `kind` (PRD §3.3).

## Adaptation
All files: ES modules in TypeScript, no `window.MI`, `window.SKIN`, `MAP` or
`COMPANIES` globals. `noUncheckedIndexedAccess` is on, so indexed reads need
assertions.

Geo engine (1A.7):
- `geo.js` becomes a factory over a loaded map (`{W, H, top, bottom, C, R, O}`), so the browser, app server and rooms service pass their own copy; `maxN` is per instance, not a module variable.
- Map loading is new code: the reference only reads a global.
- `C` is now empty and every shape is in `R` (1A.5). The code handles that unchanged.
- The coast snap (`SNAP`, 30 map units) is about 33 km at the equator and shrinks with latitude (Mercator), about 17 km at 60°. Keep it (PRD §3.4 names the prototype's snap); pick the 10 km coast test point below 70°.

Geo view (1B.2):
- Takes the geo instance as an argument.
- `reduce` (line 11) calls `window` when the module loads, which breaks a server render: read it inside `createMap`.
- `landMask`, `isLand`, `landDots` come here from `geo.js` (F1).
- `.pin` and `data-map-ui` need the CSS and attributes from `made-in-ui` (`base.css` 20-24, `sticker.css` 62-64).
- `skin.js`: export the style object; `home()` becomes the home Globe component's options (`zoom: false, fill: 0.47, tilt: 18`, spinning). `sea` must stay equal to the ocean token (1B.3).
- `locate` is a test hook; keep it for `smoke.sh`.

Core (2.2, 5.3):
- Reuse `answers`, `countries`, `points`, `settle`, `grade`, `title`, `RULES`, `TIER`, `places`, `pickPlaces` and the `ini` helper.
- `settle` becomes `scoreGuess(entry, pin, hinted, map)` and calls `hit` itself (PRD §3.4); map the short field names (`c`, `r`, `oc`, `olat`) to the schema's.
- `places()` takes the entry list and the geo instance, with no module cache.
- Drop `DAILY`, `ROUND_NO`, `BY`, `daily`, `archive`, `practice`, `seeded`, `crowd` (PRD §3.14) and `PLANS`, `ARCHIVE_DAYS` (prices and limits come from settings).
- Do not reuse `pickMix` for 2.3: it has no 180 day rule, and an empty pool yields `undefined`. Write it from PRD §3.4.

Seen and left as the prototype has it: a country's centre is the area-weighted
mean of its shapes, so for 11 of 224 it lies outside the country (the United
States centre is in British Columbia; also Norway, Chile, Vietnam, Indonesia).
`jump` still frames a wide area, but the places "country" card draws its line
and measures "km away" to that point.

## Tests
The reference has no unit tests. `tools/play-through.py` drives the whole
prototype and belongs to `made-in-ui`; it was not run here. Bring its map checks
to 1B.2 (zoom out past the fit size, globe fits between the cards).

Checked here with throwaway Node scripts, not committed, running `geo.js` and
`places()` on `public/map/map.727d6b8a.json`: Atlanta hits Georgia, Porto hits
Porto, mid-Atlantic hits nothing, latitudes -75 and 88 hit nothing; 224
countries all have a finite centre; the F4 numbers (the `fit` and clamp
arithmetic, repeated outside the view). `map-view.js` and `skin.js` were read,
not run, so F2, F3 and F5 come from the code, not from an observed failure.
