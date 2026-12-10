// =====================================================================
//  Les fonctions de l'appli Windows branchées sur la nouvelle interface
//   - session de jeu (détection de Star Citizen) : synchro auto, statut
//     « en jeu », résumé de fin de session
//   - saisie rapide (raccourci global) et overlay : données + enregistrement
//   - notifications Windows (avec boutons), pastille, menu de l'icône
//   - rappels de sessions, votes de la cagnotte, gains notés hors ligne
// =====================================================================
import { signal, effect } from '@preact/signals';
import { bridge } from './bridge.js';
import { user, data, me, pseudo, unread, route, toast, loaded, theme } from './store.js';
import { sb, reloadSoon, sessionLive } from './db.js';
import { saveQuick, lastTarget } from './gains.js';
import { run, flush as flushOutbox, refreshPending, pendingOps } from './outbox.js';
import { sync, pending, sessionStats, autoStartForGame, bootSync, resetSync } from './logsync.js';
import { gainTargets, isCount, nextEvent, inGame, gainShipOptions, roiOf, roiText } from './rules.js';
import { SPECIALTIES, fmt, durMs, localDate, store } from './util.js';

export const prefs = signal({}); // réglages et état de l'appli (version, mises à jour, raccourcis…)
export const game = signal({ running: false, since: null });
export const focused = signal(true); // la fenêtre est-elle devant le joueur ?
export const offlineCount = signal(0);
export const sessions = signal([]); // dernières sessions de jeu (ce PC)
export const session = signal(null); // session en cours { start }
const BOOT_AT = Date.now();

const uid = () => user.value?.id;
const skey = (k) => `sark-desk-${uid() || 'anon'}-${k}`;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(skey(k))) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(skey(k), JSON.stringify(v)); } catch { /* plein */ } };

/** noms de pages du site (envoyés par le menu de l'icône, les notifications…) → pages de la console */
const ROUTES = { today: 'home', calendar: 'journal' };
export const go = (tab) => { route.value = ROUTES[tab] || tab || 'bridge'; };

// ---------------------------------------------------------------- démarrage
let started = false;
export function initDesk() {
  if (!bridge || started) return;
  started = true;
  bridge.onState((p) => { prefs.value = p || prefs.value; if (typeof p?.offline === 'number') offlineCount.value = p.offline; });
  bridge.onFocus?.((v) => { focused.value = !!v; });
  bridge.onGame((g) => onGame(g));
  bridge.onGoto((tab) => go(tab));
  bridge.onQuickSubmit(async ({ id, payload }) => bridge.quickResult(id, await saveQuick(payload)));
  bridge.onNotifAction((a) => onAction(a));
  bridge.onOffline((n) => { offlineCount.value = Number(n) || 0; refreshPending(); });
  window.addEventListener('online', () => flush());
  // boutons Windows (réduire, agrandir, fermer) accordés au thème de la console
  effect(() => {
    const light = theme.value === 'light';
    bridge.setTitlebar?.({ color: light ? '#d9d1c9' : '#071320', symbolColor: light ? '#2a221b' : '#e6f1fa', height: 44 })?.catch?.(() => {});
  });
  refreshPrefs();
  setInterval(tick, 5000);

  // connexion / déconnexion
  let bootedFor = null;
  effect(() => {
    const id = user.value?.id || null;
    const ready = loaded.value;
    if (!id) {
      if (bootedFor) { bootedFor = null; onLogout(); }
      return;
    }
    if (ready && bootedFor !== id) { bootedFor = id; onLogin(); }
  });
  wireEffects();
}

export async function refreshPrefs() {
  if (!bridge) return {};
  try { prefs.value = await bridge.info(); } catch { /* ancien pont */ }
  if (typeof prefs.value.offline === 'number') offlineCount.value = prefs.value.offline;
  if (typeof prefs.value.focused === 'boolean') focused.value = prefs.value.focused;
  return prefs.value;
}

async function onLogin() {
  sessions.value = load('sessions', []);
  session.value = load('session', null);
  importLegacySessions();
  // les propositions de la cagnotte déjà là ne déclenchent pas de notification
  const known = new Set(load('allocSeen', []));
  for (const a of data.allocations.value) known.add(a.id);
  save('allocSeen', [...known].slice(-300));
  await bootSync();
  let g = { running: false, since: null };
  try { g = await bridge.game(); } catch { /* ancien pont */ }
  if (g?.running) onGame(g, true);
  else {
    game.value = g || game.value;
    // session restée ouverte (appli fermée ou PC éteint pendant la partie) : on la termine à sa dernière trace
    if (load('session', null)) endSession(true);
  }
  flush();
}
/** sessions notées par l'appli 1.2 (une seule fois, réessayé tant que ça n'a pas marché) */
async function importLegacySessions() {
  if (load('legacyDone', false) || !bridge.legacySessions) return;
  let all = null;
  try { all = await bridge.legacySessions(); } catch { all = null; }
  if (!all || !uid()) return;
  const old = Array.isArray(all[uid()]) ? all[uid()].filter((x) => x && Number.isFinite(x.start) && Number.isFinite(x.minutes)) : [];
  const cur = load('sessions', []);
  const seen = new Set(cur.map((x) => x.start));
  const merged = [...cur, ...old.filter((x) => !seen.has(x.start))].sort((a, b) => b.start - a.start).slice(0, 30);
  save('sessions', merged);
  save('legacyDone', true);
  sessions.value = merged;
}
function onLogout() {
  resetSync();
  sessions.value = [];
  session.value = null;
  bridge.setQuickContext({ ready: false }).catch(() => {});
  bridge.setTrayInfo({}).catch(() => {});
  bridge.setBadge(0).catch(() => {});
  lastCtx = ''; lastTray = ''; lastOverlay = '';
}

let ticks = 0;
function tick() {
  if (!uid() || !loaded.value) return;
  ticks += 1;
  if (ticks % 6 === 0) { reminders(); allocationVotes(); } // toutes les 30 s
  if (offlineCount.value && ticks % 12 === 0) flush(); // toutes les minutes
  if (game.value.running && ticks % 120 === 0) keepInGame(); // toutes les 10 min
  if (game.value.running && ticks % 12 === 0) { const cur = load('session', null); if (cur) save('session', { ...cur, last: Date.now() }); } // dernière trace de la partie
}

// ---------------------------------------------------------------- session de jeu
function onGame(g, atBoot = false) {
  const was = game.value.running;
  game.value = { running: !!g?.running, since: g?.since || null };
  if (!uid()) return;
  if (game.value.running) {
    const cur = load('session', null);
    // appli relancée pendant le jeu : on garde la session en cours (si elle a moins de 12 h)
    const keep = (atBoot || was) && cur && Math.abs((game.value.since || Date.now()) - cur.start) < 12 * 3600000;
    if (!keep && cur) endSession(true); // ancienne partie jamais terminée : rangée dans l'historique
    if (!keep) save('session', { start: game.value.since || Date.now(), last: Date.now() });
    session.value = load('session', null);
    keepInGame();
    if (prefs.value.autoSync !== false) autoStartForGame(game.value.since || Date.now());
  } else if (was || session.value) {
    endSession();
  }
}
export function sessionStart() {
  const cur = session.value;
  return cur?.start || (game.value.running ? game.value.since : null);
}
const earnedSince = (since, until = Infinity) => data.gains.value.filter((g) => { const t = new Date(g.created_at).getTime(); return g.player_id === uid() && t >= since && t <= until; }).reduce((t, g) => t + Number(g.amount), 0);
const syncState = () => (sync.value.running ? (sync.value.waiting ? 'waiting' : 'active') : null);
/** chiffres de la session en direct (le Pont, l'overlay) */
export function live() {
  const since = sessionStart();
  const st = since ? sessionStats(since) : {};
  return {
    running: game.value.running, since, earned: since ? earnedSince(since) : 0,
    buys: st.buys || 0, sells: st.sells || 0, missionsDone: st.missionsDone || 0, sync: syncState(),
  };
}

async function endSession(stale = false) {
  const cur = load('session', null);
  save('session', null);
  session.value = null;
  if (!cur) return;
  // session restée ouverte : elle s'est arrêtée à sa dernière trace (au moins le début), pas maintenant
  const end = stale ? Math.max(cur.start, cur.last || cur.start) : Date.now();
  const minutes = Math.round((end - cur.start) / 60000);
  const st = sessionStats(cur.start);
  const earned = earnedSince(cur.start, stale ? end + 15 * 60000 : Infinity); // gains notés juste après la partie compris
  const entry = { start: cur.start, end, minutes, missions: st.missionsDone || 0, pending: st.pendingSession || 0, earned, buys: st.buys || 0, sells: st.sells || 0 };
  if (minutes >= 1) { sessions.value = [entry, ...load('sessions', [])].slice(0, 30); save('sessions', sessions.value); }
  // statut « en jeu » retiré (le jeu est fermé)
  if (!stale && me.value.in_game_until && sessionLive()) await sb.from('profiles').update({ in_game_until: null }).eq('id', uid());
  if (minutes < 1 || stale) return; // pas de notification pour une partie déjà finie
  const parts = [
    `${entry.missions} mission${entry.missions > 1 ? 's' : ''}${entry.pending ? ` (${entry.pending} à noter)` : ''}`,
    `+${fmt(earned)} aUEC notés`,
  ];
  if (st.buysCount) parts.push(`${st.buysCount} achat${st.buysCount > 1 ? 's' : ''} (−${fmt(st.buys)})`);
  if (st.sellsCount) parts.push(`${st.sellsCount} vente${st.sellsCount > 1 ? 's' : ''} (+${fmt(st.sells)})`);
  bridge.notify(`🎮 Session terminée · ${durMs(end - cur.start)}`, parts.join(' · '), 'calendar');
}

/** prolonge le statut « en jeu » tant que Star Citizen tourne */
async function keepInGame() {
  const p = me.value;
  if (!p?.id || !sessionLive() || (inGame(p) && new Date(p.in_game_until) - new Date() > 3 * 3600000)) return;
  await sb.from('profiles').update({ in_game_until: new Date(Date.now() + 4 * 3600000).toISOString() }).eq('id', uid());
}

// ---------------------------------------------------------------- données envoyées à l'appli (saisie rapide, menu, overlay, pastille)
let lastCtx = '';
let lastTray = '';
let lastOverlay = '';
function quickTargets() {
  const { minePerso, group } = gainTargets();
  return [
    { value: 'personal', label: '👤 Gain perso' },
    { value: 'pot', label: '🏦 Cagnotte du groupe' },
    ...minePerso.map((g) => ({ value: String(g.id), label: `${isCount(g) ? '📜' : '👤'} ${g.title}`.slice(0, 100) })),
    ...group.map((g) => ({ value: String(g.id), label: `${isCount(g) ? '📜' : '🎯'} ${g.title}`.slice(0, 100) })),
  ];
}
function nextSessionText() {
  const ev = nextEvent();
  if (!ev) return '';
  const d = new Date(ev.starts_at);
  const when = d.getTime() <= Date.now() ? 'en cours' : d.toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `Prochaine session : ${ev.title} — ${when}`;
}
/** vaisseaux proposés dans la saisie rapide, avec leur rentabilité */
function quickShips() {
  const { own, rented } = gainShipOptions();
  return [
    ...own.map((o) => { const x = roiOf(o.row); return { value: o.value, label: `${o.label}${x.price ? ` · ${roiText(x.earned, x.price)}` : ''}` }; }),
    ...rented.map((o) => ({ value: o.value, label: o.label })),
  ];
}
let pushTimer = null;
function wireEffects() {
  effect(() => {
    // dépendances lues ici : l'envoi est refait à chaque changement utile
    if (!user.value || !loaded.value) return;
    const ctx = {
      ready: true,
      pseudo: pseudo(uid()),
      lastTarget: lastTarget(),
      pending: pending.value.map((p) => ({ id: p.id, name: p.name, at: p.at, started: p.started, activity: p.activity, ocr: p.ocr || null })),
      activities: SPECIALTIES.map((x) => ({ id: x.id, label: x.label, icon: x.icon })),
      targets: quickTargets(),
      ships: quickShips(),
      lastShip: store.raw('gain-ship', ''),
    };
    const tray = { pseudo: pseudo(uid()), balance: Number(me.value.balance ?? NaN), next: nextSessionText(), sync: syncState() };
    const overlay = { ...live(), pending: pending.value.length };
    delete overlay.running;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      const c = JSON.stringify(ctx);
      if (c !== lastCtx) { lastCtx = c; bridge.setQuickContext(ctx).catch(() => {}); }
      const t = JSON.stringify(tray);
      if (t !== lastTray) { lastTray = t; bridge.setTrayInfo(tray).catch(() => {}); }
      const o = JSON.stringify(overlay);
      if (o !== lastOverlay) { lastOverlay = o; bridge.setOverlay(overlay).catch(() => {}); }
    }, 250);
  });
  // pastille sur l'icône de la barre des tâches
  effect(() => { const n = user.value ? unread.value : 0; bridge.setBadge(n).catch(() => {}); });
  // nouvelles notifications : message dans la console, notification Windows si la fenêtre n'est pas devant
  const seenN = new Set();
  let primed = false;
  effect(() => {
    const list = data.notifications.value;
    if (!user.value || !loaded.value) { seenN.clear(); primed = false; return; }
    for (const x of list) {
      if (seenN.has(x.id)) continue;
      seenN.add(x.id);
      if (!primed || x.read_at || x.user_id !== uid()) continue;
      // arrivées pendant que l'appli était fermée : pastille seulement, pas de rafale au lancement
      if (new Date(x.created_at).getTime() < BOOT_AT - 60000) continue;
      toast(`🔔 ${x.title}`);
      if (!focused.value) {
        const d = x.data || {};
        const opts = x.kind === 'rental_request' && d.rental_id ? { actions: ['✓ Accepter', '✕ Refuser'], ref: `rental:${d.rental_id}` }
          : x.kind === 'payroll_pending' && d.payroll_id ? { actions: ['✓ Valider', 'Voir'], ref: `payroll:${d.payroll_id}` } : undefined;
        bridge.notify(x.title, x.body || '', 'notifications', opts).catch(() => {});
      }
    }
    primed = true;
  });
}

async function flush() {
  await flushOutbox();
}

// ---------------------------------------------------------------- boutons des notifications Windows
async function onAction({ ref, index }) {
  const [kind, raw] = String(ref || '').split(':');
  const id = Number(raw);
  const report = (ok, msg) => { bridge.notify(ok ? '✓ C\'est fait' : '⚠ Action impossible', msg, 'notifications'); toast(msg, !ok); };
  if (kind === 'rental' && id) {
    const accept = index === 0;
    const r = await run({ t: 'rpc', fn: 'respond_ship_rental', args: { p_id: id, p_accept: accept }, label: accept ? 'location acceptée' : 'location refusée' });
    report(r.ok, r.ok ? `${accept ? 'Location acceptée 🔑' : 'Location refusée'}${r.offline ? ' (envoyé dès que la base répond)' : ''}` : r.error?.message);
  } else if (kind === 'payroll' && id) {
    if (index === 0) {
      const r = await run({ t: 'rpc', fn: 'review_payroll', args: { p_id: id, p_approve: true, p_data: null, p_note: null }, label: 'fiche de paie validée' });
      report(r.ok, r.ok ? `Fiche de paie validée ✓${r.offline ? ' (envoyé dès que la base répond)' : ''}` : r.error?.message);
    } else bridge.show('admin');
  } else if (kind === 'alloc' && id) {
    const yes = index === 0;
    const r = await run({ t: 'rpc', fn: 'vote_allocation', args: { p_id: id, p_vote: yes }, label: `vote « ${yes ? 'oui' : 'non'} » cagnotte` });
    report(r.ok, r.ok ? `${yes ? 'Vote « oui » enregistré pour la cagnotte' : 'Vote « non » enregistré'}${r.offline ? ' (envoyé dès que la base répond)' : ''}` : r.error?.message);
  } else if (kind === 'session' && id) {
    if (index === 0 && !game.value.running) bridge.launchGame();
    else bridge.show('sessions');
  }
  reloadSoon(300);
}

/** propositions de dépense de la cagnotte : notification avec Oui / Non */
function allocationVotes() {
  if (focused.value) return;
  const seen = new Set(load('allocSeen', []));
  const mine = uid();
  for (const a of data.allocations.value) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    if (a.status !== 'pending' || a.proposed_by === mine) continue;
    if (data.allocVotes.value.some((v) => v.allocation_id === a.id && v.player_id === mine)) continue;
    const goal = data.goals.value.find((g) => g.id === a.goal_id);
    bridge.notify('🏦 Vote de la cagnotte', `${pseudo(a.proposed_by)} propose d'utiliser ${fmt(a.amount)} aUEC pour « ${goal?.title || 'un projet'} »`, 'today', { actions: ['✓ Oui', '✕ Non'], ref: `alloc:${a.id}` });
  }
  save('allocSeen', [...seen].slice(-300));
}

/** rappel 15 min avant une session où je suis inscrit (oui / peut-être) */
function reminders() {
  if (prefs.value.reminders === false) return;
  const now = Date.now();
  const done = new Set(load('reminded', []));
  const mine = uid();
  for (const ev of data.events.value) {
    const t = new Date(ev.starts_at).getTime();
    if (ev.canceled || done.has(ev.id) || t - now > 15 * 60000 || t - now < -60000) continue;
    const rsvp = data.rsvps.value.find((r) => r.event_id === ev.id && r.player_id === mine);
    if (!rsvp || !['yes', 'maybe'].includes(rsvp.status)) continue;
    done.add(ev.id);
    const m = Math.max(0, Math.round((t - now) / 60000));
    const yes = data.rsvps.value.filter((r) => r.event_id === ev.id && r.status === 'yes').length;
    bridge.notify(`📅 Session ${m ? `dans ${m} min` : 'maintenant'} : ${ev.title}`,
      [ev.location, `${yes} présent${yes > 1 ? 's' : ''}`].filter(Boolean).join(' · '), 'sessions',
      { actions: game.value.running ? ['Voir la session'] : ['🚀 Lancer le jeu', 'Voir la session'], ref: `session:${ev.id}` });
  }
  save('reminded', [...done].slice(-200));
}

// ---------------------------------------------------------------- actions de la console
export async function openQuick() { if (bridge) await bridge.openQuick(); else go('home'); }
export async function toggleOverlay() {
  if (!bridge) return;
  const on = await bridge.toggleOverlay();
  prefs.value = { ...prefs.value, overlayVisible: !!on };
}
export const launchGame = () => bridge?.launchGame();
/** montant lu à l'écran : enregistré tel quel pour la mission */
export async function validateOcr(p) {
  if (!p?.ocr) return { ok: false };
  const end = new Date(p.at);
  const hm = (d) => d.toTimeString().slice(0, 5);
  const r = await saveQuick({
    amount: p.ocr, task: p.name.slice(0, 80), activity: p.activity, target: lastTarget(), missionIds: [p.id], missions: 1,
    earned_on: localDate(end), ended_at: hm(end), started_at: p.started ? hm(new Date(p.started)) : null, note: 'Montant lu à l\'écran (synchro jeu)',
  });
  if (!r.ok) toast(r.error || 'Erreur', true);
  else if (r.offline) toast('📴 Gardé : envoyé au retour du réseau');
  return r;
}
export async function setPref(k, v) {
  if (!bridge) return;
  try { prefs.value = await bridge.setPref(k, v); } catch (e) { toast(e.message, true); }
}
