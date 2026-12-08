# References

Code that already exists and that this project may draw on. One block per
reference. You fill in Path; `/vet` fills in the rest.

**Modes** (blank means `reuse`)

- `reuse`: copy the code. Change only what `/vet` marked as wrong, or what
  is needed to fit (names, namespaces, wiring). Never rewrite working code
  for taste.
- `port`: read one file, write a 3 to 5 line summary of its pattern in the
  task log, close it, write fresh from the summary.
- `study`: ideas only. Nothing is copied or ported.

<!-- Copy this block per reference.

## <name>
- Path: <path or URL>
- Mode: reuse
- Scope: <which parts are in play: folders, modules, files>
- Vetted: <date, filled by /vet> -> docs/references/<name>.md
-->

## made-in-engine
- Path: docs/reference/made-in-prototype/src/
- Mode: reuse
- Scope: geo.js, map-view.js, skin.js (the globe engine and its colours) and game.js (scoring, round mix, places). Copied into TypeScript with types added; behaviour unchanged except the defects the PRD's do-not-port table names.
- Vetted: 2026-12-08 -> docs/references/made-in-engine.md

## made-in-ui
- Path: docs/reference/made-in-prototype/
- Mode: port
- Scope: index.html (every screen and sheet), styles/base.css and styles/sticker.css (layout and the Sticker map look), src/app.js and src/features/ (player flow), tools/play-through.py (the flow checks, rebuilt as end-to-end tests). Rebuilt in React; the look and flow must match.
- Vetted: 2026-12-08 -> docs/references/made-in-ui.md

## made-in-data
- Path: docs/reference/made-in-prototype/data/ and docs/reference/made-in-prototype/factcheck.mjs
- Mode: reuse
- Scope: entries.json (seeds the entries table), borders.topojson (the map source), pipeline/ (how the data and map were built; build-map.js is the base for the map build), factcheck.mjs (Wikidata check; identical copy in pipeline/).
- Vetted: 2026-12-08 -> docs/references/made-in-data.md
