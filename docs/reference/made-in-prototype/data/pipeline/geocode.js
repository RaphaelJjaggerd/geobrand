// Turns the lists into companies.json, looking up every city in the GeoNames city list (all-the-cities).
// Usage: node geocode.js companies.txt out.json origins.txt athletes.txt
//   companies.txt  name | kind | founded | city where it is based now | country | difficulty
//   origins.txt    name | founding city | country   (only for brands based somewhere else now; either place is right)
//   athletes.txt   name | sport | born | birth city | country | difficulty
const fs = require('fs');
const cities = require('all-the-cities');
const [, , SRC, OUT, ORIGINS, ATHLETES] = process.argv;

const CAT = {
  'Cars and transport': ['Cars', 'Sports cars', 'Electric cars', 'Motorcycles', 'Scooters', 'Bicycles', 'Tyres', 'Aircraft', 'Trucks', 'Rockets'],
  'Electronics and chips': ['Electronics', 'Chips', 'Chip machines', 'Computers', 'Consumer tech', 'Telecoms equipment', 'Cameras', 'Audio', 'Home appliances', 'Optics', 'Batteries', 'Drones'],
  'Software and internet': ['Software', 'Internet', 'E-commerce', 'IT services', 'Apps', 'Music streaming', 'Ride hailing', 'Payments', 'Social media', 'Search'],
  'Food and drink': ['Food', 'Drinks', 'Soft drinks', 'Energy drinks', 'Beer', 'Wine and spirits', 'Whiskey', 'Coffee', 'Tea', 'Chocolate', 'Sweets', 'Pasta', 'Instant noodles', 'Fast food', 'Restaurants', 'Snacks', 'Dairy'],
  'Fashion and beauty': ['Fashion', 'Luxury fashion', 'Sportswear', 'Shoes', 'Watches', 'Jewellery', 'Eyewear', 'Cosmetics', 'Flip-flops', 'Luggage'],
  'Entertainment': ['Toys', 'Video games', 'Anime studio', 'Film studio', 'Animation studio', 'Film effects studio', 'Music label', 'Circus shows', 'Musical instruments', 'Media'],
  'Retail': ['Retail', 'Supermarkets', 'Furniture'],
  'Airlines': ['Airline'],
  'Telecoms': ['Mobile network'],
  'Energy and industry': ['Oil and gas', 'Electricity', 'Conglomerate', 'Cement', 'Steel', 'Mining', 'Chemicals', 'Engineering', 'Defence', 'Firearms', 'Shipping'],
  'Finance': ['Bank', 'Insurance'],
  'Health': ['Pharmaceuticals'],
  'Household goods': ['Household goods', 'Stationery', 'Personal care', 'Knives'],
  'Sport': ['Football', 'Basketball', 'Tennis', 'Formula 1', 'Motorcycling', 'Athletics', 'Swimming', 'Gymnastics', 'Figure skating', 'Boxing', 'MMA', 'Cricket', 'Golf', 'Cycling', 'Rugby', 'American football', 'Baseball', 'Ice hockey', 'Diving', 'Rally', 'Skiing', 'Snowboarding', 'Cross-country skiing', 'Biathlon', 'Badminton', 'Table tennis', 'Snooker', 'Darts', 'Chess', 'Volleyball', 'Handball'],
};
const K2C = {}; for (const c in CAT) for (const k of CAT[c]) K2C[k] = c;
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ALIAS = { 'cologne': ['koln'], 'geneva': ['geneve'], 'aarhus': ['arhus'], 'gothenburg': ['goteborg'], 'icheon': ['icheon si'], 'seongnam': ['seongnam si'], 'bucheon': ['bucheon si'], 'new taipei': ['banqiao'], 'pasig': ['pasig city'], 'mandaluyong': ['mandaluyong city'], 'basyoun': ['basyun'], 'weilheim in oberbayern': ['weilheim'], 'ghent': ['gent'], 'antwerp': ['antwerpen'], 'heppenheim': ['heppenheim an der bergstrasse'], 'san cristobal de la laguna': ['la laguna'], 'washington': ['washington d c'], 'new york city': ['new york'], 'st louis': ['saint louis'], 'gurgaon': ['gurugram'], 'tolyatti': ['togliatti', 'tol yatti'], 'pilsen': ['plzen'], 'kyiv': ['kiev'], 'ventura': ['san buenaventura', 'ventura'] };
const byKey = new Map();
for (const c of cities) {
  const names = new Set([fold(c.name)]);
  if (c.altName) for (const a of String(c.altName).split(',')) names.add(fold(a));
  for (const n of names) { const k = c.country + '|' + n; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(c); }
}
function lookup(cityRaw, cc) {
  // a small place missing from the city list can be given as Name=latitude;longitude
  if (cityRaw.indexOf('=') > 0) { const [n, ll] = cityRaw.split('='), [la, lo] = ll.split(';').map(Number); return { city: n, lat: la, lon: lo }; }
  const [city, admin] = cityRaw.split(',');
  let cand = [];
  for (const n of [fold(city)].concat(ALIAS[fold(city)] || [])) cand = cand.concat(byKey.get(cc + '|' + n) || []);
  if (admin) cand = cand.filter(c => c.adminCode === admin);
  cand.sort((a, b) => b.population - a.population);
  return cand[0] ? { city, lon: cand[0].loc.coordinates[0], lat: cand[0].loc.coordinates[1] } : null;
}
const rows = f => fs.readFileSync(f, 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.split('|').map(s => s.trim()));
const out = [], miss = [], seen = new Set();
const all = rows(SRC).map(r => [r, false]).concat(ATHLETES ? rows(ATHLETES).map(r => [r, true]) : []);
for (const [[name, kind, year, cityRaw, cc, tier], person] of all) {
  if (seen.has(name)) { miss.push('DUPLICATE ' + name); continue; } seen.add(name);
  if (!K2C[kind]) { miss.push('KIND ' + name + ': ' + kind); continue; }
  const hit = lookup(cityRaw, cc);
  if (!hit) { miss.push('CITY ' + name + ': ' + cityRaw + ' ' + cc); continue; }
  out.push({ name, kind, year: +year, city: hit.city, lat: hit.lat, lon: hit.lon, tier: +tier, cat: K2C[kind], cc, person });
}
if (ORIGINS) for (const [name, cityRaw, cc] of rows(ORIGINS)) {
  const o = out.find(x => x.name === name), hit = lookup(cityRaw, cc);
  if (!o) { miss.push('ORIGIN for unknown company ' + name); continue; }
  if (!hit) { miss.push('ORIGIN CITY ' + name + ': ' + cityRaw + ' ' + cc); continue; }
  Object.assign(o, { ocity: hit.city, olat: hit.lat, olon: hit.lon, occ: cc });
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
const t = o => [1, 2, 3].map(n => o.filter(x => x.tier === n).length).join('/');
console.log('entries', out.length, '| companies', out.filter(o => !o.person).length, t(out.filter(o => !o.person)), '| athletes', out.filter(o => o.person).length, t(out.filter(o => o.person)), '| all tiers', t(out), '| two answers', out.filter(o => o.ocity).length, '| countries', new Set(out.map(o => o.cc).concat(out.filter(o => o.occ).map(o => o.occ))).size);
console.log(miss.length ? miss.join('\n') : 'no misses');
