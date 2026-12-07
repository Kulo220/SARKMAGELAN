// =====================================================================
//  Synchronisation avec le jeu : lecture du fichier Game.log de Star Citizen
//  directement depuis le navigateur (Chrome, Edge, Opera… : API File System Access).
//  Rien n'est installé, le jeu n'est pas touché : le site lit le journal en lecture seule.
//
//  Ce que le journal contient (formats repérés par les outils libres CSR et
//  Star Citizen Insights, licence MIT) :
//   - les achats et ventes en boutique / terminal, avec le prix  → solde mis à jour
//   - « Contract Complete: … » (jeu en anglais)                   → mission à enregistrer
//  Ce qu'il ne contient plus (depuis 2026) : le solde et les récompenses de mission.
//
//  Dans l'appli Windows (window.sarkDesktop), le fichier est lu directement par
//  l'appli : elle le trouve toute seule, même dans Program Files.
// =====================================================================
let c;
const DESK = typeof window !== 'undefined' ? window.sarkDesktop || null : null;
const SUPPORTED = !!DESK || (typeof window !== 'undefined' && 'showOpenFilePicker' in window);
const LIVE_MS = 5 * 60000; // journal modifié il y a moins de 5 min = le jeu tourne
const POLL_MS = 4000;
const RE = {
  ts: /^<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z>/,
  shopReq: /<CEntityComponent\w*::Send(\w*?)(Buy|Sell)Request>/,
  kv: /(\w+)\[([^\]]*)\]/g,
  notif: /Added notification "([^"]*)/,
  contract: /^(?:Contract|Contrat)\s+(Accepted|Complete|Completed|Failed|Abandoned|accepté|terminé|réussi|échoué|abandonné)\s*:\s*(.+?)\s*:?\s*$/i,
  handle: /Handle\[([^\]]+)\]/,
};
const s = {
  handle: null, file: null, offset: 0, timer: null, running: false, needsPermission: false,
  leftover: '', pendingShop: new Map(), lastRead: 0, error: '', gameHandle: '',
  queue: Promise.resolve(),
  found: [], waiting: false, live: false, lastScan: 0, // appli Windows
  unsel: new Set(), // missions décochées (exclues du run groupé)
};

// ---------------------------------------------------------------- stockage local
const key = (k) => `sark-logsync-${c?.state.user?.id || 'anon'}-${k}`;
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(key(k))); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch { /* plein */ } };
const settings = () => ({ balance: true, sells: true, contracts: true, ...load('settings', {}) });

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('sark-magelan', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('handles');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function storeHandle(h) {
  const db = await idb();
  await new Promise((res, rej) => { const tx = db.transaction('handles', 'readwrite'); tx.objectStore('handles').put(h, key('handle')); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
}
async function readHandle() {
  try {
    const db = await idb();
    return await new Promise((res) => { const r = db.transaction('handles').objectStore('handles').get(key('handle')); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
  } catch { return null; }
}

// ---------------------------------------------------------------- initialisation
export function init(ctx) {
  c = ctx;
  document.addEventListener('click', onClick);
  document.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-ls-opt]');
    if (!cb) return;
    save('settings', { ...settings(), [cb.dataset.lsOpt]: cb.checked });
  });
  // reprise automatique si l'autorisation est encore valable
  let tries = 0;
  const boot = setInterval(async () => {
    if (!c.state.user) { if (++tries > 120) clearInterval(boot); return; }
    clearInterval(boot);
    if (DESK) { bootDesktop(); return; }
    if (!SUPPORTED) return;
    const h = await readHandle();
    if (!h) return;
    s.handle = h;
    const perm = await h.queryPermission?.({ mode: 'read' });
    if (perm === 'granted') start(false); else { s.needsPermission = true; render(); }
  }, 500);
}

// ---------------------------------------------------------------- appli Windows
/** « Poignée » de fichier qui passe par l'appli, avec les mêmes méthodes que celle du navigateur */
function deskHandle(p) {
  const name = String(p).split(/[\\/]/).pop();
  const fail = (code) => {
    const e = new Error(code === 'ENOENT' ? 'Fichier introuvable' : `Lecture impossible (${code || 'erreur'})`);
    e.name = code === 'ENOENT' ? 'NotFoundError' : 'ReadError';
    return e;
  };
  return {
    desktop: true, path: p, name,
    async getFile() {
      const st = await DESK.gameLog.stat(p);
      if (!st?.ok) throw fail(st?.code);
      return {
        name, size: st.size, lastModified: st.mtime,
        slice: (a, b) => ({ text: async () => { const r = await DESK.gameLog.read(p, a, b); if (!r?.ok) throw fail(r?.code); return r.text; } }),
      };
    },
  };
}

async function scanDesktop() {
  s.lastScan = Date.now();
  try { s.found = await DESK.gameLog.find(); } catch { s.found = []; }
  return s.found;
}

async function bootDesktop() {
  const saved = load('desk', null);
  await scanDesktop();
  if (saved?.enabled && saved.path) { s.handle = deskHandle(saved.path); start(false, true); return; }
  render();
  if (s.found.length && !load('deskHinted', false)) {
    save('deskHinted', true);
    c.toast('🛰 Star Citizen trouvé sur ce PC : active la synchro du jeu dans le Calendrier');
  }
}

async function pickDesktop(path) {
  let f = path ? s.found.find((x) => x.path === path) : null;
  if (!f) {
    try { f = await DESK.gameLog.choose(); } catch (e) { c.toast(`Fichier non ouvert : ${e.message}`, true); return; }
    if (!f) return;
  }
  s.handle = deskHandle(f.path);
  const importNow = confirm('Importer aussi ce qui s\'est déjà passé dans la session de jeu en cours ?\n\nOK = oui (achats, ventes et missions de cette session)\nAnnuler = non, seulement à partir de maintenant');
  save('pos', null);
  save('desk', { path: f.path, enabled: true });
  start(importNow);
}

/** le fichier suivi a disparu : un autre Game.log (PTU, autre disque…) est-il en cours d'écriture ? */
async function maybeSwitch() {
  if (Date.now() - s.lastScan < 30000) return;
  const list = await scanDesktop();
  const best = list.find((x) => x.path !== s.handle?.path && Date.now() - x.mtime < 10 * 60000);
  if (!best) return;
  s.handle = deskHandle(best.path);
  s.offset = 0; s.leftover = ''; s.pendingShop.clear(); s.waiting = false;
  save('desk', { path: best.path, enabled: true });
}

/** petit voyant dans la barre de titre de l'appli */
function deskStatus() {
  const el = document.getElementById('desk-status');
  if (!el || !DESK) return;
  const live = c.deskGame ? c.deskGame() : s.live; // appli 1.1 : le processus du jeu fait foi
  // voyant court dans la barre de la console (le point de couleur dit déjà l'état)
  el.textContent = !s.running ? '' : live ? 'En jeu, synchro active' : s.waiting ? 'En attente du jeu' : 'Synchro du jeu active';
  el.title = !s.running ? '' : live ? 'Star Citizen est lancé et la synchro du jeu lit son journal' : s.waiting ? 'La synchro démarrera quand le jeu écrira dans son journal' : 'La synchro du jeu est active';
  el.classList.toggle('live', s.running && live);
}

// ---------------------------------------------------------------- lecture du fichier
async function pick(path) {
  if (DESK) return pickDesktop(path);
  try {
    const [h] = await window.showOpenFilePicker({
      id: 'sc-gamelog', multiple: false,
      types: [{ description: 'Journal Star Citizen (Game.log)', accept: { 'text/plain': ['.log'] } }],
    });
    s.handle = h;
    try { await storeHandle(h); } catch (err) { console.warn('Game.log : fichier non mémorisé pour la prochaine fois', err); }
    const importNow = confirm('Importer aussi ce qui s\'est déjà passé dans la session de jeu en cours ?\n\nOK = oui (achats, ventes et missions de cette session)\nAnnuler = non, seulement à partir de maintenant');
    save('pos', null);
    start(importNow);
  } catch (e) {
    if (e.name !== 'AbortError') c.toast(`Fichier non ouvert : ${e.message}`, true);
  }
}

async function resume() {
  if (DESK) { if (!s.handle) return pick(); s.needsPermission = false; return start(false); }
  if (!s.handle) return pick();
  const perm = await s.handle.requestPermission({ mode: 'read' });
  if (perm !== 'granted') return c.toast('Autorisation refusée : le site ne peut pas lire le journal', true);
  s.needsPermission = false;
  start(false);
}

async function start(fromStart, quiet = false) {
  try {
    const f = await s.handle.getFile();
    const pos = load('pos', null);
    // même fichier qu'avant : on reprend où on s'était arrêté ; sinon début ou fin selon le choix
    if (pos && pos.name === f.name && f.size >= pos.offset && f.lastModified >= pos.mtime - 1000) s.offset = pos.offset;
    else s.offset = fromStart ? 0 : f.size;
    s.leftover = '';
    s.running = true;
    s.error = '';
    clearInterval(s.timer);
    s.timer = setInterval(poll, POLL_MS);
    await poll();
    if (!quiet) c.toast('🛰 Synchronisation avec le jeu activée');
  } catch (e) {
    // appli : le jeu n'a pas encore créé son journal → on attend qu'il apparaisse
    if (DESK && e.name === 'NotFoundError') {
      s.running = true; s.waiting = true; s.error = ''; s.offset = 0; s.leftover = '';
      clearInterval(s.timer);
      s.timer = setInterval(poll, POLL_MS);
    } else {
      s.running = false;
      s.error = e.message;
      if (e.name === 'NotAllowedError') s.needsPermission = true;
    }
  }
  render();
  deskStatus();
}

function stop() {
  clearInterval(s.timer);
  s.running = false;
  if (DESK) save('desk', { ...load('desk', {}), enabled: false });
  render();
  deskStatus();
}

async function poll() {
  if (!s.running || !s.handle) return;
  try {
    const f = await s.handle.getFile();
    if (f.size < s.offset) { s.offset = 0; s.leftover = ''; s.pendingShop.clear(); } // nouvelle session de jeu
    if (f.size > s.offset) {
      const text = await f.slice(s.offset, f.size).text();
      s.offset = f.size;
      const lines = (s.leftover + text).split(/\r?\n/);
      s.leftover = lines.pop() || '';
      for (const line of lines) handleLine(line);
      save('pos', { name: f.name, offset: s.offset, mtime: f.lastModified });
    }
    s.lastRead = Date.now();
    s.error = '';
    s.waiting = false;
    // « en jeu » seulement si le jeu écrit vraiment dans son journal (pas juste un vieux fichier)
    s.live = Date.now() - f.lastModified < LIVE_MS;
    if (s.live) c.keepInGame?.();
  } catch (e) {
    s.live = false;
    if (DESK && e.name === 'NotFoundError') { s.waiting = true; s.error = ''; maybeSwitch(); }
    else {
      s.error = e.name === 'NotFoundError' ? 'Fichier introuvable (le jeu l\'a peut-être remplacé) : choisis-le à nouveau.' : e.message;
      if (e.name === 'NotAllowedError') { s.needsPermission = true; stop(); }
    }
  }
  deskStatus();
  if (!c.$('#tab-calendar').hidden) render();
}

// ---------------------------------------------------------------- analyse d'une ligne
const cleanNotif = (t) => String(t || '').replace(/<\/?EM\d>/g, '').replace(/\[[^\]]*\bRep\]\*?/g, '').replace(/\s+/g, ' ').trim().replace(/:$/, '').trim();
const cleanItem = (n) => String(n || '').replace(/_\d{6,}$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const cleanShop = (n) => cleanItem(n).replace(/^SCShop\s*/i, '').replace(/^(TDD|Admin)\s+/i, '$1 ');
/** toutes les paires clé[valeur] d'une ligne du journal */
function pairs(line) {
  const o = {};
  for (const m of line.matchAll(RE.kv)) if (!(m[1] in o)) o[m[1]] = m[2];
  return o;
}

function handleLine(line) {
  const tm = RE.ts.exec(line);
  const ts = tm ? new Date(tm[1] + 'Z') : new Date();
  if (!s.gameHandle && line.includes('Handle[')) { const m = RE.handle.exec(line); if (m) s.gameHandle = m[1]; }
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

const trimObj = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));

function seen(id) {
  const list = load('seen', []);
  if (list.includes(id)) return true;
  list.push(id);
  save('seen', list.slice(-600));
  return false;
}

function guessActivity(name) {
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
  // historique des missions terminées (résumé de session de l'appli)
  const done = load('done', []);
  done.unshift({ at: at.toISOString(), name });
  save('done', done.slice(0, 200));
  if (!settings().contracts) return;
  const accepted = load('accepted', {})[name];
  const pending = load('pending', []);
  pending.unshift({ id, name, at: at.toISOString(), started: accepted && at.getTime() - accepted < 12 * 3600000 ? new Date(accepted).toISOString() : null, activity: guessActivity(name) });
  save('pending', pending.slice(0, 30));
  c.toast(`✅ Mission terminée : ${name} — enregistre sa récompense dans le Calendrier${DESK?.features ? ' (ou raccourci de saisie rapide)' : ''}`);
  c.deskRefresh?.();
  // appli : lecture du montant à l'écran (si l'option est active), seulement pour une mission qui vient de se terminer
  if (DESK?.ocrReward && Date.now() - at.getTime() < 20000) {
    DESK.ocrReward().then((r) => {
      if (!r?.ok || !(r.amount > 0)) return;
      setPendingOcr(id, r.amount);
      c.toast(`💡 Récompense lue à l'écran : ${c.fmt(r.amount)} aUEC pour « ${name} » — à valider dans le Calendrier`);
    }).catch(() => {});
  }
}

// ---------------------------------------------------------------- pour l'appli Windows (deskapp.js)
export const getPending = () => load('pending', []);
export function removePending(ids) {
  const set = new Set(ids);
  save('pending', load('pending', []).filter((p) => !set.has(p.id)));
  for (const i of ids) s.unsel.delete(i);
  if (c && !c.$('#tab-calendar').hidden) render();
  c?.deskRefresh?.();
}
export function setPendingOcr(id, amount) {
  const pending = load('pending', []);
  const p = pending.find((x) => x.id === id);
  if (!p) return;
  p.ocr = Math.round(amount);
  save('pending', pending);
  if (!c.$('#tab-calendar').hidden) render();
  c.deskRefresh?.();
}
export const syncStatus = () => ({ running: s.running, waiting: s.waiting, live: s.live });
/** chiffres de la synchro depuis `since` (ms) : achats, ventes, missions terminées */
export function sessionStats(since) {
  const after = (x) => new Date(x.at).getTime() >= since;
  const tx = load('tx', []).filter(after);
  const buys = tx.filter((x) => x.kind === 'Buy');
  const sells = tx.filter((x) => x.kind !== 'Buy');
  return {
    buys: buys.reduce((t, x) => t + x.price, 0), buysCount: buys.length,
    sells: sells.reduce((t, x) => t + x.price, 0), sellsCount: sells.length,
    missionsDone: load('done', []).filter(after).length,
    pending: load('pending', []).length,
    pendingSession: load('pending', []).filter(after).length,
  };
}
/** Star Citizen vient de se lancer : la synchro démarre toute seule sur le Game.log le plus récent */
export async function autoStartForGame(since) {
  if (!DESK || !c?.state.user || s.running) return false;
  const list = await scanDesktop();
  const saved = load('desk', null);
  const f = list[0] || (saved?.path ? { path: saved.path } : null);
  if (!f) return false;
  const st = await DESK.gameLog.stat(f.path).catch(() => null);
  // journal créé au lancement du jeu : on lit toute la session ; sinon (ancien journal) à partir de maintenant
  const fresh = !!(st?.ok && st.birth && st.birth >= since - 10 * 60000);
  s.handle = deskHandle(f.path);
  save('pos', null);
  save('desk', { path: f.path, enabled: true });
  await start(fresh, true);
  c.toast('🛰 Star Citizen lancé : synchro du jeu activée');
  return true;
}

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
  const st = settings();
  const entry = { kind: tx.kind, item: tx.item, shop: tx.shop, qty: tx.qty, price: tx.price, at: tx.at.toISOString(), commodity: tx.commodity };
  if (tx.kind === 'Buy') {
    if (tx.commodity) addBasis(tx.item, tx.qty, tx.price);
    if (st.balance) enqueue(() => c.sb.rpc('adjust_my_balance', { p_delta: -tx.price, p_reason: `Achat ${tx.item}` }));
  } else {
    const cost = tx.commodity ? takeBasis(tx.item, tx.qty) : 0;
    const profit = tx.price - cost;
    entry.profit = profit;
    entry.cost = cost;
    if (st.sells && profit > 0) {
      const t = tx.at;
      const activity = !tx.commodity ? 'Récupération / Loot' : SALVAGE.test(tx.item) ? 'Salvage' : ORE.test(tx.item) && !cost ? 'Minage' : 'Cargo / Commerce';
      enqueue(() => c.sb.from('gains').insert({
        player_id: c.state.user.id, amount: profit, personal: true, source: 'gamelog', activity,
        task: `${cost ? 'Revente' : 'Vente'} : ${tx.item}${!tx.commodity && tx.qty > 1 ? ` ×${tx.qty}` : ''}`.slice(0, 80),
        note: `Synchro jeu${tx.shop ? ` · ${tx.shop}` : ''}${cost ? ` · vendu ${c.fmt(tx.price)} − acheté ${c.fmt(cost)}` : ''}`,
        earned_on: c.localDate(t), ended_at: t.toTimeString().slice(0, 5),
      }));
      // le gain (bénéfice) est ajouté au solde par la base ; on rend aussi l'argent de l'achat
      if (cost > 0 && st.balance) enqueue(() => c.sb.rpc('adjust_my_balance', { p_delta: cost, p_reason: `Revente ${tx.item}` }));
    } else if (st.balance) {
      enqueue(() => c.sb.rpc('adjust_my_balance', { p_delta: tx.price, p_reason: `Vente ${tx.item}` }));
    }
  }
  const log = load('tx', []);
  log.unshift(entry);
  save('tx', log.slice(0, 200));
  c.deskRefresh?.();
}

// envois à la base l'un après l'autre, puis rafraîchissement
let refreshTimer;
function enqueue(fn) {
  s.queue = s.queue.then(async () => {
    const { error } = await fn();
    if (error) c.toast(/adjust_my_balance|source/i.test(error.message) ? 'Synchro : lance le script SQL « base complète » pour mettre à jour la base.' : `Synchro : ${error.message}`, true);
  }).catch((e) => console.error(e));
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => c.loadAll().catch(console.error), 1500);
}

// ---------------------------------------------------------------- interface
export function render() {
  if (!c?.state.user) return;
  const box = c.$('#logsync-card');
  if (!box) return;
  const { esc, fmt, timeAgo } = c;
  const st = settings();
  const pending = load('pending', []);
  const tx = load('tx', []);
  const status = !SUPPORTED ? '<span class="status-tag">Navigateur non compatible</span>'
    : s.running && s.waiting ? '<span class="status-tag warn">● En attente du jeu</span>'
    : s.running ? `<span class="status-tag ok">● Active${s.live ? ' · jeu détecté' : ''}</span>`
    : s.needsPermission ? '<span class="status-tag warn">En pause</span>' : '<span class="status-tag">Inactive</span>';
  const appPromo = '<p class="ls-app">💻 <strong>Le plus simple :</strong> l\'appli Windows trouve ton Game.log toute seule, même dans Program Files, et continue pendant que tu joues. <button type="button" class="link" data-app-install>Installer l\'appli</button></p>';
  box.innerHTML = `
    <div class="card-head">
      <h2>🛰 Synchronisation avec le jeu</h2>
      ${status}
    </div>
    ${DESK ? renderDesktop() : !SUPPORTED ? `<p class="muted small">Utilise Chrome, Edge, Opera ou Brave sur ordinateur : ces navigateurs peuvent lire le fichier Game.log du jeu.</p>${appPromo}` : `
    <p class="muted small">Le site lit le journal du jeu (<code>Game.log</code>) pendant que tu joues : <strong>tes achats et ventes mettent ton solde à jour tout seuls</strong>, et chaque <strong>mission terminée</strong> apparaît ici pour que tu notes sa récompense en un clic (le jeu n'écrit plus le montant des récompenses dans le journal). Laisse cet onglet ouvert pendant ta session. Lecture seule : rien n'est modifié dans le jeu.</p>
    ${s.running ? '' : appPromo}
    <div class="ls-actions">
      ${s.running ? `<button type="button" class="btn btn-sm btn-ghost" data-ls="stop">⏸ Arrêter</button><button type="button" class="btn btn-sm btn-ghost" data-ls="pick">Changer de fichier</button>`
        : s.needsPermission ? '<button type="button" class="btn btn-primary btn-sm" data-ls="resume">▶ Reprendre la synchro</button><button type="button" class="btn btn-sm btn-ghost" data-ls="pick">Autre fichier</button>'
        : '<button type="button" class="btn btn-primary btn-sm" data-ls="pick">📂 Choisir mon Game.log</button>'}
      <span class="muted small">${s.running ? `Lu ${s.lastRead ? timeAgo(new Date(s.lastRead).toISOString()) : '…'}${s.gameHandle ? ` · en jeu : ${esc(s.gameHandle)}` : ''}` : 'Le jeu est dans <code>Program Files</code> ? Le navigateur refuse ce dossier : lance d\'abord le petit programme ci-dessous.'}</span>
    </div>
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    ${s.running ? '' : `<details class="ls-help" ${load('helped', false) ? '' : 'open'}><summary>« Impossible d'ouvrir ce fichier… fichiers système » ?</summary>
      <p class="small">Chrome, Edge et Opera interdisent aux sites de lire <code>C:\\Program Files</code>, où le jeu est installé par défaut. Solution en 3 étapes (ou installe l'appli Windows, qui n'a pas ce problème) :</p>
      <ol class="small">
        <li><a href="sark-synchro-jeu.bat" download data-ls-helped>📥 Télécharge <b>sark-synchro-jeu.bat</b></a> et lance-le (double-clic). Si Windows affiche « Windows a protégé votre ordinateur », clique sur « Informations complémentaires » puis « Exécuter quand même ».</li>
        <li>Laisse sa fenêtre ouverte pendant que tu joues : elle recopie le journal toutes les 3 secondes dans <code>Documents\\SARK MAGELAN\\Game.log</code>, sans rien modifier dans le jeu.</li>
        <li>Ici, clique sur « 📂 Choisir mon Game.log » et prends <b>Documents → SARK MAGELAN → Game.log</b>. Le site s'en souviendra pour les prochaines fois.</li>
      </ol>
      <p class="muted small">Si ton jeu est installé ailleurs (ex : <code>D:\\StarCitizen</code>), tu peux choisir directement son Game.log, sans le programme.</p>
    </details>`}`}
    ${SUPPORTED ? `    <div class="ls-opts">
      <label class="check"><input type="checkbox" data-ls-opt="balance" ${st.balance ? 'checked' : ''}> Mettre mon solde à jour (achats et ventes)</label>
      <label class="check"><input type="checkbox" data-ls-opt="sells" ${st.sells ? 'checked' : ''}> Compter mes ventes comme gains perso <small class="muted">(revente de cargo : bénéfice seulement)</small></label>
      <label class="check"><input type="checkbox" data-ls-opt="contracts" ${st.contracts ? 'checked' : ''}> Proposer mes missions terminées <small class="muted">(jeu en anglais)</small></label>
    </div>` : ''}
    ${pending.length ? `
      <h3 class="ls-title">Missions terminées à enregistrer (${pending.length})</h3>
      ${pending.length > 1 ? (() => {
        const n = pending.filter((p) => !s.unsel.has(p.id)).length;
        return `<div class="ls-run">
          <span>📦 Tu as touché une seule paie pour plusieurs missions ? Coche-les et note-les ensemble.</span>
          <button type="button" class="btn btn-primary btn-sm" data-ls-run ${n < 2 ? 'disabled' : ''}>📦 Noter le run de ${n} mission${n > 1 ? 's' : ''}</button>
        </div>`;
      })() : ''}
      <ul class="ls-list">${pending.map((p) => `
        <li><span>${pending.length > 1 ? `<input type="checkbox" class="ls-sel" data-ls-sel="${esc(p.id)}" ${s.unsel.has(p.id) ? '' : 'checked'} aria-label="Inclure dans le run">` : '✅'} <strong>${esc(p.name)}</strong> <small class="muted">· ${timeAgo(p.at)} · ${esc(c.specById(p.activity)?.label || p.activity)}</small>
          ${p.ocr && c.deskQuickSave ? `<span class="ls-ocr">💡 ${fmt(p.ocr)} aUEC lu à l'écran <button type="button" class="btn btn-sm btn-primary" data-ls-ocr="${esc(p.id)}">✓ Valider ce montant</button></span>` : ''}</span>
          <span><button type="button" class="btn btn-sm" data-ls-save="${esc(p.id)}">📝 Noter la récompense</button>
          <button type="button" class="icon-btn" data-ls-skip="${esc(p.id)}" title="Ignorer">✕</button></span></li>`).join('')}</ul>` : ''}
    ${tx.length ? `
      <details class="ls-tx"><summary>Dernières transactions détectées (${tx.length})</summary>
        <ul class="ls-list">${tx.slice(0, 15).map((x) => `<li><span>${x.kind === 'Buy' ? '🛒' : '💰'} ${esc(x.item)}${!x.commodity && x.qty > 1 ? ` ×${x.qty}` : ''} <small class="muted">${x.shop ? `· ${esc(x.shop)} ` : ''}· ${timeAgo(x.at)}</small></span>
          <strong class="${x.kind === 'Buy' ? 'bad-text' : 'good'}">${x.kind === 'Buy' ? '−' : '+'}${fmt(x.price)}${x.cost ? ` <small class="muted">(bénéfice ${fmt(x.profit)})</small>` : ''}</strong></li>`).join('')}</ul>
      </details>` : ''}`;
}

/** dernières sessions de jeu détectées par l'appli */
function sessionsHtml() {
  const list = c.deskSessions?.() || [];
  if (!list.length) return '';
  const { fmt, esc } = c;
  const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
  return `<details class="ls-tx"><summary>Dernières sessions de jeu (${list.length})</summary>
    <ul class="ls-list">${list.slice(0, 8).map((x) => `<li><span>🎮 ${esc(new Date(x.start).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }))} · ${dur(x.minutes)} <small class="muted">· ${x.missions} mission${x.missions > 1 ? 's' : ''}${x.buys ? ` · achats −${fmt(x.buys)}` : ''}${x.sells ? ` · ventes +${fmt(x.sells)}` : ''}</small></span>
      <strong class="good">+${fmt(x.earned)}</strong></li>`).join('')}</ul></details>`;
}

/** contenu de la carte dans l'appli Windows */
function renderDesktop() {
  const { esc, timeAgo } = c;
  const cur = s.handle?.desktop ? s.handle.path : '';
  const chan = (p) => s.found.find((x) => x.path === p)?.channel || String(p).split(/[\\/]/).slice(-2, -1)[0] || '';
  const intro = '<p class="muted small">L\'appli lit le journal du jeu (<code>Game.log</code>) toute seule, même dans <code>Program Files</code> : <strong>tes achats et ventes mettent ton solde à jour</strong>, et chaque <strong>mission terminée</strong> apparaît ici pour que tu notes sa récompense en un clic. Tu peux fermer la fenêtre pendant que tu joues : l\'appli continue près de l\'horloge. Lecture seule : rien n\'est modifié dans le jeu.</p>';
  if (s.running) {
    return `${intro}
      <div class="ls-actions">
        <button type="button" class="btn btn-sm btn-ghost" data-ls="stop">⏸ Arrêter</button>
        <button type="button" class="btn btn-sm btn-ghost" data-ls="pick">Changer de fichier</button>
        <button type="button" class="btn btn-sm btn-ghost" data-ls="folder">📁 Ouvrir le dossier</button>
        <span class="muted small">${s.waiting ? 'En attente : lance Star Citizen, la synchro démarre toute seule.' : `Lu ${s.lastRead ? timeAgo(new Date(s.lastRead).toISOString()) : '…'}${s.live ? ' · le jeu tourne' : ' · jeu fermé'}${s.gameHandle ? ` · en jeu : ${esc(s.gameHandle)}` : ''}`}</span>
      </div>
      <p class="ls-path muted small">${esc(chan(cur))} · <code>${esc(cur)}</code></p>
      ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
      ${sessionsHtml()}`;
  }
  const found = s.found.slice(0, 4);
  return `${intro}
    ${found.length ? `<p class="small">Star Citizen trouvé sur ce PC :</p>
      <ul class="ls-found">${found.map((f, i) => `<li>
        <button type="button" class="btn btn-sm ${i ? 'btn-ghost' : 'btn-primary'}" data-ls="pick" data-ls-path="${esc(f.path)}">▶ Activer avec ${esc(f.channel)}</button>
        <span class="muted small"><code>${esc(f.path)}</code>${f.mtime ? ` · utilisé ${timeAgo(new Date(f.mtime).toISOString())}` : ''}</span></li>`).join('')}</ul>
      <div class="ls-actions"><button type="button" class="btn btn-sm btn-ghost" data-ls="choose">📂 Autre fichier…</button><button type="button" class="btn btn-sm btn-ghost" data-ls="scan">🔎 Chercher à nouveau</button></div>`
    : `<p class="small">Star Citizen n'a pas été trouvé automatiquement. Choisis son journal : il est dans le dossier du jeu, par exemple <code>C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log</code> (lance le jeu une fois s'il n'existe pas encore).</p>
      <div class="ls-actions"><button type="button" class="btn btn-primary btn-sm" data-ls="choose">📂 Choisir mon Game.log</button><button type="button" class="btn btn-sm btn-ghost" data-ls="scan">🔎 Chercher à nouveau</button></div>`}
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}`;
}

/** plusieurs missions payées en une fois : une seule tâche « Run de N missions » */
function saveRun() {
  const pending = load('pending', []);
  const run = pending.filter((p) => !s.unsel.has(p.id));
  if (run.length < 2) return;
  const times = run.map((p) => new Date(p.at).getTime());
  const starts = run.map((p) => (p.started ? new Date(p.started).getTime() : null)).filter(Boolean);
  const first = Math.min(...starts, ...times);
  const end = new Date(Math.max(...times));
  // activité la plus fréquente parmi les missions du run
  const count = {};
  for (const p of run) count[p.activity] = (count[p.activity] || 0) + 1;
  const activity = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
  // nom : « Run de 4 missions » (+ le type de mission s'il est commun à toutes)
  const base = (n) => n.replace(/\s*[:\-–].*$/, '').trim();
  const same = run.every((p) => base(p.name) === base(run[0].name)) ? ` · ${base(run[0].name)}` : '';
  const names = [...new Set(run.map((p) => p.name))].join(', ');
  save('pending', pending.filter((p) => s.unsel.has(p.id)));
  s.unsel.clear();
  c.prefillTask({
    task: `Run de ${run.length} missions${same}`.slice(0, 80),
    activity,
    note: `Synchro jeu : ${names}`.slice(0, 140),
    missions: run.length,
  });
  c.$('#gain-date').value = c.localDate(end);
  c.$('#gain-end').value = end.toTimeString().slice(0, 5);
  c.$('#gain-end').dataset.auto = '';
  c.$('#gain-start').value = new Date(first).toTimeString().slice(0, 5);
  c.$('#gain-amount').focus();
  c.toast(`📦 Run de ${run.length} missions prêt : entre le montant total touché`);
  render();
}

function onClick(e) {
  if (e.target.closest('[data-ls-helped]')) save('helped', true);
  const a = e.target.closest('[data-ls]');
  if (a) {
    if (a.dataset.ls === 'pick') pick(a.dataset.lsPath);
    if (a.dataset.ls === 'choose') pick();
    if (a.dataset.ls === 'resume') resume();
    if (a.dataset.ls === 'stop') stop();
    if (a.dataset.ls === 'scan') scanDesktop().then(() => { render(); if (!s.found.length) c.toast('Aucun Game.log trouvé automatiquement : utilise « Choisir mon Game.log »', true); });
    if (a.dataset.ls === 'folder' && s.handle?.desktop) DESK.gameLog.showInFolder(s.handle.path);
    return;
  }
  const ocrBtn = e.target.closest('[data-ls-ocr]');
  if (ocrBtn && c.deskQuickSave) {
    const p = load('pending', []).find((x) => x.id === ocrBtn.dataset.lsOcr);
    if (!p?.ocr) return;
    ocrBtn.disabled = true;
    const end = new Date(p.at);
    let target = 'personal';
    try { target = localStorage.getItem('gain-target') || 'personal'; } catch { /* indisponible */ }
    c.deskQuickSave({
      amount: p.ocr, task: p.name.slice(0, 80), activity: p.activity, target, missionIds: [p.id], missions: 1,
      earned_on: c.localDate(end), ended_at: end.toTimeString().slice(0, 5),
      started_at: p.started ? new Date(p.started).toTimeString().slice(0, 5) : null, note: 'Montant lu à l\'écran (synchro jeu)',
    }).then((r) => { if (!r.ok) { ocrBtn.disabled = false; c.toast(r.error || 'Erreur', true); } else c.toast(r.offline ? '📴 Gardé : envoyé au retour du réseau' : `+${c.fmt(p.ocr)} aUEC notés pour « ${p.name} »`); });
    return;
  }
  const sel = e.target.closest('[data-ls-sel]');
  if (sel) { if (sel.checked) s.unsel.delete(sel.dataset.lsSel); else s.unsel.add(sel.dataset.lsSel); render(); return; }
  if (e.target.closest('[data-ls-run]')) { saveRun(); return; }
  const sv = e.target.closest('[data-ls-save]');
  const sk = e.target.closest('[data-ls-skip]');
  if (!sv && !sk) return;
  const id = (sv || sk).dataset[sv ? 'lsSave' : 'lsSkip'];
  const pending = load('pending', []);
  const p = pending.find((x) => x.id === id);
  save('pending', pending.filter((x) => x.id !== id));
  if (sv && p) {
    const end = new Date(p.at);
    c.prefillTask({ task: p.name.slice(0, 80), activity: p.activity, note: 'Mission (synchro jeu)', missions: 1 });
    c.$('#gain-date').value = c.localDate(end);
    c.$('#gain-end').value = end.toTimeString().slice(0, 5);
    c.$('#gain-end').dataset.auto = '';
    if (p.started) c.$('#gain-start').value = new Date(p.started).toTimeString().slice(0, 5);
    c.$('#gain-amount').focus();
  }
  render();
}
