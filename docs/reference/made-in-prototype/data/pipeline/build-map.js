// Builds map + company data for the prototype.
// Usage: node build-map.js <simplified.topojson> <out.js> <companies.json>
// Needs tmp/full.geojson from group.sh: full-detail borders (over-split countries merged into regions).
// The full-detail borders decide which region a company is in; the simplified ones are only drawn.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const [, , SRC, OUT, COMPANIES_FILE] = process.argv;
const tmp = path.join(__dirname, 'tmp'); fs.mkdirSync(tmp, { recursive: true });
const ms = path.join(__dirname, 'node_modules/.bin/mapshaper');

function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function contains(g, pt) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some(p => inRing(pt, p[0]) && !p.slice(1).some(h => inRing(pt, h)));
}
const ALL = JSON.parse(fs.readFileSync(path.join(tmp, 'full.geojson'), 'utf8')).features.filter(f => f.geometry);
function locate(pt, label) {
  let f = ALL.find(r => contains(r.geometry, pt));
  if (!f) { // a city centre on the coast can sit just outside the border line: take the nearest border within about 30 km
    let best = null, bd = 0.3;
    for (const r of ALL) {
      const polys = r.geometry.type === 'Polygon' ? [r.geometry.coordinates] : r.geometry.coordinates;
      for (const p of polys) for (const q of p[0]) { const d = Math.hypot(q[0] - pt[0], q[1] - pt[1]); if (d < bd) { bd = d; best = r; } }
    }
    if (best && label) console.log('  NEAREST used for', label, '->', best.properties.name, bd.toFixed(3));
    f = best;
  }
  return f;
}
const companies = JSON.parse(fs.readFileSync(COMPANIES_FILE, 'utf8'));
const hits = companies.map(c => locate([c.lon, c.lat], c.name));
const ohits = companies.map(c => c.ocity ? locate([c.olon, c.olat], c.name + ' (founded)') : null);

// countries that show their regions: every country with a company in the pool
const R = [...new Set(hits.concat(ohits).filter(Boolean).map(f => f.properties.adm0_a3))];
const list = JSON.stringify(R.join(','));
execFileSync(ms, [SRC, '-filter', `${list}.indexOf(adm0_a3)>-1`, '-o', path.join(tmp, 'regions.geojson'), 'precision=0.001', 'force']);
execFileSync(ms, [SRC, '-filter', `${list}.indexOf(adm0_a3)<0`, '-dissolve', 'adm0_a3', 'copy-fields=admin', '-o', path.join(tmp, 'countries.geojson'), 'precision=0.001', 'force']);
execFileSync(ms, [SRC, '-filter', `${list}.indexOf(adm0_a3)>-1`, '-dissolve', 'adm0_a3', '-o', path.join(tmp, 'outlines.geojson'), 'precision=0.001', 'force']);
const read = n => JSON.parse(fs.readFileSync(path.join(tmp, n), 'utf8')).features.filter(f => f.geometry);
const outlines = read('outlines.geojson'), regions = read('regions.geojson'), countries = read('countries.geojson');

const W = 36000, TOP = 84, BOTTOM = -56;   // 84N takes in the north tips of Greenland and Ellesmere Island
const merc = lat => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const K = W / (2 * Math.PI), YT = merc(TOP);
const H = Math.round((YT - merc(BOTTOM)) * K);
const proj = ([lon, lat]) => [Math.round((lon + 180) * 100), Math.round((YT - merc(Math.max(BOTTOM, Math.min(TOP, lat)))) * K)];
function ringPath(ring) {
  const pts = [];
  for (const c of ring) { const p = proj(c); const l = pts[pts.length - 1]; if (!l || l[0] !== p[0] || l[1] !== p[1]) pts.push(p); }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < 3) return '';
  let s = 'M' + pts[0][0] + ' ' + pts[0][1] + 'l';
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1];
    s += (i > 1 && dx >= 0 ? ' ' : '') + dx + (dy >= 0 ? ' ' : '') + dy;
  }
  return s + 'z';
}
function geomPath(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.map(p => p.map(ringPath).join('')).join('');
}
const NAME = { 'United States of America': 'United States', 'United Republic of Tanzania': 'Tanzania', 'Republic of Serbia': 'Serbia', 'Republic of the Congo': 'Congo', 'Democratic Republic of the Congo': 'DR Congo', 'Hong Kong S.A.R.': 'Hong Kong', 'Macao S.A.R': 'Macau', 'The Bahamas': 'Bahamas', 'Czech Republic': 'Czechia' };
const cname = a => NAME[a] || a;
const plain = t => String(t).replace(/ō/g, 'o').replace(/Ō/g, 'O').replace(/ū/g, 'u').replace(/Ū/g, 'U');
const RFIX = { 'DNK|Denmark': 'Capital Region', 'MEX|Mexico': 'Mexico City', 'SAU|Eastern': 'Eastern Province' };
const rname = p => RFIX[p.adm0_a3 + '|' + (p.name_en || p.name)] || plain(p.name_en || p.name || '').replace(' Community Development Council', '');
const initials = n => { const w = n.replace(/[^A-Za-z0-9À-ž ]/g, ' ').trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase(); };

const C = countries.map(f => [cname(f.properties.admin), geomPath(f.geometry)]).filter(x => x[1]);
const Rg = regions.map(f => [cname(f.properties.admin), rname(f.properties), f.properties.type_en || '', geomPath(f.geometry)]).filter(x => x[3]);
const out = [];
companies.forEach((c, i) => {
  const f = hits[i];
  if (!f) { console.error('NO REGION for', c.name); return; }
  const p = f.properties;
  const e = { n: c.name, i: c.ini || initials(c.name), k: c.kind, y: c.year, d: c.tier, g: c.cat, city: c.city, lat: c.lat, lon: c.lon, c: cname(p.admin), r: rname(p), t: p.type_en || '' };
  if (c.person) e.p = 1;
  const o = ohits[i];
  if (c.ocity && !o) console.error('NO REGION for founding place of', c.name);
  if (o) { const q = o.properties; Object.assign(e, { ocity: c.ocity, olat: c.olat, olon: c.olon, oc: cname(q.admin), or: rname(q) }); }
  out.push(e);
  console.log(c.name.padEnd(18), '|', c.city.padEnd(22), '|', rname(p).padEnd(22), '|', p.type_en, '|', cname(p.admin));
});
// every answer must be a region that is drawn, or a player could never pin it
const drawn = new Set(Rg.map(r => r[0] + '|' + r[1]));
out.filter(c => !drawn.has(c.c + '|' + c.r)).forEach(c => console.error('ANSWER NOT DRAWN', c.n, c.c + '/' + c.r));
out.filter(c => c.oc && !drawn.has(c.oc + '|' + c.or)).forEach(c => console.error('FOUNDING ANSWER NOT DRAWN', c.n, c.oc + '/' + c.or));
const js = 'var MAP=' + JSON.stringify({ W, H, top: TOP, bottom: BOTTOM, C, R: Rg, O: outlines.map(f => geomPath(f.geometry)) }) + ';\nvar COMPANIES=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(OUT, js);
console.error('companies', out.length, 'countries with regions', R.length, 'other countries', C.length, 'regions', Rg.length, 'bytes', js.length);
