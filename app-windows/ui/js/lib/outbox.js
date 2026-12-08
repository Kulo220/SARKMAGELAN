// =====================================================================
//  Boîte d'envoi : toutes les actions du joueur passent par ici.
//   - en ligne : envoyées tout de suite à la base
//   - base injoignable (pas d'internet, base en panne, connexion hors ligne) :
//     gardées sur le PC (file de l'appli, survit au redémarrage), affichées
//     tout de suite dans la console, puis envoyées dans l'ordre au retour
//     de la connexion. Rien n'est perdu : 1 million noté pendant la panne
//     arrive bien dans la base.
// =====================================================================
import { signal, effect } from '@preact/signals';
import { user, toast, TABLES, live, online, loaded } from './store.js';
import { sb, onLoaded, reloadSoon, patchRows, sessionLive } from './db.js';
import { bridge } from './bridge.js';
import { isNetErr } from './util.js';

export const pendingOps = signal([]); // actions en attente (pour l'affichage et pour les réappliquer)
export const flushing = signal(false);
const uid = () => user.value?.id;

// ---------------------------------------------------------------- stockage de la file
// appli Windows : file sur le disque (offline-queue.json) ; ailleurs (tests) : stockage local
const LS = 'sark-outbox';
const store = bridge?.offline ? bridge.offline : {
  async add(e) { const l = JSON.parse(localStorage.getItem(LS) || '[]'); const it = { ...e, qid: crypto.randomUUID(), at: new Date().toISOString() }; l.push(it); localStorage.setItem(LS, JSON.stringify(l)); return { ok: true, qid: it.qid, count: l.length }; },
  async list() { return JSON.parse(localStorage.getItem(LS) || '[]'); },
  async done(q) { const s = new Set(q); const l = JSON.parse(localStorage.getItem(LS) || '[]').filter((x) => !s.has(x.qid)); localStorage.setItem(LS, JSON.stringify(l)); return l.length; },
};
export async function refreshPending() {
  try { pendingOps.value = (await store.list()).filter((x) => !x.uid || x.uid === uid()); } catch { /* file indisponible */ }
  return pendingOps.value;
}

// ---------------------------------------------------------------- exécution d'une action
/**
 * op = { t: 'insert'|'update'|'upsert'|'delete'|'rpc', table, row, match: { colonne: valeur }, isNull: [colonnes],
 *        onConflict, fn, args, label }
 */
function build(op) {
  if (op.t === 'rpc') return sb.rpc(op.fn, op.args || {});
  let q = sb.from(op.table);
  if (op.t === 'insert') q = q.insert(op.row);
  else if (op.t === 'upsert') q = q.upsert(op.row, op.onConflict ? { onConflict: op.onConflict } : undefined);
  else if (op.t === 'update') q = q.update(op.row);
  else if (op.t === 'delete') q = q.delete();
  if (op.t === 'update' || op.t === 'delete') {
    for (const [c, v] of Object.entries(op.match || {})) q = q.eq(c, v);
    for (const c of op.isNull || []) q = q.is(c, null);
  }
  if (op.returning) q = q.select(op.returning === true ? '*' : op.returning);
  return q;
}
/** exécute une action ; `follow` = deuxième action liée à la ligne créée (ex : l'organisateur inscrit à sa session) */
async function exec(op) {
  const res = await build(op.follow ? { ...op, returning: op.returning || 'id' } : op);
  if (!res.error && op.follow) {
    const id = (Array.isArray(res.data) ? res.data[0] : res.data)?.id;
    if (id != null) {
      const f = op.follow;
      const r2 = await build({ ...f, row: { ...f.row, [f.ref]: id } });
      if (r2.error) console.warn('action liée', r2.error.message);
    }
  }
  return res;
}

// ---------------------------------------------------------------- affichage immédiat (avant l'envoi)
const KEY = TABLES;
const matches = (r, op) => Object.entries(op.match || {}).every(([c, v]) => r[c] === v) && (op.isNull || []).every((c) => r[c] == null);
function adjustBalance(delta) {
  // _pendingBal : part du solde pas encore confirmée par la base (retirée de la copie locale)
  patchRows('profiles', (l) => l.map((p) => (p.id === uid() ? { ...p, balance: Number(p.balance || 0) + delta, _pendingBal: (p._pendingBal || 0) + delta } : p)));
}
/** applique une action en attente aux données affichées (repérée par `tmp`) */
function applyLocal(op, tmp) {
  const key = KEY[op.table];
  const now = new Date().toISOString();
  if (op.t === 'insert' && key) {
    const rows = (Array.isArray(op.row) ? op.row : [op.row]).map((r, i) => ({ created_at: now, ...r, id: `${tmp}-${i}`, _pending: tmp }));
    patchRows(key, (l) => [...l.filter((r) => !String(r._pending || '').startsWith(tmp)), ...rows]);
    if (op.table === 'gains') for (const r of rows) adjustBalance(Number(r.amount) || 0); // la base l'ajoute au solde
    if (op.table === 'goal_contributions') for (const r of rows) if (r.kind === 'group') adjustBalance(-(Number(r.amount) || 0)); // pris sur le compte
    if (op.follow) applyLocal({ ...op.follow, row: { ...op.follow.row, [op.follow.ref]: rows[0].id } }, `${tmp}f`);
  } else if (op.t === 'update' && key) {
    patchRows(key, (l) => l.map((r) => (matches(r, op) ? { ...r, ...op.row, _pending: tmp } : r)));
  } else if (op.t === 'delete' && key) {
    patchRows(key, (l) => l.filter((r) => !matches(r, op)));
  } else if (op.t === 'upsert' && key) {
    const cols = String(op.onConflict || 'id').split(',');
    patchRows(key, (l) => {
      const i = l.findIndex((r) => cols.every((c) => r[c] === op.row[c]));
      const nr = { ...(i >= 0 ? l[i] : {}), ...op.row, _pending: tmp };
      return i >= 0 ? l.map((r, j) => (j === i ? nr : r)) : [...l, nr];
    });
  } else if (op.t === 'rpc') {
    const a = op.args || {};
    if (op.fn === 'adjust_my_balance') adjustBalance(Number(a.p_delta) || 0);
    if (op.fn === 'vote_allocation') patchRows('allocVotes', (l) => [...l.filter((v) => !(v.allocation_id === a.p_id && v.player_id === uid())), { allocation_id: a.p_id, player_id: uid(), vote: a.p_vote, created_at: now, _pending: tmp }]);
    if (op.fn === 'respond_ship_rental') patchRows('rentals', (l) => l.map((r) => (r.id === a.p_id ? { ...r, status: a.p_accept ? 'active' : 'refused', _pending: tmp } : r)));
    if (op.fn === 'cancel_ship_rental') patchRows('rentals', (l) => l.map((r) => (r.id === a.p_id ? { ...r, status: 'ended', _pending: tmp } : r)));
    if (op.fn === 'treasury_deposit' || op.fn === 'treasury_withdraw') {
      const dep = op.fn === 'treasury_deposit';
      patchRows('treasury', (l) => [...l.filter((r) => r._pending !== tmp), { id: tmp, kind: dep ? 'deposit' : 'withdraw', player_id: uid(), amount: Number(a.p_amount), created_at: now, _pending: tmp }]);
      adjustBalance(dep ? -Number(a.p_amount) : Number(a.p_amount));
    }
    if (op.fn === 'propose_allocation') {
      patchRows('allocations', (l) => [...l.filter((r) => r._pending !== tmp), { id: tmp, goal_id: a.p_goal, amount: Number(a.p_amount), note: a.p_note, status: 'pending', proposed_by: uid(), created_at: now, _pending: tmp }]);
      patchRows('allocVotes', (l) => [...l.filter((v) => v._pending !== tmp), { allocation_id: tmp, player_id: uid(), vote: true, created_at: now, _pending: tmp }]);
    }
    if (op.fn === 'cancel_allocation') patchRows('allocations', (l) => l.map((r) => (r.id === a.p_id ? { ...r, status: 'canceled', decided_at: now, _pending: tmp } : r)));
  }
}
/** après un chargement complet (ou la copie locale) : les actions pas encore envoyées restent visibles */
export function reapply() {
  for (const it of pendingOps.value) {
    if (it.kind === 'op') applyLocal(it.op, `tmp${it.qid}`);
    else if (it.kind === 'row') applyLocal({ t: 'insert', table: 'gains', row: it.row }, `tmp${it.qid}`);
  }
}
onLoaded(() => reapply());

/** une action du joueur ; renvoie { ok, offline, data, error } */
export async function run(op) {
  if (!uid()) return { ok: false, error: new Error('Pas connecté') };
  if (sessionLive()) {
    let res;
    try { res = await exec(op); } catch (e) { res = { error: e }; }
    if (!res.error) return { ok: true, data: res.data };
    if (!isNetErr(res.error)) return { ok: false, error: res.error };
  }
  // base injoignable : gardée et affichée tout de suite
  try {
    const r = await store.add({ kind: 'op', op, uid: uid() });
    applyLocal(op, `tmp${r.qid}`);
    await refreshPending();
    return { ok: true, offline: true };
  } catch (e) {
    return { ok: false, error: e };
  }
}

// ---------------------------------------------------------------- envoi de la file au retour de la connexion
let flushPromise = null;
export function flush() {
  if (flushPromise) return flushPromise;
  flushPromise = (async () => {
    if (!uid() || !sessionLive() || !navigator.onLine) return null;
    const items = await refreshPending();
    if (!items.length) return 0;
    flushing.value = true;
    const done = [];
    let sent = 0;
    let lost = 0;
    for (const it of items) {
      let op = it.op;
      if (it.kind === 'row') op = { t: 'insert', table: 'gains', row: { ...it.row, player_id: uid() } };
      if (it.kind === 'quick') {
        const { buildQuickRow } = await import('./gains.js'); // eslint-disable-line no-await-in-loop
        op = { t: 'insert', table: 'gains', row: buildQuickRow(it.payload) };
      }
      let res;
      try { res = await exec(op); } catch (e) { res = { error: e }; } // eslint-disable-line no-await-in-loop
      if (res.error && isNetErr(res.error)) break; // toujours injoignable : on réessaiera
      if (res.error && op.table === 'gains' && op.row?.goal_id) {
        // objectif supprimé ou terminé entre-temps : gardé comme gain perso
        const { goal_id: _g, missions: _m, ...plain } = op.row;
        try { res = await exec({ ...op, row: { ...plain, personal: true } }); } catch (e) { res = { error: e }; } // eslint-disable-line no-await-in-loop
      }
      if (res.error) { lost += 1; toast(`Action hors ligne refusée par la base (${op.label || op.fn || op.table}) : ${res.error.message}`, true); } else sent += 1;
      done.push(it.qid);
    }
    if (done.length) await store.done(done);
    await refreshPending();
    if (sent) toast(`📶 Connexion revenue : ${sent} action${sent > 1 ? 's' : ''} faite${sent > 1 ? 's' : ''} hors ligne envoyée${sent > 1 ? 's' : ''} à la base`);
    if (sent || lost) reloadSoon(300);
    return pendingOps.value.length;
  })().catch((e) => { console.warn('envoi hors ligne', e); return null; }).finally(() => { flushing.value = false; flushPromise = null; });
  return flushPromise;
}

// envoi tout seul dès qu'une vraie session avec la base est là (lancement, retour du réseau, reconnexion)
effect(() => { if (live.value && online.value && loaded.value && user.value) setTimeout(() => flush(), 400); });
effect(() => { if (user.value?.id) refreshPending(); else pendingOps.value = []; });
