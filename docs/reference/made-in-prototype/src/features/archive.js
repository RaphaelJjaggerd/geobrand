// Feature: archive. Every past daily round can be replayed. Recent days are free, older ones come with Plus.
(function (MI) {
  const { app, game: Game } = MI, { $, fmt, esc, toast } = app, R = Game.RULES;
  app.onView('archive', () => {
    const d0 = new Date(), html = [];
    for (let i = 1; i <= R.ARCHIVE_DAYS; i++) {
      const no = Game.ROUND_NO - i; if (no < 1) break;
      const d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - i), lock = i > R.ARCHIVE_FREE_DAYS && !app.isPlus(), done = app.S.arch[no];
      html.push('<button type="button" class="row" data-act="arch" data-no="' + no + '" data-lock="' + lock + '"><span class="daynum' + (lock ? ' locked' : '') + '">' + d.getDate() + '</span><span class="who"><span class="nm">Round ' + no + '</span><span class="sub">' + esc(d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })) + '</span></span>' +
        (done !== undefined ? '<span class="pts">' + fmt(done) + '</span>' : '<span class="tag pill' + (lock ? ' locked' : '') + '">' + (lock ? 'Plus' : 'Play') + '</span>') + '</button>');
    }
    $('archList').innerHTML = html.join('');
    $('archChip').textContent = app.isPlus() ? 'All open' : R.ARCHIVE_FREE_DAYS + ' days free';
    $('archNote').textContent = app.isPlus() ? 'Plus is on: every past round is open.' : 'Replay any past round. The last ' + R.ARCHIVE_FREE_DAYS + ' days are free, older ones come with Plus.';
  });
  app.act('arch', (b) => {
    if (b.dataset.lock === 'true') { toast('Older rounds come with Plus.'); app.go('plus'); return; }
    app.startRound('archive', { list: Game.archive(+b.dataset.no), no: +b.dataset.no });
  });
})(window.MI);
