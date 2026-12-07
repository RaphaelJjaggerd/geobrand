// Feature: account. Everyone starts as a guest and can play. An account is only asked for when something needs it.
(function (MI) {
  const { app } = MI, { $, toast } = app;
  let after = null;   // what to do once the player has signed in
  function paint() { $('accountName').textContent = app.S.user ? app.S.user.name : 'Sign in'; }
  function ask(why, then) {
    after = then || null;
    $('signinWhy').textContent = why || 'An account keeps your streak, puts you on the leaderboard and lets you host rooms. Playing never needs one.';
    $('signinName').value = ''; app.openSheet('signin');
  }
  app.act('account', () => {
    if (!app.S.user) { ask(); return; }
    $('accountWho').textContent = app.S.user.name; $('accountPlan').textContent = app.isPlus() ? 'Plan: Plus.' : 'Plan: Free.';
    app.openSheet('account');
  });
  app.act('signin-go', () => {
    const name = $('signinName').value.trim(); if (!name) { toast('Type a name first.'); return; }
    // a guest who signs up keeps everything they have played so far
    app.S.user = { name }; app.save(); paint(); app.closeSheet(); toast('Welcome, ' + name + '. Your progress is saved.');
    const fn = after; after = null; if (fn) fn(); else app.go(app.view());
  });
  $('signinName').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.querySelector('[data-act="signin-go"]').click(); });
  app.act('signout', () => { app.S.user = null; app.save(); paint(); app.closeSheet(); toast('Signed out. You can keep playing as a guest.'); });
  MI.account = { ask, paint };
})(window.MI);
