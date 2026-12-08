// =====================================================================
//  Synchro du jeu : lecture du Game.log de Star Citizen par l'appli
//  (lecture seule, même dans Program Files ; le jeu n'est jamais touché).
//   - achats et ventes en boutique / terminal → solde et gains perso
//   - « Contract Complete: … » (jeu en anglais) → mission à noter
//  Formats repérés par les outils libres CSR et Star Citizen Insights (MIT).
//  Même moteur que le site, sans affichage : la page Journal lit ces signaux.
// =====================================================================
import { signal } from '@preact/signals';
import { user, toast, ask, prefillGain } from './store.js';
import { reloadSoon } from './db.js';
import { run } from './outbox.js';
import { bridge } from './bridge.js';
import { fmt, localDate } from './util.js';

const POLL_MS = 4000;
const LIVE_MS = 5 * 60000; // journal modifié il y a moins de 5 min = le jeu écrit dedans
const RE = {
  ts: /^<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z>/,
  shopReq: /<CEntityComponent\w*::Send(\w*?)(Buy|Sell)Request>/,
  kv: /(\w+)\[([^\]]*)\]/g,
  notif: /Added notification "([^"]*)/,
  contract: /^(?:Contract|Contrat)\s+(Accepted|Complete|Completed|Failed|Abandoned|accepté|terminé|réussi|échoué|abandonné)\s*:\s*(.+?)\s*:?\s*$/i,
  handle: /Handle\[([^\]]+)\]/,
};

// ---------------------------------------------------------------- état (lu par l'interface)
export const sync = signal({ running: false, waiting: false, live: false, lastRead: 0, error: '', path: '', gameHandle: '', found: [], scanned: false });
export const pending = signal([]); // missions terminées à noter
export const txs = signal([]); // dernières transactions détectées
export const unsel = signal(new Set()); // missions décochées (exclues du run groupé)
export const syncOpts = signal({ balance: true, sells: true, contracts: true });
const set = (patch) => { sync.value = { ...sync.value, ...patch }; };

const s = { path: '', offset: 0, timer: null, leftover: '', pendingShop: new Map(), lastScan: 0, queue: Promise.resolve() };

// ---------------------------------------------------------------- stockage local (par compte)
const key = (k) => `sark-logsync-${user.value?.id || 'anon'}-${k}`;
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(key(k))); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch { /* plein */ } };
const setPending = (list) => { save('pending', list); pending.value = list; };
const trimObj = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));

/** après la connexion : relit l'état local et reprend la synchro si elle était active */
export async function bootSync() {
  pending.value = load('pending', []);
  txs.value = load('tx', []);
  syncOpts.value = { balance: true, sells: true, contracts: true, ...load('settings', {}) };
  if (!bridge) return;
  const saved = load('desk', null);
  await scanLogs();
  if (saved?.enabled && saved.path) { s.path = saved.path; await start(false, true); return; }
  if (sync.value.found.length && !load('deskHinted', false)) {
    save('deskHinted', true);
    toast('🛰 Star Citizen trouvé sur ce PC : active la synchro du jeu dans le Journal de bord');
  }
}
export function resetSync() {
  clearInterval(s.timer);
  s.path = ''; s.offset = 0; s.leftover = ''; s.pendingShop.clear();
  sync.value = { running: false, waiting: false, live: false, lastRead: 0, error: '', path: '', gameHandle: '', found: [], scanned: false };
  pending.value = []; txs.value = []; unsel.value = new Set();
}
export function setSyncOpt(k, v) {
  syncOpts.value = { ...syncOpts.value, [k]: !!v };
  save('settings', syncOpts.value);
}

// ---------------------------------------------------------------- fichiers Game.log
export async function scanLogs() {
  if (!bridge) return [];
  s.lastScan = Date.now();
  let found = [];
  try { found = await bridge.gameLog.find(); } catch { found = []; }
  set({ found: Array.isArray(found) ? found : [], scanned: true });
  return sync.value.found;
}
async function stat(p) {
  const st = await bridge.gameLog.stat(p);
  if (!st?.ok) { const e = new Error(st?.code === 'ENOENT' ? 'Fichier introuvable' : `Lecture impossible (${st?.code || 'erreur'})`); e.code = st?.code; throw e; }
  return st;
}
const fileName = (p) => String(p).split(/[\\/]/).pop();

/** activer la synchro sur un fichier trouvé (ou en choisir un autre) */
export async function pickLog(path) {
  if (!bridge) return;
  let f = path ? sync.value.found.find((x) => x.path === path) : null;
  if (!f) {
    try { f = await bridge.gameLog.choose(); } catch (e) { toast(`Fichier non ouvert : ${e.message}`, true); return; }
    if (!f) return;
  }
  const importNow = await ask({
    title: 'Importer la session en cours ?',
    text: 'Oui : les achats, ventes et missions déjà faits dans la session de jeu en cours sont importés. Non : seulement à partir de maintenant.',
    ok: 'Oui, importer', cancel: 'Non, à partir de maintenant',
  });
  s.path = f.path;
  save('pos', null);
  save('desk', { path: f.path, enabled: true });
  await start(importNow);
}
export async function stopSync() {
  clearInterval(s.timer);
  set({ running: false, waiting: false, live: false });
  save('desk', { ...load('desk', {}), enabled: false });
}
export function showLogFolder() { if (s.path && bridge) bridge.gameLog.showInFolder(s.path); }

async function start(fromStart, quiet = false) {
  try {
    const st = await stat(s.path);
    const pos = load('pos', null);
    const name = fileName(s.path);
    // même fichier qu'avant : on reprend où on s'était arrêté ; sinon début ou fin selon le choix
    if (pos && pos.name === name && st.size >= pos.offset && st.mtime >= pos.mtime - 1000) s.offset = pos.offset;
    else s.offset = fromStart ? 0 : st.size;
    s.leftover = '';
    set({ running: true, waiting: false, error: '', path: s.path });
    clearInterval(s.timer);
    s.timer = setInterval(poll, POLL_MS);
    await poll();
    if (!quiet) toast('🛰 Synchronisation avec le jeu activée');
  } catch (e) {
    if (e.code === 'ENOENT') {
      // le jeu n'a pas encore créé son journal : on attend qu'il apparaisse
      s.offset = 0; s.leftover = '';
      set({ running: true, waiting: true, error: '', path: s.path });
      clearInterval(s.timer);
      s.timer = setInterval(poll, POLL_MS);
    } else {
      set({ running: false, error: e.message });
    }
  }
}

/** le fichier suivi a disparu : un autre Game.log (PTU, autre disque…) est-il en cours d'écriture ? */
async function maybeSwitch() {
  if (Date.now() - s.lastScan < 30000) return;
  const list = await scanLogs();
  const best = list.find((x) => x.path !== s.path && Date.now() - x.mtime < 10 * 60000);
  if (!best) return;
  s.path = best.path;
  s.offset = 0; s.leftover = ''; s.pendingShop.clear();
  set({ waiting: false, path: best.path });
  save('desk', { path: best.path, enabled: true });
}

let polling = false;
async function poll() {
  if (!sync.value.running || !s.path || polling) return;
  polling = true;
  try {
    const st = await stat(s.path);
    if (st.size < s.offset) { s.offset = 0; s.leftover = ''; s.pendingShop.clear(); } // nouvelle session de jeu
    if (st.size > s.offset) {
      // l'appli lit au plus 64 Mo par appel : un très gros journal est rattrapé en plusieurs fois
      const end = Math.min(st.size, s.offset + 64 * 1024 * 1024);
      const r = await bridge.gameLog.read(s.path, s.offset, end);
      if (!r?.ok) { const e = new Error(`Lecture impossible (${r?.code || 'erreur'})`); e.code = r?.code; throw e; }
      s.offset = end;
      const lines = (s.leftover + r.text).split(/\r?\n/);
      s.leftover = lines.pop() || '';
      for (const line of lines) handleLine(line);
      save('pos', { name: fileName(s.path), offset: s.offset, mtime: st.mtime });
    }
    set({ lastRead: Date.now(), error: '', waiting: false, live: Date.now() - st.mtime < LIVE_MS });
  } catch (e) {
    if (e.code === 'ENOENT') { set({ waiting: true, live: false, error: '' }); maybeSwitch(); }
    else set({ live: false, error: e.message });
  } finally {
    polling = false;
  }
}

// ---------------------------------------------------------------- analyse d'une ligne
const cleanNotif = (t) => String(t || '').replace(/<\/?EM\d>/g, '').replace(/\[[^\]]*\bRep\]\*?/g, '').replace(/\s+/g, ' ').trim().replace(/:$/, '').trim();
const cleanItem = (n) => String(n || '').replace(/_\d{6,}$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const cleanShop = (n) => cleanItem(n).replace(/^SCShop\s*/i, '').replace(/^(TDD|Admin)\s+/i, '$1 ');
function pairs(line) {
  const o = {};
  for (const m of line.matchAll(RE.kv)) if (!(m[1] in o)) o[m[1]] = m[2];
  return o;
}
function handleLine(line) {
  const tm = RE.ts.exec(line);
  const ts = tm ? new Date(`${tm[1]}Z`) : new Date();
  if (!sync.value.gameHandle && line.includes('Handle[')) { const m = RE.handle.exec(line); if (m) set({ gameHandle: m[1] }); }
  // demande d'achat / de vente (boutique ou terminal de marchandises)
  let m = RE.shopReq.exec(line);
  if (m) {
    const kv = pairs(line);
    const price = Math.round(Number(kv.price));
    if (!kv.shopId || !(price > 0)) return;
    s.pendingShop.set(kv.shopId, {
      kind: m[2], commodity: /commodity/i.test(m[1]), at: ts,
      shop: cleanShop(kv.shopName || ''), price,
      item: cleanItem(kv.itemName || kv.resourceName || kv.commodityName || kv.itemClassName || kv.resourceGUID || 'marchandise'),
      qty: Number(kv.quantity || kv.amount || 1) || 1,
    });
    return;
  }
  // réponse du serveur : la transaction n'est comptée que si elle a réussi
  if (/Response>/.test(line) && line.includes('shopId[') && line.includes('result[')) {
    const kv = pairs(line);
    const tx = s.pendingShop.get(kv.shopId);
    if (!tx) return;
    s.pendingShop.delete(kv.shopId);
    if (/^success/i.test(kv.result) && ts - tx.at < 120000) transaction(tx);
    return;
  }
  if (line.includes('Added notification "')) {
    m = RE.notif.exec(line);
    if (!m) return;
    const cm = RE.contract.exec(cleanNotif(m[1]));
    if (!cm) return;
    const status = cm[1].toLowerCase();
    const name = cleanNotif(cm[2]);
    if (/accept/.test(status)) { const acc = load('accepted', {}); acc[name] = ts.getTime(); save('accepted', trimObj(acc, 50)); }
    if (/complete|terminé|réussi/.test(status)) contractDone(name, ts);
  }
}

function seen(id) {
  const list = load('seen', []);
  if (list.includes(id)) return true;
  list.push(id);
  save('seen', list.slice(-600));
  return false;
}
export function guessActivity(name) {
  const n = name.toLowerCase();
  // le cargo d'abord : « Hauling », « Delivery »… (et « ore » seulement en mot entier)
  if (/deliver|delivery|cargo|haul|shipment|courier|transport|livraison|supply|logistic|freight|package|parcel/.test(n)) return 'Cargo / Commerce';
  if (/salvage|récup|wreck|épave/.test(n)) return 'Salvage';
  if (/bounty|eliminate|assassin|kill|prime|mercenar|defend|security|patrol|crimestat|ambush/.test(n)) return 'Primes';
  if (/\bmining\b|\bminage\b|\bmine\b|\bore\b|minerai/.test(n)) return 'Minage';
  return 'Missions';
}

function contractDone(name, at) {
  const id = `c|${at.toISOString()}|${name}`;
  if (seen(id)) return;
  // historique des missions terminées (résumé de session)
  const done = load('done', []);
  done.unshift({ at: at.toISOString(), name });
  save('done', done.slice(0, 200));
  if (!syncOpts.value.contracts) return;
  const accepted = load('accepted', {})[name];
  setPending([{ id, name, at: at.toISOString(), started: accepted && at.getTime() - accepted < 12 * 3600000 ? new Date(accepted).toISOString() : null, activity: guessActivity(name) }, ...load('pending', [])].slice(0, 30));
  toast(`✅ Mission terminée : ${name} — note sa récompense dans le Journal de bord (ou avec la saisie rapide)`);
  // lecture du montant à l'écran (si l'option est active), seulement pour une mission qui vient de se terminer
  if (bridge?.ocrReward && Date.now() - at.getTime() < 20000) {
    bridge.ocrReward().then((r) => {
      if (!r?.ok || !(r.amount > 0)) return;
      setPendingOcr(id, r.amount);
      toast(`💡 Récompense lue à l'écran : ${fmt(r.amount)} aUEC pour « ${name} » — à valider dans le Journal de bord`);
    }).catch(() => {});
  }
}

// ---------------------------------------------------------------- missions en attente
export const getPending = () => pending.value;
export function removePending(ids) {
  const del = new Set(ids);
  setPending(load('pending', []).filter((p) => !del.has(p.id)));
  const u = new Set(unsel.value);
  for (const i of ids) u.delete(i);
  unsel.value = u;
}
export function setPendingOcr(id, amount) {
  const list = load('pending', []);
  const p = list.find((x) => x.id === id);
  if (!p) return;
  p.ocr = Math.round(amount);
  setPending([...list]);
}
export function toggleRunSel(id, on) {
  const u = new Set(unsel.value);
  if (on) u.delete(id); else u.add(id);
  unsel.value = u;
}
const hm = (d) => d.toTimeString().slice(0, 5);
/** « Noter la récompense » : le formulaire de l'accueil est pré-rempli */
export function noteMission(id) {
  const p = load('pending', []).find((x) => x.id === id);
  if (!p) return;
  removePending([id]);
  const end = new Date(p.at);
  prefillGain({ task: p.name.slice(0, 80), activity: p.activity, note: 'Mission (synchro jeu)', missions: 1, date: localDate(end), end: hm(end), start: p.started ? hm(new Date(p.started)) : '' });
}
export const skipMission = (id) => removePending([id]);
/** plusieurs missions payées en une fois : une seule tâche « Run de N missions » */
export function noteRun() {
  const list = load('pending', []);
  const run = list.filter((p) => !unsel.value.has(p.id));
  if (run.length < 2) return;
  const times = run.map((p) => new Date(p.at).getTime());
  const starts = run.map((p) => (p.started ? new Date(p.started).getTime() : null)).filter(Boolean);
  const first = Math.min(...starts, ...times);
  const end = new Date(Math.max(...times));
  const count = {};
  for (const p of run) count[p.activity] = (count[p.activity] || 0) + 1;
  const activity = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
  const base = (n) => n.replace(/\s*[:\-–].*$/, '').trim();
  const same = run.every((p) => base(p.name) === base(run[0].name)) ? ` · ${base(run[0].name)}` : '';
  const names = [...new Set(run.map((p) => p.name))].join(', ');
  setPending(list.filter((p) => unsel.value.has(p.id)));
  unsel.value = new Set();
  prefillGain({
    task: `Run de ${run.length} missions${same}`.slice(0, 80), activity, note: `Synchro jeu : ${names}`.slice(0, 140),
    missions: run.length, date: localDate(end), end: hm(end), start: hm(new Date(first)),
  });
  toast(`📦 Run de ${run.length} missions prêt : entre le montant total touché`);
}

/** chiffres de la synchro depuis `since` (ms) : achats, ventes, missions terminées */
export function sessionStats(since) {
  const after = (x) => new Date(x.at).getTime() >= since;
  const tx = txs.value.filter(after);
  const buys = tx.filter((x) => x.kind === 'Buy');
  const sells = tx.filter((x) => x.kind !== 'Buy');
  const pend = pending.value;
  return {
    buys: buys.reduce((t, x) => t + x.price, 0), buysCount: buys.length,
    sells: sells.reduce((t, x) => t + x.price, 0), sellsCount: sells.length,
    missionsDone: load('done', []).filter(after).length,
    pending: pend.length,
    pendingSession: pend.filter(after).length,
  };
}

/** Star Citizen vient de se lancer : la synchro démarre toute seule sur le Game.log le plus récent */
export async function autoStartForGame(since) {
  if (!bridge || !user.value || sync.value.running) return false;
  const list = await scanLogs();
  const saved = load('desk', null);
  const f = list[0] || (saved?.path ? { path: saved.path } : null);
  if (!f) return false;
  const st = await bridge.gameLog.stat(f.path).catch(() => null);
  // journal créé au lancement du jeu : on lit toute la session ; sinon (ancien journal) à partir de maintenant
  const freshLog = !!(st?.ok && st.birth && st.birth >= since - 10 * 60000);
  s.path = f.path;
  save('pos', null);
  save('desk', { path: f.path, enabled: true });
  await start(freshLog, true);
  toast('🛰 Star Citizen lancé : synchro du jeu activée');
  return true;
}

// ---------------------------------------------------------------- achats et ventes
// prix d'achat des marchandises en soute (pour ne compter que le bénéfice à la revente)
function addBasis(item, qty, cost) {
  const b = load('basis', {});
  const o = b[item] || { qty: 0, cost: 0, at: 0 };
  b[item] = { qty: o.qty + qty, cost: o.cost + cost, at: Date.now() };
  save('basis', b);
}
function takeBasis(item, qty) {
  const b = load('basis', {});
  const o = b[item];
  if (!o || o.qty <= 0 || Date.now() - o.at > 3 * 86400000) return 0;
  const used = Math.min(qty, o.qty);
  const cost = Math.round((o.cost * used) / o.qty);
  b[item] = { qty: o.qty - used, cost: Math.max(0, o.cost - cost), at: o.at };
  if (b[item].qty <= 0) delete b[item];
  save('basis', b);
  return cost;
}
const ORE = /agricium|aluminum|aluminium|aphorite|aslarite|beryl|bexalite|borase|copper|corundum|diamond|dolivine|gold|hadanite|hephaestanite|iron|janalite|laranite|lindinium|ouratite|quantainium|quartz|riccite|savrilium|silicon|stileron|taranite|tin\b|titanium|torite|tungsten|ice\b|minerai|\bore\b|raw\b/i;
const SALVAGE = /recycled material|\brmc\b|construction material|\bcmat\b|scrap/i;

function transaction(tx) {
  const id = `t|${tx.at.toISOString()}|${tx.kind}|${tx.price}|${tx.item}`;
  if (seen(id)) return;
  const st = syncOpts.value;
  const entry = { kind: tx.kind, item: tx.item, shop: tx.shop, qty: tx.qty, price: tx.price, at: tx.at.toISOString(), commodity: tx.commodity };
  if (tx.kind === 'Buy') {
    if (tx.commodity) addBasis(tx.item, tx.qty, tx.price);
    if (st.balance) enqueue({ t: 'rpc', fn: 'adjust_my_balance', args: { p_delta: -tx.price, p_reason: `Achat ${tx.item}` }, label: `achat ${tx.item}` });
  } else {
    const cost = tx.commodity ? takeBasis(tx.item, tx.qty) : 0;
    const profit = tx.price - cost;
    entry.profit = profit;
    entry.cost = cost;
    if (st.sells && profit > 0) {
      const t = tx.at;
      const activity = !tx.commodity ? 'Récupération / Loot' : SALVAGE.test(tx.item) ? 'Salvage' : ORE.test(tx.item) && !cost ? 'Minage' : 'Cargo / Commerce';
      enqueue({ t: 'insert', table: 'gains', label: `vente ${tx.item}`, row: {
        player_id: user.value.id, amount: profit, personal: true, source: 'gamelog', activity,
        task: `${cost ? 'Revente' : 'Vente'} : ${tx.item}${!tx.commodity && tx.qty > 1 ? ` ×${tx.qty}` : ''}`.slice(0, 80),
        note: `Synchro jeu${tx.shop ? ` · ${tx.shop}` : ''}${cost ? ` · vendu ${fmt(tx.price)} − acheté ${fmt(cost)}` : ''}`,
        earned_on: localDate(t), ended_at: hm(t),
      } });
      // le gain (bénéfice) est ajouté au solde par la base ; on rend aussi l'argent de l'achat
      if (cost > 0 && st.balance) enqueue({ t: 'rpc', fn: 'adjust_my_balance', args: { p_delta: cost, p_reason: `Revente ${tx.item}` }, label: `revente ${tx.item}` });
    } else if (st.balance) {
      enqueue({ t: 'rpc', fn: 'adjust_my_balance', args: { p_delta: tx.price, p_reason: `Vente ${tx.item}` }, label: `vente ${tx.item}` });
    }
  }
  const log = [entry, ...load('tx', [])].slice(0, 200);
  save('tx', log);
  txs.value = log;
}

// envois à la base l'un après l'autre (gardés hors ligne si la base ne répond pas), puis rafraîchissement
function enqueue(op) {
  s.queue = s.queue.then(async () => {
    const r = await run(op);
    const error = r.ok ? null : r.error;
    if (error) toast(/adjust_my_balance|source/i.test(error.message) ? 'Synchro : lance le script SQL « base complète » pour mettre à jour la base.' : `Synchro : ${error.message}`, true);
  }).catch((e) => console.error(e));
  reloadSoon(1500);
}
