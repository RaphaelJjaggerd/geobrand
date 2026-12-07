// Feature: stats. Your numbers, your last rounds as bars, and today's leaderboard (accounts only).
(function (MI) {
  const { app, game: Game } = MI, { $, fmt, esc } = app;
  const BOARD = [['Achieng', 4810], ['Tomás', 4620], ['Yuki', 4390], ['Lena', 4105], ['Omar', 3770], ['Priya', 3410], ['Mateus', 2980]];   // sample players
  app.onView('stats', () => {
    const S = app.S, h = S.history.slice(-7);
    // bars: height is the score out of 5,000; the number sits on top so it does not rely on colour
    $('stBars').innerHTML = h.map((v, i) => '<div class="bar-col"><span class="num">' + fmt(v) + '</span><i style="height:' + Math.max(4, Math.round(v / 50)) + '%"' + (i === h.length - 1 ? ' class="latest"' : '') + '></i></div>').join('');
    const mine = S.daily && S.daily.day === app.today() ? S.daily.last.total : null;
    const rows = BOARD.map((r) => ({ n: r[0], pts: r[1] }));
    if (S.user && mine !== null) rows.push({ n: S.user.name + ' (you)', pts: mine, you: true });
    rows.sort((a, b) => b.pts - a.pts);
    $('stBoard').innerHTML = rows.map((r, i) => '<div class="row' + (r.you ? ' you' : '') + '"><span class="daynum">' + (i + 1) + '</span><span class="who"><span class="nm">' + esc(r.n) + '</span></span><span class="pts">' + fmt(r.pts) + '</span></div>').join('');
    $('stNote').innerHTML = !S.user ? 'Sign in to appear on the leaderboard. <button type="button" class="link" data-act="account">Sign in</button>' : mine === null ? 'Play today\'s round to get on the board.' : 'Sample players, plus you.';
  });
})(window.MI);
