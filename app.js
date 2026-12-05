import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, GROUP_NAME, LOGIN_DOMAIN } from './config.js?v=202612051711';
import { openMining } from './mining.js?v=202612051711';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const SC_API = 'https://api.star-citizen.wiki/api/vehicles';

// ---------------------------------------------------------------- état
const state = {
  user: null,
  profiles: [],
  goals: [],
  gains: [],
  period: 'today',
  goalKind: 'ship',
  pickedShip: null,
  channel: null,
};

// ---------------------------------------------------------------- utilitaires
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** N'accepte que les liens http(s) et neutralise les caractères dangereux dans un url('...') CSS */
function safeUrl(u) {
  try {
    const url = new URL(String(u || '').trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.href.replace(/['"()\\\s<>]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  } catch { return ''; }
}
const nf = new Intl.NumberFormat('fr-FR');
const fmt = (n) => nf.format(Math.round(n || 0));
const localDate = (d = new Date()) => d.toLocaleDateString('sv-SE'); // AAAA-MM-JJ, heure locale
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDate(d); };
const prettyDate = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });

/** "250k" -> 250000, "1,5M" -> 1500000, "34 398 000" -> 34398000 */
function parseAmount(str) {
  const s = String(str).toLowerCase().replace(/[\s  ]/g, '').replace(',', '.');
  const m = s.match(/^(\d+(?:\.\d+)?)(k|m|b)?$/);
  if (!m) return NaN;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

const pseudo = (id) => state.profiles.find((p) => p.id === id)?.pseudo ?? '???';
const goalById = (id) => state.goals.find((g) => g.id === id);

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3000);
}

// ---------------------------------------------------------------- authentification
function showLogin() {
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
}

async function enter(user) {
  state.user = user;
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#gain-date').value = localDate();
  try {
    await loadAll();
  } catch (e) {
    console.error(e);
    toast('Erreur de chargement : ' + e.message, true);
  }
  subscribe();
}

function leave() {
  state.user = null;
  if (state.channel) { sb.removeChannel(state.channel); state.channel = null; }
  showLogin();
}

/** "Nova" -> "nova@sark.local" ; un email complet est gardé tel quel */
function toEmail(id) {
  const v = id.trim().toLowerCase();
  return v.includes('@') ? v : `${v}@${LOGIN_DOMAIN || 'sark.local'}`;
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#login-btn');
  const err = $('#login-error');
  btn.disabled = true;
  err.hidden = true;
  const { error } = await sb.auth.signInWithPassword({
    email: toEmail($('#login-email').value),
    password: $('#login-password').value,
  });
  btn.disabled = false;
  if (error) {
    err.textContent = error.message.includes('Invalid login') ? 'Pseudo ou mot de passe incorrect.' : error.message;
    err.hidden = false;
  }
});

$('#logout-btn').addEventListener('click', () => sb.auth.signOut());

$('#me-btn').addEventListener('click', async () => {
  const current = pseudo(state.user.id);
  const name = prompt('Ton pseudo :', current)?.trim();
  if (!name || name === current) return;
  const { error } = await sb.from('profiles').update({ pseudo: name.slice(0, 32) }).eq('id', state.user.id);
  if (error) return toast(error.message, true);
  await loadAll();
  toast('Pseudo mis à jour');
});

// ---------------------------------------------------------------- données
async function fetchAll(table, orderCol) {
  const size = 1000;
  let from = 0;
  let rows = [];
  for (;;) {
    const { data, error } = await sb.from(table).select('*').order(orderCol, { ascending: false }).range(from, from + size - 1);
    if (error) throw error;
    rows = rows.concat(data);
    if (data.length < size) break;
    from += size;
  }
  return rows;
}

async function loadAll() {
  const [profiles, goals, gains] = await Promise.all([
    fetchAll('profiles', 'pseudo'),
    fetchAll('goals', 'created_at'),
    fetchAll('gains', 'earned_on'),
  ]);
  state.profiles = profiles.sort((a, b) => a.pseudo.localeCompare(b.pseudo, 'fr'));
  state.goals = goals;
  state.gains = gains.sort((a, b) => (b.earned_on + b.created_at).localeCompare(a.earned_on + a.created_at));
  renderAll();
  fixMissingImages();
}

let reloadTimer;
function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => loadAll().catch(console.error), 300);
}

function subscribe() {
  if (state.channel) return;
  state.channel = sb
    .channel('tracker')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'gains' }, scheduleReload)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'goals' }, scheduleReload)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, scheduleReload)
    .subscribe();
}

// ---------------------------------------------------------------- calculs
function totalsByPlayer(gains) {
  const map = new Map();
  for (const g of gains) map.set(g.player_id, (map.get(g.player_id) || 0) + Number(g.amount));
  return [...map.entries()].map(([id, total]) => ({ id, total })).sort((a, b) => b.total - a.total);
}

function gainsForPeriod(period) {
  const today = localDate();
  const start = {
    today,
    week: daysAgo(6),
    month: today.slice(0, 8) + '01',
    all: '0000-00-00',
  }[period];
  return state.gains.filter((g) => g.earned_on >= start && g.earned_on <= today);
}

const sum = (arr) => arr.reduce((s, g) => s + Number(g.amount), 0);

function goalProgress(goal) {
  const gains = state.gains.filter((g) => g.goal_id === goal.id);
  const collected = sum(gains);
  return { collected, pct: Math.min(100, (collected / goal.target) * 100), contributors: totalsByPlayer(gains) };
}

// ---------------------------------------------------------------- rendu
function renderAll() {
  $('#me-btn').textContent = pseudo(state.user.id);
  renderSelects();
  renderStats();
  renderLeaderboard();
  renderGoals();
  renderHistory();
}

function renderSelects() {
  // joueurs
  const playerSel = $('#gain-player');
  const prevPlayer = playerSel.value || state.user.id;
  playerSel.innerHTML = state.profiles.map((p) => `<option value="${p.id}">${esc(p.pseudo)}</option>`).join('');
  playerSel.value = state.profiles.some((p) => p.id === prevPlayer) ? prevPlayer : state.user.id;

  // objectifs actifs
  const goalSel = $('#gain-goal');
  const prevGoal = goalSel.value;
  const active = state.goals.filter((g) => !g.completed);
  goalSel.innerHTML = `<option value="">— Cagnotte générale (aucun objectif) —</option>` +
    active.map((g) => `<option value="${g.id}">${esc(g.title)}</option>`).join('');
  if (active.some((g) => String(g.id) === prevGoal)) goalSel.value = prevGoal;

  // filtre historique
  const histSel = $('#history-player');
  const prevHist = histSel.value || 'all';
  histSel.innerHTML = `<option value="all">Tous les joueurs</option>` +
    state.profiles.map((p) => `<option value="${p.id}">${esc(p.pseudo)}</option>`).join('');
  histSel.value = prevHist;
}

function renderStats() {
  const today = gainsForPeriod('today');
  const ranking = totalsByPlayer(today);
  $('#stat-today').textContent = fmt(sum(today));
  $('#stat-count').textContent = today.length;
  $('#stat-all').textContent = fmt(sum(state.gains));
  if (ranking.length) {
    $('#stat-top').textContent = '🏆 ' + pseudo(ranking[0].id);
    $('#stat-top-amount').textContent = fmt(ranking[0].total) + ' aUEC';
  } else {
    $('#stat-top').textContent = '—';
    $('#stat-top-amount').textContent = '';
  }
}

function renderLeaderboard() {
  const gains = gainsForPeriod(state.period);
  const ranking = totalsByPlayer(gains);
  const total = sum(gains);
  const max = ranking[0]?.total || 1;
  const el = $('#leaderboard');
  if (!ranking.length) {
    el.innerHTML = `<li class="empty">Personne n'a encore rien rapporté sur cette période.</li>`;
    return;
  }
  el.innerHTML = ranking.map((r, i) => `
    <li class="lb-item">
      <span class="lb-rank">${i + 1}</span>
      <div>
        <div class="lb-name"><span>${esc(pseudo(r.id))}</span><span class="lb-share">${Math.round((r.total / total) * 100)} %</span></div>
        <div class="lb-bar"><span style="width:${(r.total / max) * 100}%"></span></div>
      </div>
      <span class="lb-amount">${fmt(r.total)}</span>
    </li>`).join('');
}

function goalCard(goal, { compact = false } = {}) {
  const { collected, pct, contributors } = goalProgress(goal);
  const reached = collected >= goal.target;
  const remaining = Math.max(0, goal.target - collected);
  const imgUrl = safeUrl(goal.image_url);
  const img = imgUrl
    ? `<div class="goal-img" style="background-image:url('${esc(imgUrl)}')"><span class="goal-badge">${goal.kind === 'ship' ? 'Vaisseau' : 'Objectif'}</span></div>`
    : `<div class="goal-img money"><span class="sym">${goal.kind === 'ship' ? '🚀' : '¤'}</span><span class="goal-badge">${goal.kind === 'ship' ? 'Vaisseau' : 'Objectif'}</span></div>`;
  const chips = contributors.slice(0, compact ? 3 : 6)
    .map((c) => `<span class="chip">${esc(pseudo(c.id))} · ${fmt(c.total)}</span>`).join('');
  const actions = compact ? '' : `
    <div class="goal-actions">
      <button class="btn btn-sm" data-act="toggle" data-id="${goal.id}">${goal.completed ? 'Réactiver' : '✓ Acheté / terminé'}</button>
      <button class="btn btn-sm btn-ghost" data-act="del-goal" data-id="${goal.id}">Supprimer</button>
    </div>`;
  return `
    <article class="goal ${goal.completed ? 'complete' : ''} ${reached ? 'reached' : ''}">
      ${img}
      <div class="goal-body">
        <div class="goal-title">${esc(goal.title)}</div>
        <div class="goal-progress"><span style="width:${pct}%"></span></div>
        <div class="goal-nums"><span><strong>${fmt(collected)}</strong> / ${fmt(goal.target)} aUEC</span><span class="goal-pct">${Math.floor(pct)} %</span></div>
        <div class="goal-remaining">${reached ? '🎉 Objectif atteint !' : `Reste ${fmt(remaining)} aUEC`}</div>
        ${chips ? `<div class="goal-contrib">${chips}</div>` : ''}
        ${actions}
      </div>
    </article>`;
}

function renderGoals() {
  const active = state.goals.filter((g) => !g.completed);
  const done = state.goals.filter((g) => g.completed);
  const emptyActive = `<p class="empty">Aucun objectif en cours. Crée-en un dans l'onglet Objectifs.</p>`;
  $('#goals-mini').innerHTML = active.length ? active.map((g) => goalCard(g, { compact: true })).join('') : emptyActive;
  $('#goals-active').innerHTML = active.length ? active.map((g) => goalCard(g)).join('') : `<p class="empty">Aucun objectif en cours.</p>`;
  $('#goals-done').innerHTML = done.length ? done.map((g) => goalCard(g)).join('') : `<p class="empty">Rien pour l'instant.</p>`;
}

const HISTORY_LIMIT = 300;
function renderHistory() {
  const filter = $('#history-player').value;
  const rows = state.gains.filter((g) => filter === 'all' || g.player_id === filter);
  const shown = rows.slice(0, HISTORY_LIMIT);
  $('#history-body').innerHTML = shown.length ? shown.map((g) => `
    <tr>
      <td>${prettyDate(g.earned_on)}</td>
      <td>${esc(pseudo(g.player_id))}</td>
      <td class="num">${fmt(g.amount)}</td>
      <td>${esc(g.activity || '')}</td>
      <td>${esc(goalById(g.goal_id)?.title || '—')}</td>
      <td class="note">${esc(g.note || '')}</td>
      <td><button class="icon-btn" title="Supprimer" data-act="del-gain" data-id="${g.id}">✕</button></td>
    </tr>`).join('') : `<tr><td colspan="7" class="empty">Aucun gain enregistré.</td></tr>`;
  const more = $('#history-more');
  more.hidden = rows.length <= HISTORY_LIMIT;
  more.textContent = `${HISTORY_LIMIT} derniers gains affichés sur ${rows.length}.`;
}

// ---------------------------------------------------------------- navigation
$$('.tab').forEach((t) => t.addEventListener('click', () => {
  $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
  $$('.panel').forEach((p) => (p.hidden = p.id !== 'tab-' + t.dataset.tab));
  if (t.dataset.tab === 'mining') openMining();
}));

$$('#period-seg button').forEach((b) => b.addEventListener('click', () => {
  state.period = b.dataset.period;
  $$('#period-seg button').forEach((x) => x.classList.toggle('active', x === b));
  renderLeaderboard();
}));

$('#history-player').addEventListener('change', renderHistory);

// ---------------------------------------------------------------- ajout d'un gain
$('#gain-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const amount = parseAmount($('#gain-amount').value);
  if (!amount || amount <= 0) return toast('Montant invalide (ex : 250000, 250k, 1.5M)', true);
  const btn = e.submitter;
  btn.disabled = true;
  const goalVal = $('#gain-goal').value;
  const { error } = await sb.from('gains').insert({
    player_id: $('#gain-player').value,
    amount,
    activity: $('#gain-activity').value,
    goal_id: goalVal ? Number(goalVal) : null,
    earned_on: $('#gain-date').value || localDate(),
    note: $('#gain-note').value.trim() || null,
  });
  btn.disabled = false;
  if (error) return toast(error.message, true);
  $('#gain-amount').value = '';
  $('#gain-note').value = '';
  toast(`+${fmt(amount)} aUEC pour ${pseudo($('#gain-player').value)} 💰`);
  await loadAll();
});

// ---------------------------------------------------------------- actions (délégation)
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const act = btn.dataset.act;

  if (act === 'del-gain') {
    const g = state.gains.find((x) => x.id === id);
    if (!confirm(`Supprimer le gain de ${fmt(g?.amount)} aUEC (${pseudo(g?.player_id)}) ?`)) return;
    const { error } = await sb.from('gains').delete().eq('id', id);
    if (error) return toast(error.message, true);
    toast('Gain supprimé');
  }

  if (act === 'del-goal') {
    const g = goalById(id);
    if (!confirm(`Supprimer l'objectif « ${g?.title} » ?\nLes gains liés resteront, mais iront dans la cagnotte générale.`)) return;
    const { error } = await sb.from('goals').delete().eq('id', id);
    if (error) return toast(error.message, true);
    toast('Objectif supprimé');
  }

  if (act === 'toggle') {
    const g = goalById(id);
    const { error } = await sb.from('goals').update({ completed: !g.completed }).eq('id', id);
    if (error) return toast(error.message, true);
    toast(g.completed ? 'Objectif réactivé' : 'Bravo, objectif terminé ! 🚀');
  }

  await loadAll();
});

// ---------------------------------------------------------------- création d'objectif
function setGoalKind(kind) {
  state.goalKind = kind;
  $$('#goal-kind-seg button').forEach((b) => b.classList.toggle('active', b.dataset.kind === kind));
  $('#ship-search-wrap').hidden = kind !== 'ship';
  $('#goal-title').placeholder = kind === 'ship' ? 'ex : Anvil Carrack' : 'ex : Fonds pour le prochain vaisseau';
  if (kind === 'money') clearPickedShip();
}
$$('#goal-kind-seg button').forEach((b) => b.addEventListener('click', () => setGoalKind(b.dataset.kind)));

function clearPickedShip() {
  state.pickedShip = null;
  setPreview('');
}

function setPreview(url) {
  $('#goal-image').value = url || '';
  $('#goal-preview').hidden = !url;
  if (url) $('#goal-preview img').src = url;
}

$('#goal-image').addEventListener('input', () => {
  const url = $('#goal-image').value.trim();
  $('#goal-preview').hidden = !url;
  if (url) $('#goal-preview img').src = url;
});
$('#goal-preview img').addEventListener('error', () => { $('#goal-preview').hidden = true; });

/** Cherche un vaisseau par nom dans l'API et renvoie le meilleur résultat (ou null) */
async function lookupShip(name) {
  try {
    const res = await fetch(`${SC_API}?${new URLSearchParams({ 'filter[name]': name })}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const ships = ((await res.json()).data || []).map(shipFromApi);
    const n = name.toLowerCase();
    return ships.find((s) => s.name.toLowerCase() === n)
      || ships.find((s) => n.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(n))
      || ships[0] || null;
  } catch { return null; }
}

/** Objectifs vaisseau sans image : on tente de la retrouver automatiquement (une fois par session) */
const triedImages = new Set();
async function fixMissingImages() {
  const missing = state.goals.filter((g) => g.kind === 'ship' && !g.image_url && !triedImages.has(g.id));
  let changed = false;
  for (const g of missing) {
    triedImages.add(g.id);
    const ship = await lookupShip(g.title);
    if (ship?.image) {
      const { error } = await sb.from('goals').update({ image_url: ship.image, ship_slug: ship.slug }).eq('id', g.id);
      if (!error) { g.image_url = ship.image; changed = true; }
    }
  }
  if (changed) renderGoals();
}

let searchTimer;
let searchCtrl;
$('#ship-search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = $('#ship-search').value.trim();
  if (q.length < 2) { $('#ship-results').hidden = true; return; }
  searchTimer = setTimeout(() => searchShips(q), 400);
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#ship-search-wrap')) $('#ship-results').hidden = true;
});

function shipFromApi(v) {
  const prices = (v.uex_prices?.purchase || []).map((p) => Number(p.price_buy)).filter((n) => n > 0);
  return {
    slug: v.slug,
    name: v.name,
    manufacturer: v.manufacturer?.name || '',
    image: v.images?.[0]?.thumbnail_url || v.images?.[0]?.original_url || '',
    price: prices.length ? Math.min(...prices) : null,
  };
}

async function searchShips(q) {
  const box = $('#ship-results');
  searchCtrl?.abort();
  searchCtrl = new AbortController();
  box.hidden = false;
  box.innerHTML = `<div class="msg">Recherche…</div>`;
  try {
    const url = `${SC_API}?${new URLSearchParams({ 'filter[name]': q })}`;
    const res = await fetch(url, { signal: searchCtrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    const ships = (json.data || []).map(shipFromApi).slice(0, 10);
    if (!ships.length) {
      box.innerHTML = `<div class="msg">Aucun vaisseau trouvé. Tu peux remplir le titre et le prix à la main.</div>`;
      return;
    }
    state.searchResults = ships;
    box.innerHTML = ships.map((s, i) => `
      <div class="ship-result" data-idx="${i}">
        ${safeUrl(s.image) ? `<img src="${esc(safeUrl(s.image))}" alt="" loading="lazy">` : `<div class="noimg"></div>`}
        <div class="meta"><strong>${esc(s.name)}</strong><small>${esc(s.manufacturer)}</small></div>
        <span class="price">${s.price ? fmt(s.price) + ' aUEC' : 'Pas en vente en jeu'}</span>
      </div>`).join('');
  } catch (err) {
    if (err.name === 'AbortError') return;
    console.error(err);
    box.innerHTML = `<div class="msg">API Star Citizen indisponible. Remplis le titre et le prix à la main.</div>`;
  }
}

$('#ship-results').addEventListener('click', (e) => {
  const item = e.target.closest('.ship-result');
  if (!item) return;
  const ship = state.searchResults[Number(item.dataset.idx)];
  state.pickedShip = ship;
  $('#goal-title').value = ship.name;
  if (ship.price) $('#goal-target').value = fmt(ship.price);
  else { $('#goal-target').value = ''; toast('Prix en jeu inconnu : entre le montant à la main', true); }
  setPreview(ship.image);
  $('#ship-results').hidden = true;
  $('#ship-search').value = '';
});

$('#goal-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const target = parseAmount($('#goal-target').value);
  if (!target || target <= 0) return toast('Montant invalide (ex : 34M, 2500000)', true);
  const title = $('#goal-title').value.trim();
  let ship = state.goalKind === 'ship' ? state.pickedShip : null;
  const typed = $('#goal-image').value.trim();
  let image = safeUrl(typed);
  if (typed && !image) return toast('Lien d\'image invalide (il doit commencer par https://)', true);
  // Vaisseau tapé à la main sans image : on la cherche automatiquement
  if (state.goalKind === 'ship' && !image) {
    ship = ship || await lookupShip(title);
    image = safeUrl(ship?.image);
  }
  const { error } = await sb.from('goals').insert({
    kind: state.goalKind,
    title,
    ship_slug: ship?.slug || null,
    image_url: image || null,
    target,
  });
  if (error) return toast(error.message, true);
  $('#goal-form').reset();
  clearPickedShip();
  toast('Objectif créé 🎯');
  await loadAll();
});

// ---------------------------------------------------------------- démarrage
document.title = `${GROUP_NAME} — Tracker`;
$$('.group-name').forEach((el) => (el.textContent = GROUP_NAME));

const configured = !SUPABASE_URL.includes('VOTRE-PROJET') && !SUPABASE_ANON_KEY.includes('VOTRE_CLE');
if (!configured) {
  showLogin();
  $('#login-error').textContent = 'Site pas encore configuré : renseigne SUPABASE_URL et SUPABASE_ANON_KEY dans config.js.';
  $('#login-error').hidden = false;
  $('#login-btn').disabled = true;
}

if (configured) sb.auth.onAuthStateChange((_event, session) => {
  // setTimeout : évite d'appeler Supabase à l'intérieur du callback d'auth
  setTimeout(() => {
    if (session?.user) {
      if (state.user?.id !== session.user.id) enter(session.user);
    } else {
      leave();
    }
  }, 0);
});
