// Made In: rules. Picking rounds and scoring a pin. No DOM, so this moves to the server unchanged.
window.MI = window.MI || {};
(function (MI) {
  const G = MI.geo;
  const RULES = { TIME: 30000, FREE_HINTS: 1, HINT_CAP: 500, FLOOR: 100, NEAR_KM: 25, MAX_SPORT: 2, FREE_PRACTICE: 3, ARCHIVE_FREE_DAYS: 7, ARCHIVE_DAYS: 30, ROOM_FREE: 4, ROOM_PLUS: 12 };
  const PLANS = [{ id: 'monthly', name: 'Monthly', price: '$2.99', per: 'a month' }, { id: 'yearly', name: 'Yearly', price: '$24', per: 'a year', note: 'Save 33%' }, { id: 'lifetime', name: 'Lifetime', price: '$50', per: 'once' }];
  const TIER = { 1: 'World famous', 2: 'Well known', 3: 'Local hero' };
  const BY = {}; COMPANIES.forEach((c) => { BY[c.n] = c; });
  const DAILY = ['Coca-Cola', 'Nintendo', 'Kimi Antonelli', 'Škoda', 'Super Bock'];
  const ROUND_NO = Math.floor((Date.now() - new Date(2026, 6, 12).getTime()) / 864e5) + 1;

  // every right answer: where it is based, and where it was founded if that is somewhere else. A person has one: their birthplace.
  // a place (practice) is its own answer: `whole` says a pin anywhere inside the country or region counts
  function answers(c) {
    if (c.pk) return c.alt || [{ lat: c.lat, lon: c.lon, c: c.c, r: c.r, city: c.city, whole: c.pk }];
    const a = [{ lat: c.lat, lon: c.lon, c: c.c, r: c.r, city: c.city }];
    if (c.oc) a.push({ lat: c.olat, lon: c.olon, c: c.oc, r: c.or, city: c.ocity });
    return a;
  }
  const countries = (c) => answers(c).map((a) => a.c).filter((x, i, l) => l.indexOf(x) === i).join(' or ');
  // wrong country scores nothing; right country scores by distance; right region scores it all
  function points(country, region, d, hinted) {
    const pts = !country ? 0 : region ? 1000 : Math.max(RULES.FLOOR, Math.min(990, Math.round(1000 * Math.exp(-d / 1500))));
    return hinted ? Math.min(pts, RULES.HINT_CAP) : pts;
  }
  // score one pin against every right answer and keep the best. guess = { lat, lon, f } or null when time ran out
  function settle(c, guess, hinted) {
    let best = { pts: 0, km: null, country: false, region: false, ai: 0 };
    if (!guess) return best;
    answers(c).forEach((a, ai) => {
      const d = G.km(guess.lat, guess.lon, a.lat, a.lon), near = (!a.whole || a.whole === 'city') && d <= RULES.NEAR_KM;
      const country = near || (!!guess.f && guess.f.c === a.c), region = near || (country && (a.whole === 'country' || guess.f.r === a.r));
      const pts = points(country, region, d, hinted);
      if (best.km === null || pts > best.pts || (pts === best.pts && d < best.km)) best = { pts, km: d, country, region, ai };
    });
    return best;
  }
  // 2 world famous, 2 well known, 1 local hero; at most MAX_SPORT athletes so brands stay the heart of it
  function pickMix(rnd, avoid) {
    const out = []; avoid = avoid || {};
    [[1, 2], [2, 2], [3, 1]].forEach(([tier, count]) => {
      for (let i = 0; i < count; i++) {
        const sport = out.filter((c) => c.g === 'Sport').length;
        const pool = COMPANIES.filter((c) => c.d === tier && !out.includes(c) && !avoid[c.n] && (sport < RULES.MAX_SPORT || c.g !== 'Sport'));
        out.push(pool[Math.floor(rnd() * pool.length)]);
      }
    });
    return out;
  }
  const seeded = (k) => { let x = (k * 2654435761) % 4294967296; return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; }; };
  const daily = () => DAILY.map((n) => BY[n]);
  const archive = (no) => pickMix(seeded(no), {});       // the same five for everyone, from the round number
  const practice = () => { const avoid = {}; DAILY.forEach((n) => { avoid[n] = true; }); return pickMix(Math.random, avoid); };

  // places practice: 1 country, 2 regions, 2 cities. Regions only come from countries with plenty of entries, so they are fair.
  let PLACES = null;
  const ini = (n) => { const w = n.replace(/[^\p{L} ]/gu, ' ').trim().split(/\s+/); return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : (w[0] || '').charAt(1))).toUpperCase(); };
  function places() {
    if (PLACES) return PLACES;
    const out = [], reg = {}, seen = {}, count = {};
    COMPANIES.forEach((c) => { count[c.c] = (count[c.c] || 0) + 1; });
    G.NAMES.forEach((n) => { const k = G.COUNTRY[n], g = G.toGeo(k.mx, k.my); out.push({ n, i: ini(n), k: 'Country', pk: 'country', lat: g[0], lon: g[1], c: n, r: '', city: '' }); });
    G.FR.forEach((f) => {
      if (!f.r || f.r === f.c || (count[f.c] || 0) < 12) return;
      const g = G.toGeo(f.mx, f.my), a = { lat: g[0], lon: g[1], c: f.c, r: f.r, city: '', whole: 'region' };
      let e = reg[f.r];
      if (!e) { e = reg[f.r] = { n: f.r, i: ini(f.r), k: 'Region', pk: 'region', lat: a.lat, lon: a.lon, c: f.c, r: f.r, city: '', alt: [] }; out.push(e); }
      if (!e.alt.some((x) => x.c === a.c)) e.alt.push(a);   // a name used in two countries takes a pin in either
    });
    COMPANIES.forEach((c) => [[c.city, c.lat, c.lon, c.c, c.r], [c.ocity, c.olat, c.olon, c.oc, c.or]].forEach((x) => {
      if (!x[0] || seen[x[0] + '|' + x[3]]) return; seen[x[0] + '|' + x[3]] = 1;
      out.push({ n: x[0], i: ini(x[0]), k: 'City', pk: 'city', lat: x[1], lon: x[2], c: x[3], r: x[4], city: x[0] });
    }));
    return (PLACES = out);
  }
  function pickPlaces() {
    const out = [];
    [['country', 1], ['region', 2], ['city', 2]].forEach(([pk, n]) => { for (let i = 0; i < n; i++) { const src = places().filter((p) => p.pk === pk && !out.includes(p)); out.push(src[Math.floor(Math.random() * src.length)]); } });
    return out;
  }
  // share of players who found the country and the region. Sample numbers until real guesses are logged.
  function crowd(c) {
    let h = 0; for (let i = 0; i < c.n.length; i++) h = (h * 31 + c.n.charCodeAt(i)) % 997;
    const u = h / 997, v = (h * 7 % 997) / 997, b = c.d === 1 ? [74, 20, 24, 30] : c.d === 2 ? [40, 30, 9, 20] : [9, 24, 3, 9];
    const cp = Math.round(b[0] + u * b[1]);
    return { c: cp, r: Math.max(1, Math.min(cp - 4, Math.round(b[2] + v * b[3]))) };
  }
  const grade = (r) => (r.region ? 'good' : r.country ? 'close' : 'bad');
  const title = (t) => (t >= 4500 ? 'Brand master!' : t >= 3200 ? 'Sharp eye!' : t >= 1800 ? 'Getting there' : 'Tough round');
  const isPerson = (c) => c.g === 'Sport';
  MI.game = { RULES, PLANS, TIER, ROUND_NO, BY, answers, countries, settle, daily, archive, practice, places, pickPlaces, crowd, grade, title, isPerson };
})(window.MI);
