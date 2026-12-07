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

## made-in-prototype
- Path: docs/reference/made-in-prototype/
- Mode: port
- Scope: src/ (geo.js, game.js, map-view.js, skin.js, features/), styles/ (sticker.css tokens), index.html (screens). Plain JS rebuilt in React + TanStack Start; the prototype README has the file-to-file map.
- Vetted:

## made-in-data
- Path: docs/reference/made-in-prototype/data/
- Mode: reuse
- Scope: entries.json (seeds the entries table), borders.topojson (static file), pipeline/ and source/ (how the data was built).
- Vetted:
