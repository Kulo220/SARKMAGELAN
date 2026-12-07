// =====================================================================
//  Appli Windows : interface « console de bord »
//   - barre de commande unique (fondue avec les boutons de la fenêtre)
//   - rail d'icônes à gauche (s'élargit au survol, peut rester ouvert)
//   - le Pont : accueil propre à l'appli (jeu, session, missions, orga)
//   - palette de commandes (Ctrl+K) et écran de connexion de l'appli
//  Les fonctions restent celles du site : seule l'interface change.
//  Ne fait rien dans un navigateur.
// =====================================================================
let c;
const desk = typeof window !== 'undefined' && window.sarkDesktop ? window.sarkDesktop : null;
let landed = false;
let renderTimer = null;
let prefs = {};

// ---------------------------------------------------------------- icônes (traits de 1,75 px, 24 × 24)
const ICONS = {
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6 9.8V20h12V9.8"/><path d="M10 20v-5h4v5"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M9 15l2 2 4-4"/>',
  logbook: '<path d="M6 4h11a1 1 0 0 1 1 1v15H7.5A1.5 1.5 0 0 1 6 18.5z"/><path d="M6 18.5A1.5 1.5 0 0 1 7.5 17H18"/><path d="M10 4v6l1.5-1.2L13 10V4"/>',
  bars: '<path d="M6 17v-5M11 17V7M16 17v-8M3.5 20.5h17"/>',
  bulb: '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
  patch: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M12.5 10l.9 1.9 1.9.9-1.9.9-.9 1.9-.9-1.9-1.9-.9 1.9-.9z"/>',
  bell: '<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  columns: '<path d="M3 9l9-5 9 5"/><path d="M5.5 10v8M10 10v8M14 10v8M18.5 10v8M3 20.5h18"/>',
  people: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.6 14.6c2.2-.3 4.2 1 4.9 3.6"/>',
  idcard: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 15.5c.5-1.3 1.6-2 3-2s2.5.7 3 2M14 10h4M14 13h3"/>',
  ship: '<path d="M12 3l3 7 5 3-5 1.5L13 21h-2l-2-6.5L4 13l5-3z"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5V8h3.5"/><path d="M12 8v4.5l3 2"/>',
  wrench: '<path d="M14.6 5.4a4 4 0 0 0-5.2 5.2L4 16l4 4 5.4-5.4a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.6-.5-.5-2.6z"/>',
  gem: '<path d="M7 4h10l4 5-9 11L3 9z"/><path d="M3 9h18M9.5 4L12 9l2.5-5M12 9v11"/>',
  recycle: '<path d="M20 12a8 8 0 0 1-13.7 5.6"/><path d="M4 12a8 8 0 0 1 13.7-5.6"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  crate: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
  coins: '<ellipse cx="9" cy="7" rx="5" ry="2.5"/><path d="M4 7v4c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5V7"/><path d="M14 10.6c3.3 0 6 1.1 6 2.5v4c0 1.4-2.7 2.5-6 2.5-2.4 0-4.4-.6-5.4-1.4"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1"/>',
  monitor: '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.5V20"/>',
  pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/>',
  pencil: '<path d="M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z"/><path d="M13.5 7.5l3 3"/>',
  layers: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  power: '<path d="M12 3v8"/><path d="M6.6 6.6a7.5 7.5 0 1 0 10.8 0"/>',
  reload: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chat: '<path d="M4 5.5h16v10.5H9.5L5 19.5V16H4z"/><path d="M8 10h8M8 13h5"/>',
};
const svg = (name, size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const TAB_ICON = {
  bridge: 'compass', today: 'home', goals: 'target', sessions: 'calendar', calendar: 'logbook', stats: 'bars', tips: 'bulb',
  patchnotes: 'patch', notifications: 'bell', members: 'people', profile: 'idcard', fleet: 'ship', history: 'history',
  ships: 'ship', mining: 'gem', salvage: 'recycle', trade: 'crate', payout: 'coins', equipment: 'shield', admin: 'gear',
};
const GROUP_ICON = { orga: 'columns', tools: 'wrench' };
const TITLES = { bridge: 'Pont de commandement' };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const keyLabel = (k) => (k ? k.replace('Control', 'Ctrl').split('+').join('+') : '');

export function init(ctx) {
  c = ctx;
  if (!desk) return;
  const root = document.documentElement;
  if (desk.features) root.classList.add('desk-v11');
  try { if (localStorage.getItem('sark-rail-pinned') === '1') root.classList.add('rail-pinned'); } catch { /* indisponible */ }
  c.appRender = () => render();
  buildBar();
  buildRail();
  buildBridgePanel();
  buildLogin();
  buildPalette();
  watchPanels();
  desk.setTitlebar?.({ color: '#070b12', symbolColor: '#d8c7a6', height: 44 })?.catch?.(() => {});
  desk.info?.().then((p) => { prefs = p || {}; titles(); }).catch(() => {});
  desk.onState?.((p) => { prefs = p || prefs; titles(); syncOverlayBtn(); });
  setInterval(tickChrono, 1000);
}

// ---------------------------------------------------------------- barre de commande
function buildBar() {
  const bar = $('#desk-titlebar');
  if (!bar) return;
  const status = $('#desk-status');
  const upd = $('#desk-update');
  bar.textContent = '';
  bar.append(
    el('<div class="ab-brand"><img src="logo.svg" alt=""><span>SARK MAGELAN</span></div>'),
    el('<span class="ab-sep" aria-hidden="true"></span>'),
    el('<h1 class="ab-title" id="ab-title">Pont de commandement</h1>'),
    el('<span class="ab-fill"></span>'),
    el(`<button type="button" class="ab-search" id="ab-search" title="Aller à une page ou lancer une action (Ctrl+K)">${svg('search', 16)}<span>Aller à une page ou une action</span><kbd>Ctrl K</kbd></button>`),
  );
  if (desk.features) {
    bar.append(el(`<div class="ab-actions">
      <button type="button" class="ab-icon" data-ab="quick">${svg('pencil', 18)}</button>
      <button type="button" class="ab-icon" data-ab="overlay" aria-pressed="false">${svg('layers', 18)}</button>
      <button type="button" class="ab-icon" data-ab="launch" title="Lancer Star Citizen">${svg('play', 18)}</button>
    </div>`));
  }
  if (status) bar.append(status);
  if (upd) bar.append(upd);
  const user = el('<div class="ab-user"></div>');
  for (const id of ['ingame-btn', 'bell-btn', 'me-btn', 'logout-btn']) { const b = document.getElementById(id); if (b) user.append(b); }
  bar.append(user);
  // icônes de la console à la place des émojis
  const bell = $('#bell-btn');
  if (bell) { [...bell.childNodes].forEach((n) => { if (n.nodeType === 3) n.remove(); }); bell.insertAdjacentHTML('afterbegin', svg('bell', 18)); }
  const lo = $('#logout-btn .lo-icon');
  if (lo) lo.innerHTML = svg('power', 17);
  const chat = $('#chat-fab');
  if (chat) { [...chat.childNodes].forEach((n) => { if (n.nodeType === 3) n.remove(); }); chat.insertAdjacentHTML('afterbegin', svg('chat', 22)); }
  bar.addEventListener('click', onBarClick);
  titles();
}
function titles() {
  const q = $('[data-ab="quick"]');
  if (q) q.title = `Noter un gain${prefs.quickKey ? ` (${keyLabel(prefs.quickKey)})` : ''}`;
  const o = $('[data-ab="overlay"]');
  if (o) o.title = `Overlay en jeu${prefs.overlayKey ? ` (${keyLabel(prefs.overlayKey)})` : ''}`;
}
function syncOverlayBtn() { const o = $('[data-ab="overlay"]'); if (o) o.setAttribute('aria-pressed', String(!!prefs.overlayVisible)); }
async function onBarClick(e) {
  if (e.target.closest('#ab-search')) { openPalette(); return; }
  const b = e.target.closest('[data-ab]');
  if (!b) return;
  act(b.dataset.ab);
}
async function act(what) {
  if (what === 'quick') { if (desk.openQuick) desk.openQuick(); else { c.showTab('today'); $('#gain-amount')?.focus(); } }
  if (what === 'overlay' && desk.toggleOverlay) { const on = await desk.toggleOverlay(); prefs.overlayVisible = !!on; syncOverlayBtn(); }
  if (what === 'launch') desk.launchGame?.();
}

// ---------------------------------------------------------------- rail
function wrapLabel(btn) {
  for (const n of [...btn.childNodes]) {
    if (n.nodeType === 3 && n.textContent.trim()) {
      const s = document.createElement('span');
      s.className = 'tl';
      s.textContent = n.textContent.trim();
      n.replaceWith(s);
    }
  }
}
function buildRail() {
  const nav = $('#main-nav');
  if (!nav) return;
  const bridge = el('<button class="tab" data-tab="bridge"><span class="si"></span>Pont</button>');
  nav.prepend(bridge);
  bridge.addEventListener('click', () => c.showTab('bridge'));
  for (const t of $$('.side-nav .tab')) {
    const si = $('.si', t);
    if (si && TAB_ICON[t.dataset.tab]) si.innerHTML = svg(TAB_ICON[t.dataset.tab], t.closest('.side-sub') ? 17 : 20);
    wrapLabel(t);
  }
  for (const g of $$('.side-group')) {
    const b = $('.side-group-btn', g);
    const si = $('.si', b);
    if (si && GROUP_ICON[g.dataset.group]) si.innerHTML = svg(GROUP_ICON[g.dataset.group]);
    wrapLabel(b);
  }
  const app = $('#app-btn .si');
  if (app) app.innerHTML = svg('monitor');
  const foot = $('.side-foot');
  if (foot) {
    const pinned = document.documentElement.classList.contains('rail-pinned');
    const pin = el(`<button type="button" class="rail-pin" aria-pressed="${pinned}"><span class="si">${svg('pin')}</span><span class="tl">Garder le menu ouvert</span></button>`);
    pin.addEventListener('click', () => {
      const on = document.documentElement.classList.toggle('rail-pinned');
      pin.setAttribute('aria-pressed', String(on));
      try { localStorage.setItem('sark-rail-pinned', on ? '1' : '0'); } catch { /* indisponible */ }
    });
    foot.append(pin);
  }
}

// ---------------------------------------------------------------- écran de connexion
function buildLogin() {
  const view = $('#login-view');
  if (!view || $('.lg-hero', view)) return;
  view.prepend(el(`<div class="lg-hero">
    <img src="logo.svg" alt="">
    <p class="lg-name">SARK<b>MAGELAN</b></p>
    <p class="lg-text">La console de bord de l'orga, à garder ouverte pendant que tu joues : session, missions, gains et sorties du groupe.</p>
  </div>`));
}

// ---------------------------------------------------------------- pages : titre + transition
function currentTab() {
  const p = $$('main > .panel').find((x) => !x.hidden);
  return p ? p.id.replace(/^tab-/, '') : '';
}
function labelOf(tab) {
  if (TITLES[tab]) return TITLES[tab];
  const t = $(`.side-nav .tab[data-tab="${tab}"] .tl`);
  return t ? t.textContent : '';
}
function watchPanels() {
  const main = $('main');
  if (!main) return;
  let last = currentTab();
  new MutationObserver(() => {
    const now = currentTab();
    if (now === last) return;
    last = now;
    const title = $('#ab-title');
    if (title) title.textContent = labelOf(now);
    const p = document.getElementById(`tab-${now}`);
    if (p) { p.classList.remove('enter'); void p.offsetWidth; p.classList.add('enter'); setTimeout(() => p.classList.remove('enter'), 260); }
    if (now === 'bridge') renderBridge();
  }).observe(main, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
}

// ---------------------------------------------------------------- palette de commandes
let cpItems = [];
let cpIndex = 0;
function buildPalette() {
  const cp = el(`<div class="cp" id="cp" hidden role="dialog" aria-modal="true" aria-label="Aller à une page ou lancer une action">
    <div class="cp-box">
      <div class="cp-input">${svg('search', 18)}<input id="cp-q" type="text" placeholder="Aller à une page ou lancer une action" autocomplete="off" spellcheck="false" aria-label="Rechercher"></div>
      <ul class="cp-list" id="cp-list" role="listbox"></ul>
    </div>
  </div>`);
  document.body.append(cp);
  cp.addEventListener('mousedown', (e) => { if (e.target === cp) closePalette(); });
  $('#cp-q').addEventListener('input', () => { cpIndex = 0; renderPalette(); });
  $('#cp-list').addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) runItem(Number(li.dataset.i)); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (!c.state.user) return;
      e.preventDefault();
      if ($('#cp').hidden) openPalette(); else closePalette();
      return;
    }
    if ($('#cp').hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); cpIndex = Math.min(cpIndex + 1, Math.max(0, filtered().length - 1)); renderPalette(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); cpIndex = Math.max(cpIndex - 1, 0); renderPalette(); }
    if (e.key === 'Enter') { e.preventDefault(); runItem(cpIndex); }
  });
}
function paletteItems() {
  const items = [];
  for (const t of $$('.side-nav .tab')) {
    if (t.id === 'admin-tab' && t.hidden) continue;
    const label = $('.tl', t)?.textContent || '';
    if (!label) continue;
    items.push({ label: TITLES[t.dataset.tab] || label, kind: 'Page', icon: TAB_ICON[t.dataset.tab] || 'compass', run: () => c.showTab(t.dataset.tab) });
  }
  const add = (label, icon, run, when = true) => { if (when) items.push({ label, kind: 'Action', icon, run }); };
  add('Noter un gain', 'pencil', () => act('quick'));
  add('Afficher ou masquer l\'overlay', 'layers', () => act('overlay'), !!desk.toggleOverlay);
  add('Lancer Star Citizen', 'play', () => act('launch'), !!desk.launchGame);
  add('Créer un objectif', 'plus', () => { c.showTab('goals'); setTimeout(() => $('#goal-new-btn')?.click(), 60); });
  add('Partager un bon plan', 'bulb', () => { c.showTab('tips'); setTimeout(() => $('#tip-new-btn')?.click(), 60); });
  add('Synchro du jeu', 'logbook', () => c.showTab('calendar'));
  add('Réglages de l\'appli', 'monitor', () => $('#app-btn')?.click());
  add('Actualiser la page', 'reload', () => location.reload());
  return items;
}
function filtered() {
  const q = norm($('#cp-q')?.value).trim();
  return q ? cpItems.filter((x) => norm(x.label).includes(q)) : cpItems;
}
function renderPalette() {
  const list = filtered();
  const { esc } = c;
  $('#cp-list').innerHTML = list.length
    ? list.map((x, i) => `<li data-i="${i}" role="option" class="${i === cpIndex ? 'on' : ''}" aria-selected="${i === cpIndex}">${svg(x.icon, 18)}<span>${esc(x.label)}</span><span class="cp-kind">${x.kind}</span></li>`).join('')
    : '<li class="cp-empty">Rien ne correspond. Essaie « flotte », « minage » ou « noter ».</li>';
  $('#cp-list li.on')?.scrollIntoView({ block: 'nearest' });
}
function openPalette() {
  cpItems = paletteItems();
  cpIndex = 0;
  $('#cp-q').value = '';
  renderPalette();
  $('#cp').hidden = false;
  setTimeout(() => $('#cp-q').focus(), 0);
}
function closePalette() { $('#cp').hidden = true; }
function runItem(i) {
  const it = filtered()[i];
  if (!it) return;
  closePalette();
  it.run();
}

// ---------------------------------------------------------------- le Pont
function buildBridgePanel() {
  const main = $('main');
  if (!main || $('#tab-bridge')) return;
  const p = el('<div class="panel" id="tab-bridge" hidden><div class="br" id="br"></div></div>');
  main.prepend(p);
  p.addEventListener('click', onBridgeClick);
}

/** appelé à chaque rendu du site */
export function render() {
  if (!desk || !c?.state.user) return;
  if (!landed) {
    landed = true;
    // au lancement de l'appli : on arrive sur le Pont (un simple rechargement garde la page en cours)
    let first = true;
    try { first = !sessionStorage.getItem('sark-landed'); sessionStorage.setItem('sark-landed', '1'); } catch { /* indisponible */ }
    if (first) c.showTab('bridge');
  }
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderBridge, 120);
}

const hhmmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
function tickChrono() {
  const ch = document.getElementById('br-chrono');
  if (!ch || !ch.dataset.since) return;
  ch.textContent = hhmmss(Date.now() - Number(ch.dataset.since));
}

function renderBridge() {
  const box = document.getElementById('br');
  if (!box || $('#tab-bridge').hidden || !c?.state.user) return;
  const { esc, fmt, fmtShort, pseudo, state, timeAgo } = c;
  const me = c.me?.() || {};
  const meId = state.user.id;
  const live = c.deskLive?.() || null;
  const today = c.localDate();
  const hour = new Date().getHours();
  const hello = `${hour >= 5 && hour < 18 ? 'Bonjour' : 'Bonsoir'} ${pseudo(meId)}`;
  const dateTxt = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  // ------- bande de vol
  let strip;
  if (!live) {
    strip = `<section class="br-strip off"><div class="br-status"><span class="br-light"></span><div>
      <p class="br-chrono">Console</p>
      <p class="br-sub">Mets l'appli à jour (« Mon appli », puis « Rechercher une mise à jour ») pour voir ici ta session de jeu en direct.</p></div></div>
      <div class="br-actions"><button type="button" class="btn btn-primary" data-br="quick">Noter un gain</button></div></section>`;
  } else if (live.running) {
    const syncTxt = live.sync === 'active' ? 'Synchro du jeu active' : live.sync === 'waiting' ? 'Synchro en attente du journal du jeu' : 'Synchro du jeu arrêtée';
    strip = `<section class="br-strip on">
      <div class="br-status"><span class="br-light"></span><div>
        <p class="br-state">Star Citizen est lancé</p>
        <p class="br-chrono" id="br-chrono" data-since="${live.since || Date.now()}">${hhmmss(Date.now() - (live.since || Date.now()))}</p>
        <p class="br-sub">${esc(syncTxt)}</p></div></div>
      <dl class="br-readouts">
        <div><dt>Noté cette session</dt><dd class="amber">+${fmt(live.earned)}</dd></div>
        <div><dt>Missions terminées</dt><dd>${live.missionsDone}</dd></div>
        <div><dt>Achats</dt><dd class="${live.buys ? 'neg' : ''}">${live.buys ? `−${fmt(live.buys)}` : '0'}</dd></div>
        <div><dt>Ventes</dt><dd class="${live.sells ? 'pos' : ''}">${live.sells ? `+${fmt(live.sells)}` : '0'}</dd></div>
      </dl>
      <div class="br-actions">
        <button type="button" class="btn btn-primary" data-br="quick">Noter un gain</button>
        <button type="button" class="btn" data-br="overlay">${prefs.overlayVisible ? 'Masquer l\'overlay' : 'Afficher l\'overlay'}</button>
      </div></section>`;
  } else {
    const last = (c.deskSessions?.() || [])[0];
    const lastTxt = last
      ? `Dernière session : ${new Date(last.start).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, ${dur(last.minutes)}, +${fmt(last.earned)} aUEC notés.`
      : 'La synchro et l\'overlay démarrent tout seuls quand tu lances le jeu.';
    strip = `<section class="br-strip off">
      <div class="br-status"><span class="br-light"></span><div>
        <p class="br-state">Star Citizen est fermé</p>
        <p class="br-chrono">Hors jeu</p>
        <p class="br-sub">${esc(lastTxt)}</p></div></div>
      <div class="br-actions">
        <button type="button" class="btn btn-primary" data-br="launch">Lancer Star Citizen</button>
        <button type="button" class="btn" data-br="quick">Noter un gain</button>
      </div></section>`;
  }

  // ------- missions à noter
  const pending = c.logsync?.getPending() || [];
  const pendingHtml = `<section class="br-panel br-wide ${pending.length ? 'attn' : ''}">
    <h2>Missions à noter ${pending.length ? `<small>${pending.length} en attente</small>` : ''}</h2>
    ${pending.length ? `<ul class="br-list">${pending.slice(0, 5).map((p) => `<li>
        <span class="br-name" title="${esc(p.name)}">${esc(p.name)}</span>
        <span class="br-meta">${esc(timeAgo(p.at))}</span>
        ${p.ocr && c.deskQuickSave ? `<span class="br-ocr" title="Montant lu à l'écran">${fmt(p.ocr)}</span><button type="button" class="btn btn-sm btn-primary" data-br="ocr" data-id="${esc(p.id)}">Valider</button>`
          : '<button type="button" class="btn btn-sm" data-br="quick">Noter</button>'}
      </li>`).join('')}</ul>
      ${pending.length > 1 ? '<p class="br-empty"><button type="button" class="btn btn-sm btn-ghost" data-br="quick">Noter un run de toutes les missions</button></p>' : ''}`
      : '<p class="br-empty">Aucune mission en attente. Celles que tu termines en jeu s\'afficheront ici, prêtes à être notées.</p>'}
  </section>`;

  // ------- ton compte
  const mine = state.gains.filter((g) => g.player_id === meId);
  const sumOf = (list) => list.reduce((t, g) => t + Number(g.amount), 0);
  const weekStart = (() => { const d = new Date(); d.setDate(d.getDate() - 6); return c.localDate(d); })();
  const persoGoals = state.goals.filter((g) => g.personal && !g.completed && g.created_by === meId).length;
  const accountHtml = `<section class="br-panel br-side">
    <h2>Ton compte</h2>
    <p class="br-big">${fmt(me.balance || 0)}<small>aUEC</small></p>
    <dl class="br-kv">
      <dt>Gagné aujourd'hui</dt><dd>${fmt(sumOf(mine.filter((g) => g.earned_on === today)))}</dd>
      <dt>Ces 7 derniers jours</dt><dd>${fmt(sumOf(mine.filter((g) => g.earned_on >= weekStart)))}</dd>
      <dt>Objectifs perso en cours</dt><dd>${persoGoals}</dd>
    </dl>
  </section>`;

  // ------- prochaine session
  const now = Date.now();
  const ev = (state.events || []).filter((e) => !e.canceled && new Date(e.starts_at).getTime() + (e.duration_min || 120) * 60000 > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  let nextHtml;
  if (ev) {
    const d = new Date(ev.starts_at);
    const rs = (state.rsvps || []).filter((r) => r.event_id === ev.id);
    const mineR = rs.find((r) => r.player_id === meId)?.status || '';
    const yes = rs.filter((r) => r.status === 'yes').length;
    const when = d.getTime() <= now ? 'En cours' : d.toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
    nextHtml = `<section class="br-panel">
      <h2>Prochaine session <small>${yes} présent${yes > 1 ? 's' : ''}</small></h2>
      <p class="br-when">${esc(ev.title)}</p>
      <p class="br-where">${esc(when.charAt(0).toUpperCase() + when.slice(1))}${ev.location ? `, ${esc(ev.location)}` : ''}</p>
      <div class="br-rsvp">
        <button type="button" class="btn btn-sm" data-br="rsvp" data-st="yes" data-ev="${ev.id}" aria-pressed="${mineR === 'yes'}">Je viens</button>
        <button type="button" class="btn btn-sm" data-br="rsvp" data-st="maybe" data-ev="${ev.id}" aria-pressed="${mineR === 'maybe'}">Peut-être</button>
        <button type="button" class="btn btn-sm" data-br="rsvp" data-st="no" data-ev="${ev.id}" aria-pressed="${mineR === 'no'}">Pas dispo</button>
      </div></section>`;
  } else {
    nextHtml = `<section class="br-panel"><h2>Prochaine session</h2>
      <p class="br-empty">Aucune sortie prévue pour l'instant.</p>
      <p class="br-empty"><button type="button" class="btn btn-sm" data-br="tab" data-tab="sessions">Planifier une session</button></p></section>`;
  }

  // ------- l'orga en ce moment
  const crew = state.profiles.filter((p) => p.in_game_until && new Date(p.in_game_until) > new Date());
  const orgToday = state.gains.filter((g) => g.earned_on === today);
  const byPlayer = new Map();
  for (const g of orgToday) byPlayer.set(g.player_id, (byPlayer.get(g.player_id) || 0) + Number(g.amount));
  const top = [...byPlayer.entries()].sort((a, b) => b[1] - a[1])[0];
  const orgHtml = `<section class="br-panel">
    <h2>L'orga en ce moment <small>${crew.length} en jeu</small></h2>
    ${crew.length ? `<div class="br-crew">${crew.map((p) => `<span>${esc(p.pseudo)}</span>`).join('')}</div>` : '<p class="br-empty">Personne n\'est en jeu pour l\'instant.</p>'}
    <dl class="br-kv">
      <dt>Gagné par l'orga aujourd'hui</dt><dd>${fmt(sumOf(orgToday))}</dd>
      <dt>Meilleur du jour</dt><dd>${top ? `${esc(pseudo(top[0]))}, ${fmtShort(top[1])}` : 'personne'}</dd>
    </dl></section>`;

  // ------- objectif prioritaire
  const active = state.goals.filter((g) => !g.completed && !g.personal);
  const goal = active.find((g) => g.priority) || active[0];
  let goalHtml;
  if (goal) {
    const pr = c.goalProgress(goal);
    const count = goal.kind === 'missions';
    goalHtml = `<section class="br-panel"><h2>${goal.priority ? 'Objectif prioritaire' : 'Objectif du groupe'}</h2>
      <p class="br-goal-name">${esc(goal.title)}</p>
      <div class="br-gauge" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pr.pct)}"><span style="width:${Math.min(100, pr.pct)}%"></span></div>
      <div class="br-gauge-txt"><span>${count ? `${fmt(pr.collected)} / ${fmt(goal.target)} missions` : `${fmtShort(pr.collected)} / ${fmtShort(goal.target)}`}</span><span>${Math.round(pr.pct)} %</span></div>
      <p class="br-empty"><button type="button" class="btn btn-sm" data-br="tab" data-tab="goals">Voir les objectifs</button></p></section>`;
  } else {
    goalHtml = `<section class="br-panel"><h2>Objectif du groupe</h2>
      <p class="br-empty">Aucun objectif en cours. Crée-en un et marque-le d'une étoile pour le suivre ici.</p></section>`;
  }

  // ------- dernières sessions
  const sessions = (c.deskSessions?.() || []).slice(0, 10).reverse();
  const max = Math.max(1, ...sessions.map((s) => s.earned));
  const chartHtml = `<section class="br-panel br-full"><h2>Tes dernières sessions <small>argent noté par session</small></h2>
    ${sessions.length ? `<div class="br-chart">${sessions.map((s, i) => `<div class="br-bar ${i === sessions.length - 1 ? 'last' : ''}" tabindex="0" title="${esc(`${new Date(s.start).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} : ${dur(s.minutes)}, ${s.missions} mission${s.missions > 1 ? 's' : ''}, +${fmt(s.earned)} aUEC`)}">
        <i style="height:${Math.max(2, (s.earned / max) * 100)}%"><b>+${fmtShort(s.earned)}</b></i></div>`).join('')}</div>
      <div class="br-axis">${sessions.map((s) => `<span>${new Date(s.start).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}</span>`).join('')}</div>`
      : '<p class="br-empty">Tes sessions s\'afficheront ici dès ta première partie avec l\'appli ouverte : durée, missions et argent noté.</p>'}
  </section>`;

  box.innerHTML = `<div class="br-hello"><h1>${esc(hello)}</h1><p>${esc(dateTxt.charAt(0).toUpperCase() + dateTxt.slice(1))}</p></div>
    ${strip}
    <div class="br-grid">${pendingHtml}${accountHtml}${nextHtml}${orgHtml}${goalHtml}${chartHtml}</div>`;
}

async function onBridgeClick(e) {
  const b = e.target.closest('[data-br]');
  if (!b) return;
  const what = b.dataset.br;
  if (what === 'quick' || what === 'overlay' || what === 'launch') { await act(what); if (what === 'overlay') renderBridge(); return; }
  if (what === 'tab') { c.showTab(b.dataset.tab); return; }
  if (what === 'ocr' && c.deskQuickSave) {
    const p = (c.logsync?.getPending() || []).find((x) => x.id === b.dataset.id);
    if (!p?.ocr) return;
    b.disabled = true;
    const end = new Date(p.at);
    let target = 'personal';
    try { target = localStorage.getItem('gain-target') || 'personal'; } catch { /* indisponible */ }
    const r = await c.deskQuickSave({
      amount: p.ocr, task: p.name.slice(0, 80), activity: p.activity, target, missionIds: [p.id], missions: 1,
      earned_on: c.localDate(end), ended_at: end.toTimeString().slice(0, 5),
      started_at: p.started ? new Date(p.started).toTimeString().slice(0, 5) : null, note: 'Montant lu à l\'écran (synchro jeu)',
    });
    if (!r.ok) { b.disabled = false; c.toast(r.error || 'Erreur', true); }
    return;
  }
  if (what === 'rsvp') {
    const id = Number(b.dataset.ev);
    const st = b.dataset.st;
    const cur = (c.state.rsvps || []).find((r) => r.event_id === id && r.player_id === c.state.user.id);
    const { error } = cur?.status === st
      ? await c.sb.from('event_rsvps').delete().eq('event_id', id).eq('player_id', c.state.user.id)
      : await c.sb.from('event_rsvps').upsert({ event_id: id, player_id: c.state.user.id, status: st, updated_at: new Date().toISOString() });
    if (error) return c.toast(error.message, true);
    c.toast(cur?.status === st ? 'Réponse retirée' : st === 'yes' ? 'Tu es inscrit à la session' : st === 'maybe' ? 'Noté : peut-être' : 'Noté : pas dispo');
    c.loadAll().catch(() => {});
  }
  return undefined;
}
