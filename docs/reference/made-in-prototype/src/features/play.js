// Feature: play. One round of five: the entry card, timer, pin, hint, lock in, reveal, report.
// app.startRound(mode, { list, no }) with mode 'daily' | 'archive' | 'practice' | 'places' | 'room'.
(function (MI) {
  const { app, game: Game, geo: G } = MI, { $, fmt, esc, toast } = app, R = Game.RULES;
  let round = null, guess = null, timer = 0, left = 0, tickAt = 0;
  const revealHooks = [], finishHooks = [];

  // the map fills the whole screen behind the cards, and fits itself into the space between them
  const view = document.querySelector('.view.play'), top = view.querySelector('.play-top'), dock = view.querySelector('.dock'), modeBar = view.querySelector('.map-mode');
  function insets() {
    const m = $('map').getBoundingClientRect(), t = top.getBoundingClientRect(), d = dock.getBoundingClientRect(), b = modeBar.getBoundingClientRect();
    return { top: t.bottom - m.top + 10, bottom: m.bottom - Math.min(d.top, b.top) + 10 };
  }
  const map = MI.createMap($('map'), {
    style: window.SKIN.map, mode: 'globe', insets, zoomOut: 0.35,
    onTap(lat, lon) {
      if (!round || round.phase !== 'guess') return;
      guess = { lat, lon, f: G.hit(lat, lon) };
      map.setMarks({ guess, guessF: guess.f });
      paintDock();
    },
  });
  // when the cards change height, tell the CSS (the map buttons sit on the dock) and refit the map
  if (window.ResizeObserver) new ResizeObserver(() => { view.style.setProperty('--dock-h', dock.offsetHeight + 'px'); map.measure(); }).observe(dock);
  if (window.ResizeObserver) new ResizeObserver(() => map.measure()).observe(top);
  const cur = () => round.list[round.i];
  const total = () => round.res.reduce((a, r) => a + (r ? r.pts : 0), 0);

  function startRound(mode, opts) {
    opts = opts || {};
    const list = opts.list || (mode === 'daily' ? Game.daily() : mode === 'places' ? Game.pickPlaces() : Game.practice());
    round = { mode, list, no: opts.no, i: 0, res: [], phase: 'guess', hints: mode === 'room' ? 0 : R.FREE_HINTS, hinted: [], reported: [] };
    app.go('play'); requestAnimationFrame(() => { map.measure(); map.reset(); });
    entry();
  }
  function entry() {
    guess = null; round.phase = 'guess';
    map.setMarks({});
    left = R.TIME; tickAt = performance.now();
    clearInterval(timer); timer = setInterval(tick, 100);
    paintPlay();
  }
  function tick() {
    if (!$('scrim').hidden) { tickAt = performance.now(); return; }   // the clock waits while a sheet is open
    const t = performance.now(); left -= t - tickAt; tickAt = t;
    if (left <= 0) { left = 0; confirm(); }
    paintTimer();
  }
  function paintTimer() {
    const sec = Math.ceil(left / 1000);
    $('timerBar').style.width = (Math.max(0, left / R.TIME) * 100).toFixed(1) + '%';
    $('timerNum').textContent = sec;
    $('timer').dataset.low = String(sec <= 5 && round.phase === 'guess');
  }
  function paintPlay() {
    const c = cur(), hinted = round.hinted[round.i] ? ' · in ' + Game.countries(c) : '';
    $('pAvatar').textContent = c.i; $('pName').textContent = c.n;
    $('pTier').textContent = c.pk ? c.k : Game.TIER[c.d];
    $('pMeta').textContent = c.pk ? 'Pin this ' + c.k.toLowerCase() + hinted : c.k + (Game.isPerson(c) ? ' · born ' : ' · founded ') + c.y + hinted;
    $('pScore').textContent = fmt(total());
    $('pips').innerHTML = round.list.map((x, i) => '<span class="pip ' + (round.res[i] ? Game.grade(round.res[i]) : i === round.i ? 'now' : '') + '"></span>').join('');
    $('pips').setAttribute('aria-label', 'Entry ' + (round.i + 1) + ' of ' + round.list.length);
    paintTimer(); paintDock();
  }
  function paintDock() {
    const rev = round.phase === 'reveal';
    $('dockGuess').hidden = rev; $('reveal').hidden = !rev; $('timer').hidden = rev;
    $('btnHint').hidden = rev || round.mode === 'room' || !!round.hinted[round.i] || cur().pk === 'country';
    $('btnHint').textContent = round.hints > 0 ? 'Hint (' + round.hints + ' free)' : 'Hint';
    if (rev) return;
    $('pinLabel').textContent = !guess ? 'Tap the map to drop a pin' : guess.f ? (guess.f.r && guess.f.r !== guess.f.c ? guess.f.r + ', ' : '') + guess.f.c : 'Open sea. Tap land to pin.';
    $('btnConfirm').disabled = !guess;
  }
  function giveHint() { round.hinted[round.i] = true; paintPlay(); map.jump(Game.answers(cur())[0].c); }
  function hint() {
    if (round.hints > 0) { round.hints--; giveHint(); }
    else if (app.isPlus()) giveHint();
    else { $('btnAd').disabled = false; $('btnAd').textContent = 'Watch a short ad for a hint'; app.openSheet('hints'); }
  }
  // stands in for a rewarded ad
  function hintAd() {
    let n = 3; const b = $('btnAd'); b.disabled = true;
    (function step() { if (n === 0) { app.closeSheet(); if (round && round.phase === 'guess') giveHint(); return; } b.textContent = 'Ad playing… ' + n; n--; setTimeout(step, 800); })();
  }
  function confirm() {
    if (!round || round.phase !== 'guess') return;
    clearInterval(timer);
    const c = cur(), r = Game.settle(c, guess, !!round.hinted[round.i]), list = Game.answers(c), a = list[r.ai];
    r.c = c; r.hinted = !!round.hinted[round.i]; round.res[round.i] = r; round.phase = 'reveal';
    if (!c.pk && round.mode !== 'room') { app.S.stats.pins++; if (r.region) app.S.stats.regions++; }
    // the right place lights up, a line runs from the pin to it, and the map frames both
    const fs = G.FR.concat(G.FC).filter((f) => list.some((x) => f.c === x.c && (c.pk === 'country' || f.r === x.r || !f.r)));
    map.setMarks({ guess, guessF: guess && !r.region ? guess.f : null, answers: c.pk && c.pk !== 'city' ? [] : list, answerFs: fs, line: guess && !(c.pk && c.pk !== 'city' && r.region) ? [guess, a] : null });
    // frame both after the reveal card has its final height
    requestAnimationFrame(() => { map.measure(); if (guess) map.fit(guess, a); else map.animateTo(a.lat, a.lon, 0.12, 600); });

    $('reveal').dataset.result = Game.grade(r);
    $('rvStatus').textContent = !guess ? 'Out of time' : r.region ? (c.pk && c.pk !== 'city' ? 'Got it!' : r.km <= R.NEAR_KM ? 'Spot on!' : 'Right region!') : r.country ? 'Right country' : 'Wrong country';
    $('rvLabel').textContent = c.pk ? (c.pk === 'country' ? 'The country shaded' : c.pk === 'region' ? 'A region of' : 'A city in') : Game.isPerson(c) ? 'Born in' : c.oc ? 'Founded in ' + c.ocity + ', based in' : 'From';
    $('rvPlace').textContent = c.pk === 'country' ? c.n : c.pk === 'region' ? list.map((x) => x.c).join(' or ') : c.pk ? (a.r && a.r !== a.city ? a.r + ', ' : '') + a.c : a.city;
    $('rvRegion').textContent = c.pk ? '' : (a.r && a.r !== a.city ? a.r + ', ' : '') + a.c;
    $('rvKm').textContent = r.km === null ? 'No pin' : c.pk && c.pk !== 'city' && r.region ? 'Inside' : r.km < 1 ? 'Under 1 km away' : fmt(r.km) + ' km away';
    app.countUp($('rvPts'), r.pts, '+');
    $('rvBar').style.width = '0%'; requestAnimationFrame(() => { $('rvBar').style.width = (r.pts / 10) + '%'; });
    const cr = c.pk ? null : Game.crowd(c);
    $('rvCrowd').hidden = !cr || round.mode === 'room';
    if (cr) $('rvCrowd').textContent = (r.hinted ? 'Hint used, so 500 at most. ' : '') + cr.c + '% of players found the country, ' + cr.r + '% the region.';
    $('btnReport').hidden = !!c.pk; $('btnReport').disabled = !!round.reported[round.i];
    $('rvRoom').hidden = true;
    $('btnNext').textContent = round.i === round.list.length - 1 ? 'See results' : 'Next';
    revealHooks.forEach((fn) => fn(round, r));
    paintPlay();
  }
  function next() {
    if (round.i < round.list.length - 1) { round.i++; entry(); return; }
    const done = { mode: round.mode, no: round.no, res: round.res, total: total() };
    round = null; clearInterval(timer);
    finishHooks.forEach((fn) => fn(done));
  }
  function quit() { clearInterval(timer); round = null; app.go('today'); }

  const setMode = (m) => { map.setMode(m); document.querySelectorAll('[data-act="globe"],[data-act="flat"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.act === m))); };
  app.act('confirm', confirm); app.act('next', next); app.act('hint', hint); app.act('hint-ad', hintAd);
  app.act('globe', () => setMode('globe')); app.act('flat', () => setMode('flat'));
  app.act('zin', () => map.zoomBy(1.6)); app.act('zout', () => map.zoomBy(1 / 1.6)); app.act('reset', () => map.reset());
  app.act('quit', () => { $('quitWhy').textContent = round && round.mode === 'daily' ? 'Today\'s round only counts once. If you leave now you can start it again.' : 'Your pins so far will be lost.'; app.openSheet('quit'); });
  app.act('quit-yes', quit);
  // players flag answers they think are wrong; in the real app this lands in the admin review queue
  app.act('report', () => {
    $('repWho').textContent = cur().n + ': ' + $('rvPlace').textContent + ', ' + $('rvRegion').textContent;
    $('repWhy').querySelectorAll('button').forEach((x, i) => x.setAttribute('aria-pressed', String(i === 0)));
    $('repNote').value = ''; app.openSheet('report');
  });
  app.act('report-send', () => { round.reported[round.i] = true; $('btnReport').disabled = true; app.closeSheet(); toast('Thanks. We will check this answer.'); });

  app.startRound = startRound;
  app.onReveal = (fn) => revealHooks.push(fn);
  app.onFinish = (fn) => finishHooks.push(fn);
  app.round = () => round;
  window.__mi = { map, round: () => round, setFirst(c) { if (round) { round.list[round.i] = typeof c === 'string' ? Game.BY[c] : c; entry(); } } };   // for automated checks
})(window.MI);
