// Feature: the home globe. Brand stickers pop up where each brand is from while the globe turns.
// Spin it hard and they scatter; they come back once the globe has settled into its slow default spin.
(function (MI) {
  const { game: Game } = MI;
  const MAX = 6, EVERY = 500, COLORS = ['', 'pink', 'sun', 'lime'];
  const reduce = MI.app.reduce;

  function chips(map, el) {
    const today = {}; Game.daily().forEach((c) => { today[c.n] = true; });
    const pool = COMPANIES.filter((c) => c.d <= 2 && !today[c.n]);          // never give away today's answers
    const layer = document.createElement('div'); layer.className = 'chips'; layer.setAttribute('aria-hidden', 'true');
    el.appendChild(layer);
    let live = [], hidden = false, last = 0;

    function pop(now) {
      // try a few: a brand on the near side, on the right (the globe turns right to left), away from other chips
      for (let k = 0; k < 24; k++) {
        const c = pool[Math.floor(Math.random() * pool.length)], p = map.place(c.lat, c.lon), w = el.clientWidth;
        if (p.z < 0.3 || p.x < w * 0.15 || p.x > w * 0.92) continue;
        if (live.some((x) => x.c === c || (Math.abs(x.x - p.x) < 100 && Math.abs(x.y - p.y) < 34))) continue;   // stickers are wide: keep them apart
        const out = document.createElement('span'), inner = document.createElement('span');
        out.className = 'chip-pop'; inner.className = 'sticker ' + COLORS[Math.floor(Math.random() * COLORS.length)];
        inner.style.setProperty('--tilt', (Math.random() * 14 - 7).toFixed(1) + 'deg');
        inner.textContent = c.n + '?';
        out.appendChild(inner); layer.appendChild(out);
        live.push({ c, el: out, born: now, life: 3000 + Math.random() * 1800, x: p.x, y: p.y });
        return;
      }
    }
    function drop(x) {
      if (x.gone) return; x.gone = true;
      x.el.classList.add('out'); setTimeout(() => x.el.remove(), 260);
    }
    function frame(now) {
      if (!hidden && map.speed() > 0.45) { hidden = true; live.forEach(drop); live = []; }   // a hard spin scatters them
      if (hidden && map.idle()) { hidden = false; last = now; }                            // back once spin and tilt have settled
      if (!hidden && live.length < MAX && now - last > EVERY && document.visibilityState === 'visible' && el.offsetParent) { pop(now); last = now; }
      live = live.filter((x) => {
        const p = map.place(x.c.lat, x.c.lon);
        if (now - x.born > x.life || p.z < 0.15) { drop(x); return false; }
        x.x = p.x; x.y = p.y;
        x.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px)';
        x.el.style.opacity = Math.min(1, (p.z - 0.15) * 4).toFixed(2);
        return true;
      });
      requestAnimationFrame(frame);
    }
    if (!reduce) requestAnimationFrame(frame);
  }
  MI.home = { chips };
})(window.MI);
