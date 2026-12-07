# Data

Everything the game knows, in three layers.

## 1. What the app uses

| File | What | Format |
|---|---|---|
| `entries.json` | All 1,326 entries with coordinates, country and region. **Seed the database from this.** | JSON |
| `entries.csv` | The same rows, for a spreadsheet or the admin CSV upload. | CSV |
| `borders.topojson` | Country and region borders (Kenya has its 47 counties). | TopoJSON |
| `data.js` | Entries and borders packed small for the prototype (`COMPANIES` and `MAP`). Generated. | JS |

`entries.json` fields: `name, initials, kind, category, tier (1 world famous, 2 well known, 3 local hero), year, isPerson, city, lat, lon, country, region`, and for brands founded somewhere else `originCity, originLat, originLon, originCountry, originRegion`. A brand with an origin has two right answers.

## 2. What you edit: `source/`

Plain text, one entry per line, easy to read and to diff:

```
companies.txt   name|kind|year|city|country code|tier
athletes.txt    name|sport|birth year|birthplace|country code|tier
origins.txt     founding places for brands that moved
```

A city can carry a state (`Atlanta,GA`) or exact coordinates for small places (`Calchín=-31.6667;-63.2000`).

## 3. How text becomes JSON: `pipeline/`

```
npm install all-the-cities mapshaper
node pipeline/geocode.js source/companies.txt companies.json source/origins.txt source/athletes.txt
sh pipeline/group.sh            # borders: merges tiny districts, simplifies (needs Natural Earth admin1 and the Kenya county file)
node pipeline/build-map.js borders.topojson data.js companies.json
node pipeline/factcheck.mjs companies.json mismatches.csv     # checks every entry against Wikidata
```

`geocode.js` looks each city up in GeoNames and stops with a list if any is missing. `build-map.js` finds the region each entry falls in. The scripts were written for the workspace they ran in, so check their paths before the first run.

Rule of thumb: **edit text, ship JSON.** Once the admin page exists, new entries go in through it (or a CSV upload) and the text lists retire.
