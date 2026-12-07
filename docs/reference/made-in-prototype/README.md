# Made In: full prototype (Sticker map)

The whole player flow in plain HTML, CSS and JS, in the Sticker map look. No build step, no packages.
It exists so you can click through everything before it is rebuilt in React and TanStack Start.

## Run it

Open `index.html`. On a computer you see the app in a **phone frame**; the Phone / Web switch shows the **web layout**. On a real phone it just fills the screen. `index.html?view=web` opens straight into web.

`python3 build.py` packs everything into one file, `dist/index.html`.

## What you can click through

- **Today**: turning globe with brand stickers popping up where each brand is from (flick it hard and they scatter until it settles), Play today, Practice, Play friends, Go Plus, How to play, Sign in.
- **Play**: 30 second timer, pin on a globe or flat map (zoom out past the whole world if you like), one free hint (then an ad or Plus), lock in.
- **Reveal**: points, distance, the right region lit up, Report this answer.
- **Results**: score, the five answers, share text. The daily round counts once a day.
- **Practice**: brands and athletes, or places (1 country, 2 regions, 2 cities). Free players get 3 rounds a day.
- **Archive**: the last 30 rounds. 7 days free, older ones need Plus.
- **Stats**: your numbers, last rounds, today's leaderboard (accounts only).
- **Plus**: three plans. Buying asks for an account first, then unlocks archive, practice and hints.
- **Play friends**: start a room (needs an account) or join by code, lobby, live scoreboard after every entry, final standings.

## What is real and what is pretend

Real: every rule (scoring, 25 km rule, hint cap, two right answers, limits), the map, all 1,326 entries.

Pretend, because there is no server yet: other players in rooms are bots, the leaderboard and "x% of players" are sample numbers, the ad is a 3 second countdown, payment and sign-in just flip a switch. Everything you do is kept in the browser (`localStorage`); "Reset this prototype" in How to play clears it.

## Files

```
index.html            all screens and sheets
styles/base.css       layout only (phone, web, phone frame)
styles/sticker.css    the Sticker map look: every colour, font, border
src/
  geo.js              map maths: projection, point in region, distance. No DOM.
  game.js             rules: scoring, round picking, places, plans, limits. No DOM.
  map-view.js         the playable map (canvas globe and flat map, drag, pinch, flick)
  skin.js             map colours
  app.js              core: views, sheets, buttons, saved state
  features/           one file per feature
    home.js  play.js  results.js  archive.js  stats.js  plus.js  account.js  rooms.js
  boot.js             starts the app
data/                 see data/README.md
tools/play-through.py plays the whole flow in headless Chrome (needs Playwright)
```

## Moving to React and TanStack Start

| Prototype | Real app |
|---|---|
| `src/geo.js`, `src/game.js` | `src/shared/geo/` and `src/features/play/rules.ts`. `settle()` runs on the server, so the client never scores itself. |
| `src/features/<name>.js` | `src/features/<name>/` (UI, server functions or API routes, schema). Same split, same names. |
| `app.S` in localStorage | Postgres: `plays`, `guesses`, `entitlements`, `dailyUsage`, plus the Better Auth tables. |
| `src/map-view.js` | `MapView.tsx`: mounts the canvas in an effect and keeps the `createMap` code inside. |
| `styles/sticker.css` variables | The theme tokens. |
| Bots in `rooms.js` | A PartyKit room with real players. The `onReveal` and `onFinish` hooks are where its messages plug in. |
| `data/entries.json` | Seeds the `entries` table. `data/borders.topojson` stays a static file. |

Credits: map data from Natural Earth, and OCHA for Kenya's counties. City data from GeoNames (CC BY 4.0).
