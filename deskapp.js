// =====================================================================
//  Appli Windows : le lien entre le site et les fonctions de l'appli
//   - session de jeu (détection de Star Citizen) : synchro auto, statut
//     « en jeu », résumé de fin de session
//   - saisie rapide (raccourci global) et overlay : données + enregistrement
//   - boutons des notifications Windows (location, fiche de paie, vote…)
//   - menu de l'icône (solde, prochaine session), rappels de sessions
//   - gains notés hors ligne : envoyés au retour du réseau
//  Ne fait rien dans un navigateur.
// =====================================================================
let c;
const desk = typeof window !== 'undefined' && window.sarkDesktop?.features ? window.sarkDesktop : null;
let prefs = {};
let game = { running: false, since: null };
let offlineCount = 0;
let flushing = false;
let lastCtx = '';
let lastTray = '';
let lastOverlay = '';
let renderTimer = null;
let started = false;
let ticks = 0;
let focused = true; // la fenêtre de l'appli est-elle devant le joueur ?

const uid = () => c.state.user?.id;
const store = (k) => `sark-desk-${uid() || 'anon'}-${k}`;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(store(k))) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(store(k), JSON.stringify(v)); } catch { /* plein */ } };
const isNetErr = (e) => !navigator.onLine || /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_network|timed? ?out/i.test(String(e?.message || e || ''));
const dur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };

export function init(ctx) {
  c = ctx;
  if (!desk) return;
  c.deskQuickSave = saveQuick;
  c.deskRefresh = () => { render(true); c.appRender?.(); };
  // chiffres de la session en direct (le Pont de l'appli)
  c.deskLive = () => {
    const since = sessionStart();
    const sync = c.logsync?.syncStatus() || {};
    const st = since ? c.logsync?.sessionStats(since) || {} : {};
    const earned = since ? (c.state.gains || []).filter((g) => g.player_id === uid() && new Date(g.created_at).getTime() >= since).reduce((t, g) => t + Number(g.amount), 0) : 0;
    return {
      running: game.running, since, earned, buys: st.buys || 0, sells: st.sells || 0, missionsDone: st.missionsDone || 0,
      sync: sync.running ? (sync.waiting ? 'waiting' : 'active') : null,
    };
  };
  c.deskSessions = () => load('sessions', []);
  c.deskActive = () => focused;
  c.deskGame = () => game.running;
  desk.onFocus?.((v) => { focused = !!v; });
  desk.onState((p) => { prefs = p || prefs; });
  desk.onGame((g) => { onGame(g); c.appRender?.(); });
  desk.onQuickSubmit(async ({ id, payload }) => desk.quickResult(id, await saveQuick(payload)));
  desk.onNotifAction((a) => onAction(a));
  desk.onOffline((n) => { offlineCount = n; renderOffline(); if (n) flush(); });
  window.addEventListener('online', () => { renderOffline(); flush(); });
  window.addEventListener('offline', renderOffline);
  setInterval(tick, 5000);
}

/** au premier rendu après la connexion */
async function boot() {
  started = true;
  try { prefs = await desk.info(); } catch { prefs = {}; }
  try { game = await desk.game(); } catch { /* ancien pont */ }
  offlineCount = prefs.offline || 0;
  if (typeof prefs.focused === 'boolean') focused = prefs.focused;
  // les propositions de la cagnotte déjà là ne déclenchent pas de notification
  const known = new Set(load('allocSeen', []));
  for (const a of c.state.allocations || []) known.add(a.id);
  save('allocSeen', [...known].slice(-300));
  if (game.running) onGame(game, true);
  renderOffline();
  flush();
}

/** appelé à chaque rendu du site (limité à 1 fois par seconde) */
export function render(now = false) {
  if (!desk || !c?.state.user) return;
  if (!started) { boot(); }
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { pushContext(); pushTray(); pushOverlay(); }, now ? 0 : 800);
}

function tick() {
  if (!desk || !c?.state.user || !started) return;
  ticks += 1;
  pushOverlay();
  if (ticks % 6 === 0) { reminders(); allocationVotes(); } // toutes les 30 s
  if (offlineCount && ticks % 12 === 0) flush(); // toutes les minutes
  if (game.running && ticks % 120 === 0) c.keepInGame?.(); // toutes les 10 min
}

// ---------------------------------------------------------------- session de jeu
function onGame(g, atBoot = false) {
  game = { running: !!g?.running, since: g?.since || null };
  if (game.running) {
    const cur = load('session', null);
    // page rechargée ou appli relancée pendant le jeu : on garde la session en cours (si elle a moins de 12 h)
    const keep = atBoot && cur && Math.abs((game.since || Date.now()) - cur.start) < 12 * 3600000;
    if (!keep) save('session', { start: game.since || Date.now() });
    c.keepInGame?.();
    if (prefs.autoSync !== false) c.logsync?.autoStartForGame(game.since || Date.now());
  } else {
    endSession();
  }
  render(true);
}

async function endSession() {
  const cur = load('session', null);
  if (!cur) return;
  save('session', null);
  const end = Date.now();
  const minutes = Math.round((end - cur.start) / 60000);
  const st = c.logsync?.sessionStats(cur.start) || {};
  const earned = (c.state.gains || []).filter((g) => g.player_id === uid() && new Date(g.created_at).getTime() >= cur.start).reduce((t, g) => t + Number(g.amount), 0);
  const entry = { start: cur.start, end, minutes, missions: st.missionsDone || 0, pending: st.pendingSession || 0, earned, buys: st.buys || 0, sells: st.sells || 0 };
  if (minutes >= 1) save('sessions', [entry, ...load('sessions', [])].slice(0, 30));
  // statut « en jeu » retiré (le jeu est fermé)
  const me = c.me?.();
  if (me?.in_game_until) {
    const { error } = await c.sb.from('profiles').update({ in_game_until: null }).eq('id', uid());
    if (!error) { me.in_game_until = null; c.renderAll(); }
  }
  if (minutes < 1) return;
  const { fmt } = c;
  const parts = [
    `${entry.missions} mission${entry.missions > 1 ? 's' : ''}${entry.pending ? ` (${entry.pending} à noter)` : ''}`,
    `+${fmt(earned)} aUEC notés`,
  ];
  if (st.buysCount) parts.push(`${st.buysCount} achat${st.buysCount > 1 ? 's' : ''} (−${fmt(st.buys)})`);
  if (st.sellsCount) parts.push(`${st.sellsCount} vente${st.sellsCount > 1 ? 's' : ''} (+${fmt(st.sells)})`);
  desk.notify(`🎮 Session terminée · ${dur(end - cur.start)}`, parts.join(' · '), 'calendar');
}

function sessionStart() {
  const cur = load('session', null);
  return cur?.start || (game.running ? game.since : null);
}

// ---------------------------------------------------------------- données envoyées à l'appli
function targets() {
  const goals = c.state.goals || [];
  const me = uid();
  const mine = goals.filter((g) => !g.completed && g.personal && g.created_by === me && g.kind !== 'salvage');
  const group = goals.filter((g) => !g.completed && !g.personal && g.kind !== 'salvage');
  return [
    { value: 'personal', label: '👤 Gain perso' },
    { value: 'pot', label: '🏦 Cagnotte du groupe' },
    ...mine.map((g) => ({ value: String(g.id), label: `${g.kind === 'missions' ? '📜' : '👤'} ${g.title}`.slice(0, 100) })),
    ...group.map((g) => ({ value: String(g.id), label: `${g.kind === 'missions' ? '📜' : '🎯'} ${g.title}`.slice(0, 100) })),
  ];
}
function pushContext() {
  let lastTarget = 'personal';
  try { lastTarget = localStorage.getItem('gain-target') || 'personal'; } catch { /* indisponible */ }
  const ctx = {
    ready: true,
    pseudo: c.pseudo(uid()),
    lastTarget,
    pending: (c.logsync?.getPending() || []).map((p) => ({ id: p.id, name: p.name, at: p.at, started: p.started, activity: p.activity, ocr: p.ocr || null })),
    activities: c.SPECIALTIES.map((x) => ({ id: x.id, label: x.label, icon: x.icon })),
    targets: targets(),
  };
  const json = JSON.stringify(ctx);
  if (json === lastCtx) return;
  lastCtx = json;
  desk.setQuickContext(ctx).catch(() => {});
}
function nextSession() {
  const now = Date.now();
  const ev = (c.state.events || []).filter((e) => !e.canceled && new Date(e.starts_at).getTime() + (e.duration_min || 120) * 60000 > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  if (!ev) return '';
  const d = new Date(ev.starts_at);
  const when = d.getTime() <= now ? 'en cours' : d.toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `Prochaine session : ${ev.title} — ${when}`;
}
function pushTray() {
  const sync = c.logsync?.syncStatus() || {};
  const info = { pseudo: c.pseudo(uid()), balance: Number(c.me?.()?.balance ?? NaN), next: nextSession(), sync: sync.running ? (sync.waiting ? 'waiting' : 'active') : null };
  const json = JSON.stringify(info);
  if (json === lastTray) return;
  lastTray = json;
  desk.setTrayInfo(info).catch(() => {});
}
function pushOverlay() {
  const since = sessionStart();
  const sync = c.logsync?.syncStatus() || {};
  const st = since ? c.logsync?.sessionStats(since) || {} : {};
  const earned = since ? (c.state.gains || []).filter((g) => g.player_id === uid() && new Date(g.created_at).getTime() >= since).reduce((t, g) => t + Number(g.amount), 0) : 0;
  const data = {
    since, earned, buys: st.buys || 0, sells: st.sells || 0, missionsDone: st.missionsDone || 0,
    pending: (c.logsync?.getPending() || []).length, sync: sync.running ? (sync.waiting ? 'waiting' : 'active') : null,
  };
  const json = JSON.stringify(data);
  if (json === lastOverlay) return;
  lastOverlay = json;
  desk.setOverlay(data).catch(() => {});
}

// ---------------------------------------------------------------- enregistrer un gain (saisie rapide, OCR, file hors ligne)
function buildRow(p) {
  const goal = /^\d+$/.test(String(p.target || '')) ? (c.state.goals || []).find((g) => g.id === Number(p.target)) : null;
  const usable = goal && !goal.completed && (!goal.personal || goal.created_by === uid());
  const row = {
    player_id: uid(),
    amount: Math.round(Number(p.amount)),
    task: String(p.task || 'Gain').slice(0, 80),
    activity: p.activity || 'Missions',
    goal_id: usable ? goal.id : null,
    earned_on: p.earned_on || c.localDate(),
    started_at: p.started_at && p.ended_at ? p.started_at : null,
    ended_at: p.started_at && p.ended_at ? p.ended_at : null,
    note: p.note || null,
  };
  if (p.target === 'personal' || (usable && goal.personal) || (!usable && p.target !== 'pot')) row.personal = true;
  if (usable && goal.kind === 'missions') row.missions = Math.max(1, Math.min(999, Number(p.missions) || 1));
  return row;
}

export async function saveQuick(payload) {
  if (!c?.state.user) return { ok: false, error: 'Connecte-toi d\'abord dans l\'appli' };
  const row = buildRow(payload);
  if (!(row.amount > 0)) return { ok: false, error: 'Montant invalide' };
  try { localStorage.setItem('gain-target', ['personal', 'pot'].includes(payload.target) ? payload.target : 'pot'); } catch { /* indisponible */ }
  let error = null;
  try { ({ error } = await c.sb.from('gains').insert(row)); } catch (e) { error = e; }
  if (error && isNetErr(error)) {
    await desk.offline.add({ kind: 'row', row });
    if (payload.missionIds?.length) c.logsync?.removePending(payload.missionIds);
    return { ok: true, offline: true };
  }
  if (error) return { ok: false, error: error.message || String(error) };
  if (payload.missionIds?.length) c.logsync?.removePending(payload.missionIds);
  c.toast(`+${c.fmt(row.amount)} aUEC ${row.personal ? 'perso ' : ''}notés (saisie rapide) 💰`);
  c.loadAll().catch(() => {});
  return { ok: true };
}

/** envoie les gains notés hors ligne dès que le réseau est revenu */
async function flush() {
  if (flushing || !desk || !c?.state.user || !navigator.onLine) return;
  flushing = true;
  try {
    const items = await desk.offline.list();
    if (!items.length) return;
    const done = [];
    let sent = 0;
    for (const it of items) {
      const row = it.kind === 'row' ? { ...it.row, player_id: uid() } : buildRow(it.payload);
      let { error } = await c.sb.from('gains').insert(row); // eslint-disable-line no-await-in-loop
      if (error && isNetErr(error)) break; // toujours pas de réseau : on réessaiera
      if (error && row.goal_id) {
        // objectif supprimé ou terminé entre-temps : gardé comme gain perso
        const { goal_id: _g, missions: _m, ...plain } = row;
        ({ error } = await c.sb.from('gains').insert({ ...plain, personal: true })); // eslint-disable-line no-await-in-loop
      }
      if (error) c.toast(`Gain hors ligne refusé (${row.task}) : ${error.message}`, true);
      else sent += 1;
      done.push(it.qid);
    }
    if (done.length) offlineCount = await desk.offline.done(done);
    if (sent) {
      c.toast(`📶 Connexion revenue : ${sent} gain${sent > 1 ? 's' : ''} noté${sent > 1 ? 's' : ''} hors ligne envoyé${sent > 1 ? 's' : ''}`);
      c.loadAll().catch(() => {});
    }
  } catch (e) {
    console.warn('envoi hors ligne', e);
  } finally {
    flushing = false;
    renderOffline();
  }
}

function renderOffline() {
  if (!desk) return;
  let b = document.getElementById('offline-banner');
  const off = !navigator.onLine;
  if (!off && !offlineCount) { b?.remove(); return; }
  if (!b) {
    b = document.createElement('div');
    b.id = 'offline-banner';
    b.className = 'offline-banner';
    document.body.appendChild(b);
  }
  b.textContent = off
    ? `📴 Pas de connexion : tes gains sont gardés et seront envoyés au retour du réseau${offlineCount ? ` (${offlineCount} en attente)` : ''}`
    : `📤 Envoi de ${offlineCount} gain${offlineCount > 1 ? 's' : ''} noté${offlineCount > 1 ? 's' : ''} hors ligne…`;
}

// ---------------------------------------------------------------- boutons des notifications Windows
async function onAction({ ref, index }) {
  const [kind, raw] = String(ref || '').split(':');
  const id = Number(raw);
  const { sb, toast } = c;
  const report = (ok, msg) => { desk.notify(ok ? '✓ C\'est fait' : '⚠ Action impossible', msg, 'notifications'); toast(msg, !ok); };
  if (kind === 'rental' && id) {
    const accept = index === 0;
    const { error } = await sb.rpc('respond_ship_rental', { p_id: id, p_accept: accept });
    report(!error, error ? error.message : accept ? 'Location acceptée 🔑' : 'Location refusée');
  } else if (kind === 'payroll' && id) {
    if (index === 0) {
      const { error } = await sb.rpc('review_payroll', { p_id: id, p_approve: true, p_data: null, p_note: null });
      report(!error, error ? error.message : 'Fiche de paie validée ✓');
    } else desk.show?.('admin');
  } else if (kind === 'alloc' && id) {
    const yes = index === 0;
    const { error } = await sb.rpc('vote_allocation', { p_id: id, p_vote: yes });
    report(!error, error ? error.message : yes ? 'Vote « oui » enregistré pour la cagnotte' : 'Vote « non » enregistré');
  } else if (kind === 'session' && id) {
    if (index === 0 && !game.running) desk.launchGame();
    else desk.show?.('sessions');
  }
  c.loadAll().catch(() => {});
}

/** propositions de dépense de la cagnotte : notification avec Oui / Non */
function allocationVotes() {
  if (focused) return;
  const seen = new Set(load('allocSeen', []));
  const me = uid();
  for (const a of c.state.allocations || []) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    if (a.status !== 'pending' || a.proposed_by === me) continue;
    if ((c.state.allocVotes || []).some((v) => v.allocation_id === a.id && v.player_id === me)) continue;
    const goal = (c.state.goals || []).find((g) => g.id === a.goal_id);
    desk.notify('🏦 Vote de la cagnotte', `${c.pseudo(a.proposed_by)} propose d'utiliser ${c.fmt(a.amount)} aUEC pour « ${goal?.title || 'un projet'} »`, 'today', { actions: ['✓ Oui', '✕ Non'], ref: `alloc:${a.id}` });
  }
  save('allocSeen', [...seen].slice(-300));
}

/** rappel 15 min avant une session où je suis inscrit (oui / peut-être) */
function reminders() {
  if (prefs.reminders === false) return;
  const now = Date.now();
  const done = new Set(load('reminded', []));
  const me = uid();
  for (const ev of c.state.events || []) {
    const t = new Date(ev.starts_at).getTime();
    if (ev.canceled || done.has(ev.id) || t - now > 15 * 60000 || t - now < -60000) continue;
    const rsvp = (c.state.rsvps || []).find((r) => r.event_id === ev.id && r.player_id === me);
    if (!rsvp || !['yes', 'maybe'].includes(rsvp.status)) continue;
    done.add(ev.id);
    const m = Math.max(0, Math.round((t - now) / 60000));
    const yes = (c.state.rsvps || []).filter((r) => r.event_id === ev.id && r.status === 'yes').length;
    desk.notify(`📅 Session ${m ? `dans ${m} min` : 'maintenant'} : ${ev.title}`,
      [ev.location, `${yes} présent${yes > 1 ? 's' : ''}`].filter(Boolean).join(' · '), 'sessions',
      { actions: game.running ? ['Voir la session'] : ['🚀 Lancer le jeu', 'Voir la session'], ref: `session:${ev.id}` });
  }
  save('reminded', [...done].slice(-200));
}
