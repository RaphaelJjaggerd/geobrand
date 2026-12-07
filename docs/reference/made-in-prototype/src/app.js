// Made In prototype: the core every feature plugs into. Views, sheets, buttons, saved state.
// A feature file registers what it needs:  app.act('name', fn)  for a data-act button,  app.onView('archive', fn)  to paint a view.
window.MI = window.MI || {};
(function (MI) {
  const Game = MI.game, R = Game.RULES;
  const $ = (id) => document.getElementById(id), root = $('app');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const bind = (k, v) => document.querySelectorAll('[data-bind="' + k + '"]').forEach((e) => { e.textContent = v; });
  const reduce = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };

  /* ---- saved state. In the real app this lives on the server; here it is one localStorage entry. ---- */
  const KEY = 'madein-prototype-v1';
  const fresh = () => ({
    stats: { streak: 12, best: 4620, played: 141, regions: 451, pins: 705 },   // sample numbers to start with
    history: [3120, 2890, 4010, 3540, 2250, 3900], // last scores, oldest first (sample)
    plus: false, user: null, daily: null, arch: {}, practice: { day: '', n: 0 },
  });
  let S = fresh();
  try { S = Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

  function toast(t) {
    root.querySelectorAll('.toast').forEach((n) => n.remove());
    const n = document.createElement('div'); n.className = 'toast'; n.setAttribute('role', 'status'); n.textContent = t;
    root.appendChild(n); setTimeout(() => n.remove(), 2600);
  }
  function countUp(el, to, prefix) {
    if (reduce) { el.textContent = (prefix || '') + fmt(to); return; }
    const t0 = performance.now();
    (function step(now) { const t = Math.min(1, (now - t0) / 700), e = 1 - Math.pow(1 - t, 3); el.textContent = (prefix || '') + fmt(to * e); if (t < 1) requestAnimationFrame(step); })(t0);
  }

  /* ---- views ---- */
  const painters = {}; let view = 'today';
  function go(v) {
    view = v; closeSheet();
    root.querySelectorAll('[data-view]').forEach((s) => { s.hidden = s.dataset.view !== v; });
    root.dataset.at = v;
    root.querySelectorAll('.tabs a').forEach((a) => { if (a.dataset.tab === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const el = root.querySelector('[data-view="' + v + '"]'); if (el) el.scrollTop = 0;
    (painters[v] || []).forEach((fn) => fn());
  }
  const onView = (v, fn) => { (painters[v] = painters[v] || []).push(fn); };

  /* ---- sheets ---- */
  function openSheet(name) {
    let title = '';
    root.querySelectorAll('[data-sheet]').forEach((p) => { p.hidden = p.dataset.sheet !== name; if (!p.hidden) title = p.dataset.title; });
    $('sheetTitle').textContent = title; $('scrim').hidden = false;
    const f = root.querySelector('[data-sheet="' + name + '"] input'); if (f) setTimeout(() => f.focus(), 50);
  }
  function closeSheet() { $('scrim').hidden = true; }
  $('scrim').addEventListener('click', (e) => { if (e.target === $('scrim')) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

  /* ---- buttons: every [data-act] goes through here ---- */
  const acts = {};
  const act = (name, fn) => { acts[name] = fn; };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.tagName === 'A') e.preventDefault();
    const fn = acts[b.dataset.act]; if (fn) fn(b, e);
  });
  // single-choice groups (report reasons, plans)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.choices button, .plans button'); if (!b) return;
    b.parentNode.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
  act('tab', (b) => go(b.dataset.tab));
  act('home', () => go('today'));
  act('close-sheet', closeSheet);
  act('help', () => openSheet('help'));
  act('plus', () => go('plus'));
  act('reset-demo', () => { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); });

  /* ---- shared paint: the numbers that show on several screens ---- */
  function paintStats() {
    bind('streak', S.stats.streak); bind('best', fmt(S.stats.best)); bind('played', S.stats.played);
    bind('accuracy', Math.round(100 * S.stats.regions / Math.max(1, S.stats.pins)) + '%');
  }
  bind('round', Game.ROUND_NO);
  bind('date', new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
  function tickNext() {
    const d = new Date(), left = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) - d, p = (n) => String(n).padStart(2, '0');
    bind('next', p(Math.floor(left / 36e5)) + ':' + p(Math.floor(left / 6e4) % 60) + ':' + p(Math.floor(left / 1e3) % 60));
  }
  tickNext(); setInterval(tickNext, 1000);

  /* ---- prototype only: phone frame or full web page ---- */
  function preview(mode) {
    document.body.classList.toggle('framed', mode === 'phone');
    document.querySelectorAll('[data-preview]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preview === mode)));
    window.dispatchEvent(new Event('resize'));
  }
  document.querySelectorAll('[data-preview]').forEach((b) => b.addEventListener('click', () => preview(b.dataset.preview)));
  preview(/[?&]view=web/.test(location.search) ? 'web' : 'phone');

  MI.app = { $, root, esc, fmt, bind, toast, countUp, go, onView, act, openSheet, closeSheet, paintStats, save, today, reduce, get S() { return S; }, view: () => view, isPlus: () => S.plus };
})(window.MI);
