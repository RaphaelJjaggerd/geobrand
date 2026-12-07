// Feature: today and results. What happens when a round ends, the results screen, sharing, and the Today card.
(function (MI) {
  const { app, game: Game } = MI, { $, fmt, esc, toast } = app, R = Game.RULES;
  let last = null;   // the round on the results screen

  const slim = (d) => ({ mode: d.mode, no: d.no, total: d.total, rows: d.res.map((r) => { const a = Game.answers(r.c)[r.ai]; return { n: r.c.n, sub: r.c.pk ? r.c.k : a.city + ', ' + a.c, pts: r.pts, g: Game.grade(r), hinted: r.hinted }; }) });

  app.onFinish((d) => {
    const S = app.S; last = slim(d);
    if (d.mode === 'daily') { S.stats.streak++; S.stats.played++; S.daily = { day: app.today(), last }; S.history.push(d.total); S.history = S.history.slice(-7); }
    if (d.mode === 'archive') S.arch[d.no] = d.total;
    if ((d.mode === 'daily' || d.mode === 'archive') && d.total > S.stats.best) S.stats.best = d.total;
    app.save(); app.paintStats();
    if (d.mode !== 'room') show();      // rooms.js shows results itself, with the standings
  });

  function show(room) {
    const t = last.total;
    $('rsTag').textContent = last.mode === 'daily' ? 'Round ' + Game.ROUND_NO : last.mode === 'archive' ? 'Round ' + last.no + ' · archive' : last.mode === 'places' ? 'Places practice' : last.mode === 'room' ? 'Room ' + room.code : 'Practice';
    $('rsTitle').textContent = room ? room.title : Game.title(t);
    app.go('results'); app.countUp($('rsTotal'), t);
    // sample: where this score sits among today's players
    const pct = Math.max(3, Math.min(99, Math.round(100 / (1 + Math.exp(-(t - 2900) / 700)))));
    $('rsSub').textContent = 'of 5,000.' + (last.mode === 'daily' || last.mode === 'archive' ? ' Better than ' + pct + '% of players.' : '');
    const word = { good: 'Region', close: 'Country', bad: 'Missed' };
    $('rsRows').innerHTML = last.rows.map((r) => '<div class="row"><span class="dot ' + r.g + '"></span><span class="who"><span class="nm">' + esc(r.n) + '</span><span class="sub">' + esc(r.sub) + '</span></span><span class="tag">' + word[r.g] + (r.hinted ? ', hint' : '') + '</span><span class="pts">' + fmt(r.pts) + '</span></div>').join('');
    $('rsRoom').hidden = !room;
    if (room) $('rsRoom').innerHTML = room.rows;
    $('btnAgain').textContent = room ? 'Play again' : last.mode === 'places' ? 'More places' : 'Practice';
  }
  app.showResults = (d, room) => { last = slim(d); show(room); };

  app.act('share', () => {
    const mark = { good: '🟩', close: '🟨', bad: '🟥' }, name = last.mode === 'daily' ? '#' + Game.ROUND_NO : last.mode === 'archive' ? '#' + last.no : last.mode;
    const text = 'Made In ' + name + '  ' + fmt(last.total) + '/5,000\n' + last.rows.map((r) => mark[r.g]).join('');
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Result copied'), () => toast(text));
  });
  app.act('again', () => { if (last.mode === 'room') MI.rooms.again(); else if (last.mode === 'places') practice('places'); else practice('practice'); });

  /* ---- Today: the daily round counts once a day ---- */
  const playedToday = () => app.S.daily && app.S.daily.day === app.today();
  app.onView('today', () => {
    const done = playedToday();
    $('btnDaily').textContent = done ? 'See today\'s result' : 'Play today';
    $('tIntro').textContent = done ? 'You scored ' + fmt(app.S.daily.last.total) + ' today. Come back tomorrow for round ' + (Game.ROUND_NO + 1) + '.' : 'Five brands and athletes. Drop a pin where each one is from.';
    $('plusLink').textContent = app.isPlus() ? 'Plus is on' : 'Go Plus';
  });
  app.act('daily', () => { if (playedToday()) { last = app.S.daily.last; show(); } else app.startRound('daily'); });

  /* ---- practice: free players get a few rounds a day ---- */
  const usedToday = () => (app.S.practice.day === app.today() ? app.S.practice.n : 0);
  function practice(mode) {
    if (!app.isPlus() && usedToday() >= R.FREE_PRACTICE) { toast('That was your ' + R.FREE_PRACTICE + ' free practice rounds for today.'); app.go('plus'); return; }
    app.S.practice = { day: app.today(), n: usedToday() + 1 }; app.save();
    app.startRound(mode);
  }
  app.act('practice', () => { const l = R.FREE_PRACTICE - usedToday(); $('practiceLeft').textContent = app.isPlus() ? 'Plus: practice as much as you like.' : l > 0 ? l + ' free ' + (l === 1 ? 'round' : 'rounds') + ' left today.' : 'No free rounds left today. Plus has no limit.'; app.openSheet('practice'); });
  app.act('practice-brands', () => practice('practice'));
  app.act('practice-places', () => practice('places'));
})(window.MI);
