// Feature: Plus. One paid plan: no ads, unlimited practice and hints, the whole archive, bigger rooms.
(function (MI) {
  const { app, game: Game } = MI, { $, esc, toast } = app;
  $('plans').innerHTML = Game.PLANS.map((p, i) => '<button type="button" data-plan="' + p.id + '" aria-pressed="' + (i === 1) + '"><b>' + esc(p.name) + '</b><span class="price">' + esc(p.price) + '</span><span class="small">' + esc(p.per) + '</span>' + (p.note ? '<span class="tag pill">' + esc(p.note) + '</span>' : '') + '</button>').join('');
  function paint() {
    const on = app.isPlus();
    $('btnBuy').textContent = on ? 'Plus is on' : 'Get Plus'; $('btnBuy').disabled = on;
    $('plans').hidden = on;
    $('plusNote').textContent = on ? 'Thanks! Everything is unlocked. (Prototype: no payment was taken.)' : 'Prototype: no payment is taken. In the real app this opens Stripe or Paystack.';
  }
  app.onView('plus', paint);
  app.act('buy', () => {
    // buying needs an account, so a purchase is never tied to a guest session that could be lost
    if (!app.S.user) { MI.account.ask('Create an account first, so your Plus is never lost.', () => app.go('plus')); return; }
    app.S.plus = true; app.save(); paint(); toast('Plus is on. Everything is unlocked.');
  });
})(window.MI);
