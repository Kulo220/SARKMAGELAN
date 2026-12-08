// Accès direct à la base Supabase (aucun passage par le site)
//  - connexion par pseudo (pseudo@sark.local)
//  - chargement complet des tables, puis mises à jour en temps réel
//  - copie locale (IndexedDB) : affichage immédiat au lancement, même hors ligne
import { batch } from '@preact/signals';
import { SUPABASE_URL, SUPABASE_KEY, LOGIN_DOMAIN } from '../config.js';
import { user, authReady, loaded, online, data, missing, TABLES, lastSync, fresh, syncError, offlineSession, live } from './store.js';
import { readSnapshot, writeSnapshot } from './cache.js';
import { isNetErr } from './util.js';

// « Se souvenir de moi » : la session est gardée sur le PC (connexion automatique au lancement) ;
// sinon elle ne dure que tant que l'appli est ouverte.
const AUTH_KEY = 'sark-console-auth';
const LS = (() => { try { return window.localStorage; } catch { return null; } })();
export const rememberMe = () => (LS?.getItem('sark-remember') ?? '1') === '1';
const authStorage = {
  getItem: (k) => (rememberMe() ? LS?.getItem(k) : sessionStorage.getItem(k)) ?? null,
  setItem: (k, v) => { if (rememberMe()) LS?.setItem(k, v); else sessionStorage.setItem(k, v); },
  removeItem: (k) => { LS?.removeItem(k); sessionStorage.removeItem(k); },
};
export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_KEY, storage: authStorage },
  realtime: { params: { eventsPerSecond: 20 } },
});
/** change le réglage « se souvenir de moi » (la session en cours est déplacée) */
export function setRemember(on) {
  const before = rememberMe();
  if (before === !!on) return;
  const cur = authStorage.getItem(AUTH_KEY);
  LS?.setItem('sark-remember', on ? '1' : '0');
  authStorage.removeItem(AUTH_KEY);
  if (cur) authStorage.setItem(AUTH_KEY, cur);
  if (!on) LS?.removeItem('sark-auto');
  else if (user.value?.email) LS?.setItem('sark-auto', user.value.email);
}

/** "Nova" -> "nova@sark.local" ; un email complet est gardé tel quel */
export function toEmail(id) {
  const v = String(id || '').trim().toLowerCase();
  return v.includes('@') ? v : `${v}@${LOGIN_DOMAIN}`;
}

// ---------------------------------------------------------------- connexion hors ligne
// Après une connexion réussie, l'appli garde une empreinte du mot de passe (PBKDF2,
// 210 000 tours, sel aléatoire) : jamais le mot de passe lui-même. Sans réseau, elle
// vérifie le mot de passe tapé avec cette empreinte et ouvre la copie locale des données.
const IDS = 'sark-offline-ids';
const b64e = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(password, salt, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64e(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64d(salt), iterations: iter }, key, 256));
}
const loadIds = () => { try { return JSON.parse(LS?.getItem(IDS) || '{}'); } catch { return {}; } };
async function saveIdentity(email, id, password) {
  const salt = b64e(crypto.getRandomValues(new Uint8Array(16)));
  const iter = 210000;
  const ids = loadIds();
  ids[email] = { id, email, salt, iter, hash: await derive(password, salt, iter), at: Date.now() };
  LS?.setItem(IDS, JSON.stringify(ids));
}
export const offlineAccounts = () => Object.values(loadIds());
let memCreds = null; // connexion hors ligne : mot de passe gardé en mémoire seulement, pour se reconnecter tout seul
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Failed to fetch (délai dépassé)')), ms))]);
/** la base répond-elle ? */
async function reachable() {
  if (!navigator.onLine) return false;
  try { const r = await withTimeout(fetch(`${SUPABASE_URL}/auth/v1/health`, { headers: { apikey: SUPABASE_KEY } }), 5000); return r.status < 500; } catch { return false; }
}
async function enterOffline(ident, password = null) {
  memCreds = password ? { email: ident.email, password } : null;
  batch(() => {
    user.value = { id: ident.id, email: ident.email, offline: true };
    offlineSession.value = true;
    live.value = false;
    loaded.value = false;
    fresh.value = false;
  });
  await hydrate(ident.id);
  authReady.value = true;
}
async function offlineSignIn(email, password) {
  const ident = loadIds()[email];
  if (!ident) throw new Error('Pas de connexion à la base. La connexion hors ligne n\'est possible qu\'après une première connexion en ligne sur ce PC.');
  if (await derive(password, ident.salt, ident.iter) !== ident.hash) throw new Error('Pseudo ou mot de passe incorrect.');
  if (!(await readSnapshot(ident.id))) throw new Error('Aucune donnée de ce compte n\'est enregistrée sur ce PC : connecte-toi une première fois en ligne.');
  await enterOffline(ident, password);
}

export async function signIn(login, password, remember = rememberMe()) {
  const email = toEmail(login);
  setRemember(remember);
  if (!navigator.onLine) return offlineSignIn(email, password);
  let res;
  try { res = await withTimeout(sb.auth.signInWithPassword({ email, password }), 12000); } catch (e) { res = { error: e }; }
  const { error } = res;
  if (error && isNetErr(error)) return offlineSignIn(email, password); // base injoignable : connexion hors ligne
  if (error) throw new Error(/invalid login|invalid credentials/i.test(error.message) ? 'Pseudo ou mot de passe incorrect.' : error.message);
  if (res.data?.user?.id) await saveIdentity(email, res.data.user.id, password).catch(() => {});
  if (remember) LS?.setItem('sark-auto', email); else LS?.removeItem('sark-auto');
  return undefined;
}
/** changer son mot de passe (base joignable) : vérifie l'actuel, change, met à jour l'empreinte hors ligne */
export async function changePassword(current, next) {
  if (!live.value) throw new Error('Il faut être connecté à la base pour changer de mot de passe.');
  const email = user.value?.email;
  let check;
  try { check = await withTimeout(sb.auth.signInWithPassword({ email, password: current }), 12000); } catch (e) { check = { error: e }; }
  if (check.error) throw new Error(isNetErr(check.error) ? 'Base injoignable : réessaie dans un moment.' : 'Mot de passe actuel incorrect.');
  const { error } = await sb.auth.updateUser({ password: next });
  if (error) throw new Error(`Impossible de changer le mot de passe : ${error.message}`);
  await saveIdentity(email, user.value.id, next).catch(() => {});
}
/** déconnexion : la copie locale et les actions pas encore envoyées restent sur le PC */
export async function signOut() {
  LS?.removeItem('sark-auto');
  memCreds = null;
  if (offlineSession.value) {
    batch(() => { offlineSession.value = false; user.value = null; loaded.value = false; for (const sg of Object.values(data)) sg.value = []; });
    return;
  }
  await sb.auth.signOut().catch(() => {});
  authStorage.removeItem(AUTH_KEY);
}
/** session hors ligne : la connexion est revenue, on rouvre une vraie session avec la base */
let reconnecting = false;
export async function reconnect() {
  if (!offlineSession.value || reconnecting || !(await reachable())) return false;
  reconnecting = true;
  try {
    const { data: got } = await sb.auth.getSession(); // session gardée (« se souvenir de moi »)
    if (got?.session) { await handleSession(got.session); return true; }
    if (memCreds) {
      const { data: res, error } = await sb.auth.signInWithPassword(memCreds);
      if (!error) { if (res?.session) await handleSession(res.session); return true; }
      if (!isNetErr(error)) { memCreds = null; syncError.value = 'Mot de passe changé : reconnecte-toi'; }
    }
    return false;
  } catch { return false; } finally { reconnecting = false; }
}
export const canReconnect = () => !!memCreds;
export const sessionLive = () => live.value;

// ---------------------------------------------------------------- chargement
export async function fetchAll(table, orderCol) {
  const size = 1000;
  let from = 0;
  let rows = [];
  for (;;) {
    const { data: page, error } = await sb.from(table).select('*').order(orderCol, { ascending: false }).range(from, from + size - 1);
    if (error) throw error;
    rows = rows.concat(page);
    if (page.length < size) break;
    from += size;
  }
  return rows;
}
const ORDER = {
  profiles: 'pseudo', goals: 'created_at', gains: 'earned_on', fleet: 'created_at', goal_contributions: 'created_at',
  events: 'starts_at', event_rsvps: 'updated_at', seasons: 'started_at', treasury: 'created_at', allocations: 'created_at',
  allocation_votes: 'created_at', notifications: 'created_at', rental_requests: 'created_at', payrolls: 'created_at',
  money_tips: 'created_at', tip_votes: 'created_at', chat_messages: 'created_at',
};
const REQUIRED = new Set(['profiles', 'goals', 'gains']);
const sorters = {
  profiles: (a, b) => a.pseudo.localeCompare(b.pseudo, 'fr'),
  gains: (a, b) => (b.earned_on + b.created_at).localeCompare(a.earned_on + a.created_at),
  activity: (a, b) => b.created_at.localeCompare(a.created_at),
  events: (a, b) => a.starts_at.localeCompare(b.starts_at),
};
const sorted = (key, rows) => (sorters[key] ? rows.slice().sort(sorters[key]) : rows);

let lastLoad = 0;
let loading = null;
let dirty = false;
const loadedHooks = [];
/** appelé après chaque chargement (copie locale ou base) : la boîte d'envoi réaffiche les actions en attente */
export const onLoaded = (fn) => { loadedHooks.push(fn); };
const runHooks = () => { for (const fn of loadedHooks) { try { fn(); } catch (e) { console.warn(e); } } };
function snapshot() {
  const tables = {};
  // les actions pas encore envoyées ne vont pas dans la copie (elles sont dans la file d'attente)
  for (const [k, sg] of Object.entries(data)) {
    tables[k] = sg.value.filter((r) => !r._pending).map((r) => {
      if (!r._pendingBal) return r;
      const { _pendingBal: d, ...rest } = r;
      return { ...rest, balance: Number(r.balance || 0) - d };
    });
  }
  return { at: Date.now(), tables, missing: missing.value };
}
export function loadAll() {
  // sans vraie session, la base renverrait des listes vides : on garde la copie locale
  if (!user.value || !live.value) return Promise.resolve();
  if (loading) return loading;
  const uid = user.value.id;
  loading = (async () => {
    const miss = {};
    const tables = Object.keys(ORDER);
    const results = await Promise.all(tables.map((t) => fetchAll(t, ORDER[t]).catch((e) => {
      if (REQUIRED.has(t) || isNetErr(e)) throw e;
      miss[t] = true;
      return [];
    })));
    let activity = [];
    try {
      const { data: a, error } = await sb.from('activity').select('*').order('created_at', { ascending: false }).limit(300);
      if (error) miss.activity = true; else activity = a || [];
    } catch { miss.activity = true; }
    if (user.value?.id !== uid) return; // déconnecté pendant le chargement
    batch(() => {
      tables.forEach((t, i) => { const key = TABLES[t]; data[key].value = sorted(key, results[i]); });
      data.activity.value = sorted('activity', activity);
      missing.value = miss;
      loaded.value = true;
      fresh.value = true;
      lastSync.value = Date.now();
      syncError.value = '';
    });
    lastLoad = Date.now();
    dirty = false;
    writeSnapshot(uid, snapshot());
    try { LS?.setItem(`sark-full-${uid}`, String(Date.now())); } catch { /* plein */ }
    runHooks();
  })().catch((e) => {
    syncError.value = isNetErr(e) ? 'Pas de connexion' : (e?.message || String(e));
    throw e;
  }).finally(() => { loading = null; });
  return loading;
}
// petit délai : plusieurs enregistrements rapprochés = un seul rechargement
let reloadTimer;
export function reloadSoon(ms = 1200) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => loadAll().catch(() => {}), ms);
}

async function hydrate(uid) {
  const snap = await readSnapshot(uid);
  if (!snap?.tables || loaded.value || user.value?.id !== uid) return;
  batch(() => {
    for (const [k, rows] of Object.entries(snap.tables)) if (data[k] && Array.isArray(rows)) data[k].value = rows;
    missing.value = snap.missing || {};
    lastSync.value = snap.at || 0;
    loaded.value = true;
  });
  runHooks();
}

// ---------------------------------------------------------------- temps réel
const rowKey = (table, r) => (table === 'event_rsvps' ? `${r.event_id}:${r.player_id}`
  : table === 'allocation_votes' ? `${r.allocation_id}:${r.player_id}`
  : table === 'tip_votes' ? `${r.tip_id}:${r.user_id}` : r.id);
function applyChange(table, payload) {
  const key = TABLES[table];
  if (!key || !user.value) return;
  const list = data[key].value;
  const { eventType, new: nw, old } = payload;
  let next = list;
  if (eventType === 'INSERT' && nw) {
    if (!list.some((r) => rowKey(table, r) === rowKey(table, nw))) next = [...list, nw];
  } else if (eventType === 'UPDATE' && nw) {
    const i = list.findIndex((r) => rowKey(table, r) === rowKey(table, nw));
    next = i >= 0 ? list.map((r, j) => (j === i ? { ...r, ...nw, _pendingBal: 0 } : r)) : [...list, nw];
  } else if (eventType === 'DELETE' && old) {
    const k = rowKey(table, old);
    next = list.filter((r) => rowKey(table, r) !== k);
  }
  next = sorted(key, next);
  if (key === 'activity') next = next.slice(0, 300);
  data[key].value = next;
  dirty = true;
}
/** modification locale immédiate (avant la confirmation du temps réel) */
export function patchRows(key, fn) {
  data[key].value = fn(data[key].value);
  dirty = true;
}

let channel = null;
let hadError = false;
function subscribe() {
  if (channel) return;
  let ch = sb.channel('console');
  for (const table of Object.keys(TABLES)) {
    ch = ch.on('postgres_changes', { event: table === 'activity' ? 'INSERT' : '*', schema: 'public', table }, (p) => applyChange(table, p));
  }
  channel = ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      // reconnecté après une coupure : on rattrape ce qui a pu être manqué
      if (hadError) { hadError = false; reloadSoon(300); }
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      hadError = true;
    }
  });
}
function unsubscribe() {
  if (channel) { sb.removeChannel(channel); channel = null; }
}

// ---------------------------------------------------------------- session
let firstSession = true;
async function handleSession(session) {
  const u = session?.user || null;
  const isFirst = firstSession;
  firstSession = false;
  live.value = !!u;
  if (u && offlineSession.value && user.value?.id === u.id) {
    // connexion revenue pendant une session hors ligne : même compte, on rebranche la base
    batch(() => { offlineSession.value = false; user.value = u; syncError.value = ''; });
    memCreds = null;
    loadAll().catch(() => {});
    subscribe();
  } else if (u && user.value?.id !== u.id) {
    batch(() => { user.value = u; offlineSession.value = false; loaded.value = false; fresh.value = false; });
    await hydrate(u.id);
    authReady.value = true;
    loadAll().catch((e) => console.warn('chargement', e?.message || e));
    subscribe();
  } else if (!u && user.value && !offlineSession.value) {
    unsubscribe();
    batch(() => {
      user.value = null;
      loaded.value = false;
      fresh.value = false;
      for (const sg of Object.values(data)) sg.value = [];
    });
  } else if (!u && isFirst && rememberMe()) {
    // lancement sans session valide : « se souvenir de moi » + base injoignable → mode hors ligne
    const ident = loadIds()[LS?.getItem('sark-auto') || ''];
    if (ident && (await readSnapshot(ident.id)) && !(await reachable())) { await enterOffline(ident); return; }
  }
  authReady.value = true;
}
export function startAuth() {
  // setTimeout : pas d'appel à Supabase dans le rappel d'authentification
  sb.auth.onAuthStateChange((_event, session) => { setTimeout(() => handleSession(session), 0); });
  // filets de sécurité : rechargement complet régulier (et au moins une copie complète par jour),
  // au retour du réseau et au retour sur la fenêtre
  setInterval(() => { if (user.value && Date.now() - lastLoad > 5 * 60000) loadAll().catch(() => {}); }, 60000);
  setInterval(() => { if (user.value && dirty && fresh.value) { dirty = false; writeSnapshot(user.value.id, snapshot()); } }, 60000);
  setInterval(() => { if (offlineSession.value) reconnect(); }, 30000);
  window.addEventListener('online', () => { online.value = true; if (offlineSession.value) reconnect(); else if (user.value) reloadSoon(500); });
  window.addEventListener('offline', () => { online.value = false; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && user.value && Date.now() - lastLoad > 2 * 60000) loadAll().catch(() => {});
  });
}
/** date de la dernière copie complète de la base sur ce PC */
export const lastFullCopy = () => Number(LS?.getItem(`sark-full-${user.value?.id}`) || 0);
