# made-in-data  (vetted 2026-12-08, mode reuse)

## Summary
The seed data, the border source and the scripts that built them. The data is
clean. The middle of `build-map.js` and most of `factcheck.mjs` are usable with
the fixes below; the other pipeline scripts are not needed. No owner decision
is needed.

## Files
Paths are under `docs/reference/made-in-prototype/`.

| File | Verdict | Notes |
| --- | --- | --- |
| data/entries.json | keep | 1,326 entries (746 athletes, 96 with an origin), no duplicate names, no missing or half-filled fields, every country and region name matches the borders file |
| data/borders.topojson | keep | 3,781 shapes, 224 `adm0_a3` codes, all with `admin` and `name`. Quirks under Adaptation; one is handled by F1 |
| data/pipeline/build-map.js | fix | F1. Reuse lines 51 to 76 and 79 to 80 only |
| factcheck.mjs | fix | F2 to F6 |
| data/pipeline/factcheck.mjs | reject | Byte-identical copy of `factcheck.mjs`; use that one |
| data/pipeline/geocode.js | reject | Turns the text lists into JSON; the app seeds from `entries.json` and the admin takes over |
| data/pipeline/group.sh | reject | Builds `borders.topojson` from inputs that are not in the repo; the file is already built |

## Fixes
- F1 build-map.js, outlines (replaced by `topojson-client` `merge`, PRD §3.11) -
  Kenya's counties do not share borders exactly, so merging them leaves 87
  sliver holes (largest 0.0012 square degrees) that all survive packing and
  would draw as lines inside Kenya's outline -> after `merge`, drop holes under
  0.002 square degrees. The real holes elsewhere (ZAF, KAZ, KGZ, ARE, ITA,
  MOZ) are all 0.005 or more and must stay.
- F2 factcheck.mjs:95-112 - reads `person`, `cc`, `ocity`, `olat`, `olon`,
  `occ` (the geocode output). On `entries.json` or the database every athlete
  would be checked as a brand and origins would be skipped -> read the entry's
  `kind`/`isPerson` and `origin*` fields, and map country names to ISO
  two-letter codes for the country comparison.
- F3 factcheck.mjs:26-37 `getJson` - any 200 body is cached. The Wikidata
  action API reports errors as 200 with an `error` field, so one bad answer
  breaks that entry (`.search.map` of undefined) on every later run -> do not
  cache a body with `error`; retry or throw.
- F4 factcheck.mjs:28-30 - `fetch` has no timeout, and a network error leaves
  the retry loop at once -> `signal: AbortSignal.timeout(30_000)` and catch
  inside the loop so it retries.
- F5 factcheck.mjs:66 - a date marked "unknown value" in Wikidata comes back as
  a URL, adds `NaN` to `years` and can report a false year mismatch -> add the
  year only when it is a finite number.
- F6 factcheck.mjs:20 - the User-Agent holds `you@example.com`; Wikidata asks
  for a real contact -> read the contact from an environment variable and send
  none when it is unset. Do not hard-code a personal address.

## Adaptation
Map build (1A.5):
- TypeScript script in `scripts/`; input `data/borders.topojson`, output per PRD §3.11. `topojson-client` `feature` and `merge` replace `mapshaper`.
- Keep the shape `geo.js` reads: `{W, H, top, bottom, C, R, O}`. Suggested: every shape goes in `R` and `C` is empty, with one `O` outline per `adm0_a3`. 30 codes have a single shape (Singapore, Hong Kong, Luxembourg among them); keeping them in `R` keeps the region names `entries.json` already uses.
- Drop `initials` (line 77), `locate`, the full-detail file and the entries output.
- Shapes that pack to nothing at 0.01 degrees: Vatican, and Malta's Mdina and Fontana. Filter out empty paths, as lines 79 to 80 do.
- `NAME` has a `Macao S.A.R` key that matches nothing: Macau is not in the borders file. Kept as is; no entry is there.
- `PSX` has two `admin` names (Gaza Strip, West Bank), so they appear as two countries. No entry is there.

Factcheck (3.8):
- TypeScript; split into the check (a function over entries) and the command and pg-boss job around it.
- Results go to the review queue, not a CSV. An entry that errored must not count as checked.
- The cache is a JSON file in the working folder with no expiry. As a job it needs a stated home and a maximum age, or a yearly recheck returns last year's answers.
- Add P856 (official website) to the query for the domain fill; this is new work, not in the reference.

Seed (2.1): `kind` becomes `label`, `isPerson` becomes `kind` (PRD §3.3).

## Tests
The reference has no tests for these files. Checked here with throwaway
scripts, not committed: the data counts and field checks above; lines 51 to 76
of `build-map.js` run over every shape with `topojson-client` 3 (no ring
crosses the antimeridian). A rough pack with all shapes in `R` was 334 KB
gzipped, under the 381 KB split threshold; 1A.5 measures the real file.
`factcheck.mjs` was read, not run: no request was sent to Wikidata, so F3 and
F5 come from the code, not from an observed failure.
