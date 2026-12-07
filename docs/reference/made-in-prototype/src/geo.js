// Made In: map geometry. Unpacks MAP (shared/data.js) and answers "what is under this point?".
// No DOM in here, so this file can move to the server as-is for scoring.
window.MI = window.MI || {};
(function (MI) {
  const RAD = Math.PI / 180, HALF = Math.PI / 2;
  const W = MAP.W, H = MAP.H, K = W / (2 * Math.PI);
  const YT = Math.log(Math.tan(Math.PI / 4 + MAP.top * Math.PI / 360));

  // lat, lon <-> flat map units (Web Mercator, 100 units per degree of longitude)
  function toMap(lat, lon) {
    const la = Math.max(MAP.bottom, Math.min(MAP.top, lat));
    return [(lon + 180) * 100, (YT - Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360))) * K];
  }
  function toGeo(x, y) { return [(2 * Math.atan(Math.exp(YT - y / K)) - HALF) / RAD, x / 100 - 180]; }
  function vec(lat, lon) { const p = lat * RAD, l = lon * RAD, c = Math.cos(p); return [c * Math.cos(l), c * Math.sin(l), Math.sin(p)]; }
  function km(aLat, aLon, bLat, bLon) {
    const p = RAD, x = Math.sin((bLat - aLat) * p / 2), y = Math.sin((bLon - aLon) * p / 2);
    return 2 * 6371 * Math.asin(Math.sqrt(x * x + Math.cos(aLat * p) * Math.cos(bLat * p) * y * y));
  }

  let maxN = 0;
  // one outline: flat points, points on the sphere, a lighter copy for far zoom, bounding box and centre
  function feature(c, r, d) {
    const f = { c, r, rings: [], bbox: [1e9, 1e9, -1e9, -1e9], area: 0, mx: 0, my: 0 }, sum = [0, 0, 0];
    d.split('M').forEach((part) => {
      const nums = part.match(/-?\d+/g); if (!nums || nums.length < 6) return;
      const n = nums.length >> 1, xy = new Float32Array(n * 2), v = new Float32Array(n * 3);
      let x = 0, y = 0;
      for (let i = 0; i < n; i++) {
        x = i ? x + (+nums[2 * i]) : +nums[0]; y = i ? y + (+nums[2 * i + 1]) : +nums[1];
        xy[2 * i] = x; xy[2 * i + 1] = y;
        const g = toGeo(x, y), u = vec(g[0], g[1]);
        v[3 * i] = u[0]; v[3 * i + 1] = u[1]; v[3 * i + 2] = u[2];
        sum[0] += u[0]; sum[1] += u[1]; sum[2] += u[2];
        if (x < f.bbox[0]) f.bbox[0] = x; if (y < f.bbox[1]) f.bbox[1] = y; if (x > f.bbox[2]) f.bbox[2] = x; if (y > f.bbox[3]) f.bbox[3] = y;
      }
      let a = 0, ax = 0, ay = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) { const q = xy[2 * j] * xy[2 * i + 1] - xy[2 * i] * xy[2 * j + 1]; a += q; ax += (xy[2 * j] + xy[2 * i]) * q; ay += (xy[2 * j + 1] + xy[2 * i + 1]) * q; }
      if (a) { const w = Math.abs(a / 2); f.mx += ax / (3 * a) * w; f.my += ay / (3 * a) * w; f.area += w; }
      if (n > maxN) maxN = n;
      const st = n >= 24 ? 4 : 1, nL = Math.ceil(n / st);
      let xyL = xy, vL = v;
      if (st > 1) {
        xyL = new Float32Array(nL * 2); vL = new Float32Array(nL * 3);
        for (let i = 0; i < nL; i++) { const j = i * st; xyL[2 * i] = xy[2 * j]; xyL[2 * i + 1] = xy[2 * j + 1]; vL[3 * i] = v[3 * j]; vL[3 * i + 1] = v[3 * j + 1]; vL[3 * i + 2] = v[3 * j + 2]; }
      }
      f.rings.push({ xy, v, n, xyL, vL, nL });
    });
    if (f.area) { f.mx /= f.area; f.my /= f.area; }
    const len = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    f.cv = [sum[0] / len, sum[1] / len, sum[2] / len];
    let lo = 1;
    f.rings.forEach((rg) => { for (let i = 0; i < rg.n; i++) { const dd = f.cv[0] * rg.v[3 * i] + f.cv[1] * rg.v[3 * i + 1] + f.cv[2] * rg.v[3 * i + 2]; if (dd < lo) lo = dd; } });
    f.rad = Math.acos(Math.max(-1, lo));
    return f;
  }
  const FC = MAP.C.map((c) => feature(c[0], '', c[1]));        // countries drawn as one shape
  const FR = MAP.R.map((r) => feature(r[0], r[1], r[3]));      // regions of the countries that have them
  const FO = MAP.O.map((d) => feature('', '', d));             // outlines of those countries

  // country name -> centre and size, for "jump to a country"
  const COUNTRY = {};
  FC.concat(FR).forEach((f) => {
    const k = COUNTRY[f.c] || (COUNTRY[f.c] = { area: 0, mx: 0, my: 0 });
    k.mx += f.mx * f.area; k.my += f.my * f.area; k.area += f.area;
  });
  const NAMES = Object.keys(COUNTRY).sort();
  NAMES.forEach((n) => { const k = COUNTRY[n]; k.mx /= k.area; k.my /= k.area; });

  function inFeature(f, x, y) {
    const b = f.bbox; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
    let inside = false;
    for (const rg of f.rings) {
      const xy = rg.xy, n = rg.n;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = xy[2 * i], yi = xy[2 * i + 1], xj = xy[2 * j], yj = xy[2 * j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }
  // a pin just off a simplified coastline belongs to the nearest land within about 30 km
  const SNAP = 30;
  function edgeDist(f, x, y) {
    const b = f.bbox; if (x < b[0] - SNAP || x > b[2] + SNAP || y < b[1] - SNAP || y > b[3] + SNAP) return Infinity;
    let best = Infinity;
    for (const rg of f.rings) {
      const xy = rg.xy, n = rg.n;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = xy[2 * j], ay = xy[2 * j + 1], dx = xy[2 * i] - ax, dy = xy[2 * i + 1] - ay, l = dx * dx + dy * dy;
        const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0, ex = ax + t * dx - x, ey = ay + t * dy - y, d = ex * ex + ey * ey;
        if (d < best) best = d;
      }
    }
    return Math.sqrt(best);
  }
  // the region (or country) under a point, or null for open sea
  function hit(lat, lon) {
    const m = toMap(lat, lon);
    for (const f of FR) if (inFeature(f, m[0], m[1])) return f;
    for (const f of FC) if (inFeature(f, m[0], m[1])) return f;
    let best = null, bd = SNAP;
    for (const f of FR.concat(FC)) { const d = edgeDist(f, m[0], m[1]); if (d < bd) { bd = d; best = f; } }
    return best;
  }

  // land or sea on a coarse grid (2 cells per degree), used to draw the dot globe
  let mask = null;
  function landMask() {
    if (mask) return mask;
    const w = 720, h = 360, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.beginPath();
    FC.concat(FO).forEach((f) => f.rings.forEach((rg) => {
      for (let i = 0; i < rg.n; i++) {
        const g = toGeo(rg.xy[2 * i], rg.xy[2 * i + 1]), x = (g[1] + 180) * 2, y = (90 - g[0]) * 2;
        if (i) cx.lineTo(x, y); else cx.moveTo(x, y);
      }
      cx.closePath();
    }));
    cx.fill('evenodd');
    const px = cx.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) data[i] = px[4 * i + 3] > 100 ? 1 : 0;
    mask = { w, h, data };
    return mask;
  }
  function isLand(lat, lon) {
    const m = landMask(), x = Math.floor(((lon + 540) % 360) * 2), y = Math.floor((90 - lat) * 2);
    return y >= 0 && y < m.h && m.data[y * m.w + Math.min(m.w - 1, x)] === 1;
  }

  // land as dots on an even lat/lon grid: points on the sphere (v) and on the flat map (m)
  const dotSets = {};
  function landDots(step) {
    if (dotSets[step]) return dotSets[step];
    const v = [], m = [];
    for (let lat = -56; lat <= 82; lat += step) {
      const n = Math.max(1, Math.round(360 * Math.cos(lat * RAD) / step));
      for (let i = 0; i < n; i++) {
        const lon = -180 + i * 360 / n; if (!isLand(lat, lon)) continue;
        const u = vec(lat, lon), q = toMap(lat, lon); v.push(u[0], u[1], u[2]); m.push(q[0], q[1]);
      }
    }
    return (dotSets[step] = { v: new Float32Array(v), m: new Float32Array(m), n: m.length / 2 });
  }

  MI.geo = { landDots, W, H, K, RAD, HALF, toMap, toGeo, vec, km, FC, FR, FO, COUNTRY, NAMES, hit, isLand, maxN: () => maxN };
})(window.MI);
