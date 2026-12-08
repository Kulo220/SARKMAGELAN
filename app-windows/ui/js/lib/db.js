// Accès direct à la base Supabase (aucun passage par le site)
//  - connexion par pseudo (pseudo@sark.local)
//  - chargement complet des tables, puis mises à jour en temps réel
//  - copie locale (IndexedDB) : affichage immédiat au lancement, même hors ligne
import { batch } from '@preact/signals';
import { SUPABASE_URL, SUPABASE_KEY, LOGIN_DOMAIN } from '../config.js';
import { user, authReady, loaded, online, data, missing, TABLES, lastSync, fresh, syncError } from './store.js';
import { readSnapshot, writeSnapshot, clearSnapshots } from './cache.js';
import { isNetErr } from './util.js';

export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'sark-console-auth' },
  realtime: { params: { eventsPerSecond: 20 } },
});

/** "Nova" -> "nova@sark.local" ; un email complet est gardé tel quel */
export function toEmail(id) {
  const v = String(id || '').trim().toLowerCase();
  return v.includes('@') ? v : `${v}@${LOGIN_DOMAIN}`;
}
export async function signIn(login, password) {
  let res;
  try { res = await sb.auth.signInWithPassword({ email: toEmail(login), password }); } catch (e) { res = { error: e }; }
  const { error } = res;
  if (!error) return;
  if (isNetErr(error)) throw new Error('Pas de connexion à internet : la connexion à ton compte a besoin du réseau.');
  throw new Error(/invalid login|invalid credentials/i.test(error.message) ? 'Pseudo ou mot de passe incorrect.' : error.message);
}
export async function signOut() {
  await clearSnapshots();
  await sb.auth.signOut().catch(() => {});
}

// ---------------------------------------------------------------- chargement
async function fetchAll(table, orderCol) {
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
  money_tips: 'created_at', tip_votes: 'created_at',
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
function snapshot() {
  const tables = {};
  for (const [k, s] of Object.entries(data)) tables[k] = s.value;
  return { at: Date.now(), tables, missing: missing.value };
}
export function loadAll() {
  if (!user.value) return Promise.resolve();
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
    next = i >= 0 ? list.map((r, j) => (j === i ? { ...r, ...nw } : r)) : [...list, nw];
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
export function startAuth() {
  sb.auth.onAuthStateChange((_event, session) => {
    // setTimeout : pas d'appel à Supabase dans le rappel d'authentification
    setTimeout(async () => {
      const u = session?.user || null;
      if (u && user.value?.id !== u.id) {
        batch(() => { user.value = u; loaded.value = false; fresh.value = false; });
        await hydrate(u.id);
        authReady.value = true;
        loadAll().catch((e) => console.warn('chargement', e?.message || e));
        subscribe();
      } else if (!u && user.value) {
        unsubscribe();
        batch(() => {
          user.value = null;
          loaded.value = false;
          fresh.value = false;
          for (const s of Object.values(data)) s.value = [];
        });
      }
      authReady.value = true;
    }, 0);
  });
  // filets de sécurité : rechargement complet régulier, au retour du réseau et au retour sur la fenêtre
  setInterval(() => { if (user.value && Date.now() - lastLoad > 5 * 60000) loadAll().catch(() => {}); }, 60000);
  setInterval(() => { if (user.value && dirty && fresh.value) { dirty = false; writeSnapshot(user.value.id, snapshot()); } }, 60000);
  window.addEventListener('online', () => { online.value = true; if (user.value) reloadSoon(500); });
  window.addEventListener('offline', () => { online.value = false; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && user.value && Date.now() - lastLoad > 2 * 60000) loadAll().catch(() => {});
  });
}
