#!/usr/bin/env node
// Made In: checks every entry against Wikidata and writes the ones that disagree to a CSV.
//
// Run on your own machine (needs Node 18+, no packages):
//   node factcheck.mjs companies.json mismatches.csv
//
// What it checks:
//   brands:   our city vs Wikidata headquarters (P159) and place of formation (P740); founding year vs inception (P571)
//   athletes: our city vs place of birth (P19); birth year vs date of birth (P569)
//   both:     our country vs the country of that Wikidata place
// A city counts as matching when it is within MATCH_KM of the Wikidata place.
// Answers are cached in wikidata-cache.json, so a second run is fast and only asks about new entries.
// Wikidata is not always right either: treat every row as "look at this", not "this is wrong".

import fs from 'node:fs';

const [, , IN = 'companies.json', OUT = 'mismatches.csv'] = process.argv;
const MATCH_KM = 50;
const CACHE_FILE = 'wikidata-cache.json';
const UA = 'MadeInFactCheck/1.0 (game data check; contact: you@example.com)'; // Wikidata asks for a real contact here
const WAIT_MS = +(process.env.WAIT ?? 400);

const cache = fs.existsSync(CACHE_FILE) ? JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  if (cache[url]) return cache[url];
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json, application/json' } });
    if (res.status === 429 || res.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(res.status + ' ' + url);
    const j = await res.json();
    cache[url] = j;
    await sleep(WAIT_MS);
    return j;
  }
  throw new Error('gave up on ' + url);
}

async function candidates(name) {
  const u = 'https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=6&search=' + encodeURIComponent(name);
  return (await getJson(u)).search.map((s) => s.id);
}

// one query per entry: the facts we care about for each candidate, with coordinates and country code of each place
async function facts(ids, person) {
  const props = person ? ['P19'] : ['P159', 'P740'];
  const date = person ? 'P569' : 'P571';
  const q = `SELECT ?item ?itemLabel ?prop ?place ?placeLabel ?coord ?iso ?date ?human WHERE {
    VALUES ?item { ${ids.map((i) => 'wd:' + i).join(' ')} }
    BIND(EXISTS { ?item wdt:P31 wd:Q5 } AS ?human)
    OPTIONAL { ?item wdt:${date} ?date }
    OPTIONAL {
      VALUES ?prop { ${props.map((p) => 'wdt:' + p).join(' ')} }
      ?item ?prop ?place .
      OPTIONAL { ?place wdt:P625 ?coord }
      OPTIONAL { ?place wdt:P17 ?pc . ?pc wdt:P297 ?iso }
    }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  }`;
  const rows = (await getJson('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q))).results.bindings;
  const by = {};
  for (const r of rows) {
    const id = r.item.value.split('/').pop();
    const e = (by[id] ||= { id, label: r.itemLabel?.value, human: r.human?.value === 'true', years: new Set(), places: [] });
    if (r.date) e.years.add(+r.date.value.slice(0, r.date.value.startsWith('-') ? 5 : 4));
    if (r.place) {
      const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(r.coord?.value || '');
      e.places.push({ prop: r.prop.value.split('/').pop(), name: r.placeLabel?.value, lat: m ? +m[2] : null, lon: m ? +m[1] : null, iso: r.iso?.value || '' });
    }
  }
  return by;
}

function km(a, b, c, d) {
  const R = 6371, p = Math.PI / 180, x = Math.sin(((c - a) * p) / 2), y = Math.sin(((d - b) * p) / 2);
  return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a * p) * Math.cos(c * p) * y * y));
}

// the candidate that is the right kind of thing and has the most of the facts we need
function pick(by, ids, person) {
  const ok = ids.map((i) => by[i]).filter((e) => e && e.human === person);
  ok.sort((a, b) => b.places.length + b.years.size - (a.places.length + a.years.size) || ids.indexOf(a.id) - ids.indexOf(b.id));
  return ok[0] && ok[0].places.length + ok[0].years.size > 0 ? ok[0] : null;
}

const csv = (v) => (v === undefined || v === null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));

const entries = JSON.parse(fs.readFileSync(IN, 'utf8'));
const out = [['name', 'check', 'ours', 'wikidata', 'km_off', 'wikidata_item', 'url'].join(',')];
let n = 0, flagged = 0;

for (const e of entries) {
  n++;
  const person = !!e.person;
  try {
    const ids = await candidates(e.name);
    const w = ids.length ? pick(await facts(ids, person), ids, person) : null;
    const rows = [];
    if (!w) rows.push(['not found', '', 'no matching Wikidata item']);
    else {
      // year
      if (e.year && w.years.size && ![...w.years].some((y) => Math.abs(y - e.year) <= 1)) rows.push([person ? 'birth year' : 'founding year', e.year, [...w.years].join(' / ')]);
      // places: each of our cities should be near one of the Wikidata places
      const ours = [{ what: person ? 'birthplace' : 'city', city: e.city, lat: e.lat, lon: e.lon, cc: e.cc }];
      if (e.ocity) ours.push({ what: 'founding city', city: e.ocity, lat: e.olat, lon: e.olon, cc: e.occ });
      const places = w.places.filter((p) => p.lat !== null);
      for (const o of ours) {
        if (!places.length) { rows.push([o.what, o.city, 'Wikidata has no ' + (person ? 'place of birth' : 'HQ or founding place')]); continue; }
        const best = places.map((p) => ({ p, d: km(o.lat, o.lon, p.lat, p.lon) })).sort((a, b) => a.d - b.d)[0];
        if (best.d > MATCH_KM) rows.push([o.what, o.city + ', ' + o.cc, places.map((p) => p.name + ' (' + p.prop + (p.iso ? ', ' + p.iso : '') + ')').join(' / '), Math.round(best.d)]);
        else if (best.p.iso && o.cc && best.p.iso !== o.cc) rows.push([o.what + ' country', o.cc, best.p.name + ', ' + best.p.iso, Math.round(best.d)]);
      }
    }
    for (const r of rows) {
      out.push([e.name, r[0], r[1], r[2], r[3] ?? '', w?.id ?? '', w ? 'https://www.wikidata.org/wiki/' + w.id : ''].map(csv).join(','));
      flagged++;
    }
    process.stdout.write(`\r${n}/${entries.length} checked, ${flagged} to look at   `);
  } catch (err) {
    out.push([e.name, 'error', '', err.message, '', '', ''].map(csv).join(','));
  }
  if (n % 25 === 0) fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
}

fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
fs.writeFileSync(OUT, out.join('\n') + '\n');
console.log(`\nWrote ${OUT}: ${flagged} rows for ${entries.length} entries.`);
