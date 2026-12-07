// Feature: rooms. Friends pin the same five at the same time and see a live scoreboard.
// Prototype: the other players are bots. In the real app a room is a PartyKit room and these are real people.
(function (MI) {
  const { app, game: Game } = MI, { $, fmt, esc, toast } = app, R = Game.RULES;
  const BOTS = ['Achieng', 'Tomás', 'Yuki', 'Lena', 'Omar'];
  let room = null, joinTimers = [];
  const me = () => (app.S.user ? app.S.user.name : 'You');
  const code = () => ['LIME', 'PINK', 'BLUE', 'SUN'][Math.floor(Math.random() * 4)] + '-' + (10 + Math.floor(Math.random() * 90));

  function lobby() {
    $('roomHome').hidden = !!room; $('roomLobby').hidden = !room;
    if (!room) return;
    $('roomCodeShow').textContent = room.code;
    $('roomCount').textContent = room.players.length + ' of ' + room.size;
    $('roomPlayers').innerHTML = room.players.map((p) => '<div class="row' + (p.you ? ' you' : '') + '"><span class="daynum">' + esc(p.name.charAt(0).toUpperCase()) + '</span><span class="who"><span class="nm">' + esc(p.name) + (p.you ? ' (you)' : '') + '</span></span><span class="tag pill">' + (p.host ? 'Host' : 'Ready') + '</span></div>').join('');
    const host = room.players.some((p) => p.you && p.host);
    $('btnRoomStart').hidden = !host; $('btnRoomStart').disabled = room.players.length < 2;
    $('btnRoomStart').textContent = room.players.length < 2 ? 'Waiting for players…' : 'Start the game';
  }
  function open(asHost) {
    room = { code: asHost ? code() : ($('roomCode').value.trim().toUpperCase() || code()), size: app.isPlus() ? R.ROOM_PLUS : R.ROOM_FREE, players: [], games: 0 };
    if (asHost) room.players.push({ name: me(), you: true, host: true, total: 0 });
    else { room.players.push({ name: BOTS[0], bot: true, host: true, total: 0 }); room.players.push({ name: me(), you: true, total: 0 }); }
    // friends arrive over the next few seconds
    BOTS.slice(asHost ? 0 : 1, 3).forEach((n, i) => joinTimers.push(setTimeout(() => { if (!room || room.players.length >= room.size) return; room.players.push({ name: n, bot: true, total: 0 }); if (app.view() === 'room') lobby(); toast(n + ' joined'); }, 900 + i * 1100)));
    if (!asHost) joinTimers.push(setTimeout(() => { if (room && app.view() === 'room') { toast(BOTS[0] + ' started the game'); start(); } }, 4200));
    app.go('room');
  }
  function start() { room.players.forEach((p) => { p.total = 0; p.last = 0; }); room.games++; app.startRound('room', { list: Game.practice() }); }
  function leave() { joinTimers.forEach(clearTimeout); joinTimers = []; room = null; app.go('today'); }

  app.onView('room', lobby);
  app.act('friends', () => app.go('room'));
  app.act('room-new', () => { if (!app.S.user) { MI.account.ask('Hosting a room needs a free account. Friends can join without one.', () => open(true)); return; } open(true); });
  app.act('room-join', () => open(false));
  app.act('room-start', start);
  app.act('room-leave', leave);
  app.act('room-copy', () => { const link = location.origin + location.pathname + '?room=' + room.code; (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Invite link copied'), () => toast(link)); });

  // after each entry: everyone's points for it, and the running order
  app.onReveal((round, r) => {
    if (round.mode !== 'room' || !room) return;
    const cr = Game.crowd(round.list[round.i]);
    room.players.forEach((p) => {
      if (p.you) p.last = r.pts;
      else { const x = Math.random() * 100; p.last = x < cr.r + 12 ? 1000 : x < cr.c + 10 ? 250 + Math.floor(Math.random() * 70) * 10 : 0; }   // bots guess about as well as the crowd
      p.total += p.last;
    });
    const order = room.players.slice().sort((a, b) => b.total - a.total);
    $('rvRoom').hidden = false;
    $('rvRoom').innerHTML = order.map((p, i) => '<div class="row' + (p.you ? ' you' : '') + '"><span class="daynum">' + (i + 1) + '</span><span class="who"><span class="nm">' + esc(p.name) + '</span></span><span class="tag">+' + fmt(p.last) + '</span><span class="pts">' + fmt(p.total) + '</span></div>').join('');
  });
  app.onFinish((d) => {
    if (d.mode !== 'room' || !room) return;
    const order = room.players.slice().sort((a, b) => b.total - a.total), place = order.findIndex((p) => p.you) + 1, nth = ['', '1st', '2nd', '3rd'][place] || place + 'th';
    app.showResults(d, {
      code: room.code, title: place === 1 ? 'You won the room!' : 'You came ' + nth + ' of ' + order.length,
      rows: order.map((p, i) => '<div class="row' + (p.you ? ' you' : '') + '"><span class="daynum">' + (i + 1) + '</span><span class="who"><span class="nm">' + esc(p.name) + (p.you ? ' (you)' : '') + '</span></span><span class="pts">' + fmt(p.total) + '</span></div>').join(''),
    });
  });
  MI.rooms = { again: () => { if (room) start(); else app.go('room'); } };
})(window.MI);
