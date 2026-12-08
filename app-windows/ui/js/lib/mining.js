// Minage et salvage : prix, raffineries et rendements (données publiques UEX Corp, sans clé), comme sur le site
// commodities, commodities_prices_all, commodities_raw_prices_all, refineries_yields, refineries_methods,
// refineries_audits, star_systems, terminals ; gardé 1 h sur le PC (et réutilisé hors ligne)

const UEX = 'https://api.uexcorp.uk/2.0';
const CACHE_KEY = 'uex-mining-cache-v3';
const CACHE_TTL = 60 * 60 * 1000;

export const TIERS = [
  { id: 'S', share: 0.12 },
  { id: 'A', share: 0.2 },
  { id: 'B', share: 0.23 },
  { id: 'C', share: 0.23 },
  { id: 'D', share: 1 },
];

const m = { loaded: false, data: null, ores: [], salvage: [] };

async function uex(path) {
  const res = await fetch(`${UEX}/${path}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`UEX ${path} : HTTP ${res.status}`);
  const json = await res.json();
  if (json.status !== 'ok') throw new Error(`UEX ${path} : ${json.message || json.status}`);
  return json.data || [];
}
function readCache(any = false) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (c && (any || Date.now() - c.at < CACHE_TTL)) return c;
  } catch { /* indisponible */ }
  return null;
}
function writeCache(c) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* trop gros */ }
}

const SALVAGE_KINDS = ['Scrap', 'Waste'];
const baseName = (n) => String(n || '').replace(/\s*\((raw|ore|brut)\)\s*$/i, '').trim();
const placeOf = (x) => x.space_station_name || x.city_name || x.outpost_name || x.moon_name || x.planet_name || x.orbit_name || '';

async function fetchData(force = false) {
  const cached = !force && readCache();
  if (cached) return cached;
  let commodities;
  let prices;
  let rawPrices;
  let yields;
  let methods;
  let audits;
  try {
    [commodities, prices, rawPrices, yields, methods, audits] = await Promise.all([
      uex('commodities'), uex('commodities_prices_all'), uex('commodities_raw_prices_all').catch(() => []),
      uex('refineries_yields').catch(() => []), uex('refineries_methods').catch(() => []), uex('refineries_audits').catch(() => []),
    ]);
  } catch (e) {
    const old = readCache(true); // hors ligne : les derniers prix connus, même anciens
    if (old) return { ...old, stale: true };
    throw e;
  }
  // on ne garde que ce qui sert au minage et au salvage (allège le cache)
  const isSalvage = (c) => SALVAGE_KINDS.includes(c.kind);
  const isMining = (c) => !isSalvage(c) && (+c.is_mineral || +c.is_extractable || +c.is_raw) && !(+c.is_harvestable && !+c.is_mineral);
  const ids = new Set();
  const byId = new Map(commodities.map((c) => [c.id, c]));
  for (const c of commodities) if (isSalvage(c)) ids.add(c.id);
  for (const c of commodities) {
    if (!isMining(c)) continue;
    ids.add(c.id);
    if (c.id_parent) ids.add(c.id_parent); // forme raffinée liée
  }
  for (const c of commodities) if (c.id_parent && ids.has(c.id_parent) && byId.has(c.id)) ids.add(c.id);
  // forme raffinée reliée seulement par le nom (ex : « Gold (Ore) » -> « Gold »)
  const names = new Set([...ids].map((id) => byId.get(id)).filter(Boolean).map((c) => baseName(c.name).toLowerCase()));
  for (const c of commodities) if (names.has(baseName(c.name).toLowerCase()) && !+c.is_harvestable) ids.add(c.id);
  // terminaux : pour savoir dans quel système est chaque point de vente (facultatif)
  let terminals = [];
  try {
    const all = await uex('star_systems');
    let systems = all.filter((s) => Number(s.is_available_live) === 1);
    if (!systems.length) systems = all.filter((s) => ['Stanton', 'Pyro', 'Nyx'].includes(s.name));
    const lists = await Promise.all(systems.slice(0, 6).map((s) => uex(`terminals?id_star_system=${s.id}`).catch(() => [])));
    terminals = lists.flat().map((t) => ({ id: t.id, system: t.star_system_name, place: placeOf(t) }));
  } catch { /* on fera sans */ }
  const slim = {
    at: Date.now(),
    commodities: commodities.filter((c) => ids.has(c.id)).map((c) => ({
      id: c.id, id_parent: c.id_parent, name: c.name, code: c.code, kind: c.kind || '',
      is_mineral: +c.is_mineral, is_raw: +c.is_raw, is_refined: +c.is_refined, is_refinable: +c.is_refinable,
      is_extractable: +c.is_extractable, is_harvestable: +c.is_harvestable, is_sellable: +c.is_sellable,
      is_illegal: +c.is_illegal, is_volatile_qt: +c.is_volatile_qt, price_sell: +c.price_sell || 0,
    })),
    prices: prices.filter((p) => +p.price_sell > 0 && ids.has(p.id_commodity)).map((p) => ({
      c: p.id_commodity, t: p.id_terminal, tn: p.terminal_name, price: +p.price_sell, avg: +p.price_sell_avg || 0,
      demand: +p.scu_sell || +p.scu_sell_avg || 0, at: p.date_modified,
    })),
    rawPrices: rawPrices.filter((p) => +p.price_sell > 0 && ids.has(p.id_commodity)).map((p) => ({
      c: p.id_commodity, t: p.id_terminal, tn: p.terminal_name, price: +p.price_sell, at: p.date_modified,
    })),
    yields: yields.map((y) => ({
      c: y.id_commodity, tn: y.terminal_name, system: y.star_system_name, place: placeOf(y),
      value: +y.value || 0, at: y.date_modified,
    })),
    terminals,
    methods: methods.map((x) => ({ id: x.id, name: x.name, code: x.code, ry: +x.rating_yield || 0, rc: +x.rating_cost || 0, rs: +x.rating_speed || 0 })),
    audits: audits.filter((a) => +a.quantity > 0 && +a.quantity_yield > 0).map((a) => ({
      c: a.id_commodity, method: +a.method, bonus: +a.yield || 0, q: +a.quantity, qy: +a.quantity_yield,
      cost: +a.total_cost || 0, time: +a.total_time || 0,
    })),
  };
  writeCache(slim);
  return slim;
}

/** forme brute + forme raffinée d'un même minerai, regroupées */
function buildOres(d) {
  const byId = new Map(d.commodities.map((c) => [c.id, c]));
  const mining = d.commodities.filter((c) => !SALVAGE_KINDS.includes(c.kind) && (c.is_mineral || c.is_extractable || c.is_raw) && !(c.is_harvestable && !c.is_mineral));
  const groups = new Map();
  for (const c of mining) {
    let main = c; // forme principale = la forme raffinée / vendable
    if (c.is_raw) {
      const parent = c.id_parent && byId.get(c.id_parent);
      const twin = parent || d.commodities.find((x) => x !== c && !x.is_raw && baseName(x.name) === baseName(c.name));
      if (twin) main = twin;
    }
    if (!groups.has(main.id)) groups.set(main.id, { id: main.id, name: baseName(main.name), main, ids: new Set([main.id]), raw: [] });
    const g = groups.get(main.id);
    g.ids.add(c.id);
    if (c !== main) g.raw.push(c);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    refinable: g.raw.length > 0 || g.main.is_refinable === 1,
    illegal: [g.main, ...g.raw].some((c) => c.is_illegal),
    volatile: [g.main, ...g.raw].some((c) => c.is_volatile_qt),
  }));
}

export const SALVAGE_INFO = {
  RMC: { icon: '♻', how: 'Hull scraping : on gratte la coque des épaves' },
  CMAT: { icon: '🏗', how: 'Salvage structurel : fracturer puis désintégrer l\'épave, puis raffiner' },
  SCRA: { icon: '🔩', how: 'Ferraille récupérée sur les épaves et en mission' },
  WAST: { icon: '🗑', how: 'Déchets : faible valeur, utile pour vider la soute' },
};
/** ressources du salvage : RMC, Construction Materials (et leurs formes brutes), Scrap, Waste */
function buildSalvage(d) {
  const items = d.commodities.filter((c) => SALVAGE_KINDS.includes(c.kind));
  const byId = new Map(items.map((c) => [c.id, c]));
  const cmat = items.find((c) => c.code === 'CMAT');
  const groups = new Map();
  for (const c of items.filter((x) => !x.is_raw)) groups.set(c.id, { id: c.id, name: c.name, main: c, ids: new Set([c.id]), raw: [] });
  for (const c of items.filter((x) => x.is_raw)) {
    const parent = (c.id_parent && byId.get(c.id_parent)) || (/^construction/i.test(c.name) ? cmat : null);
    const g = parent && groups.get(parent.id);
    if (g) { g.ids.add(c.id); g.raw.push(c); } else groups.set(c.id, { id: c.id, name: c.name, main: c, ids: new Set([c.id]), raw: [] });
  }
  return [...groups.values()].map((g) => ({ ...g, refinable: g.raw.length > 0, info: SALVAGE_INFO[g.main.code] || { icon: '♻', how: '' } }));
}

const term = (id, name) => { const t = m.data._terms.get(id); return { system: t?.system || '', place: t?.place || '', name }; };
const inSystem = (system) => (p) => system === 'all' || !p.system || p.system === system;

/** où vendre, du meilleur prix au pire (forme brute ou raffinée) */
export function sellListFor(g, system = 'all') {
  return m.data.prices.filter((p) => g.ids.has(p.c))
    .map((p) => ({ ...p, ...term(p.t, p.tn), form: g.raw.some((r) => r.id === p.c) ? 'Brut' : 'Raffiné' }))
    .filter(inSystem(system)).sort((a, b) => b.price - a.price);
}
/** rachat de la forme brute */
export function rawListFor(g, system = 'all') {
  return m.data.rawPrices.filter((p) => g.ids.has(p.c)).map((p) => ({ ...p, ...term(p.t, p.tn) }))
    .filter(inSystem(system)).sort((a, b) => b.price - a.price);
}
/** raffineries et leur bonus de rendement pour cette ressource */
export function refineListFor(g, system = 'all') {
  return m.data.yields.filter((y) => g.ids.has(y.c)).filter(inSystem(system)).sort((a, b) => b.value - a.value);
}
export function bestPrice(g, system = 'all') {
  return sellListFor(g, system)[0]?.price || rawListFor(g, system)[0]?.price || (system === 'all' ? g.main.price_sell : 0);
}

// ---------------------------------------------------------------- raffinage
const median = (arr) => {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  const i = Math.floor(a.length / 2);
  return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
};
const FALLBACK_YIELD = { 1: 0.55, 2: 0.7, 3: 0.85 }; // sans rapport de raffinage
const FALLBACK_TIME_H = { 1: 12, 2: 6, 3: 2 }; // heures pour ~32 SCU
/** chaque méthode d'après les vrais rapports de raffinage : ratio = SCU raffinés / SCU bruts, hors bonus de la raffinerie */
function methodStats(g) {
  const d = m.data;
  const unitsPerScu = (median(d.audits.map((a) => a.q)) || 0) > 300 ? 100 : 1; // rapports en cSCU si les quantités sont grandes
  return d.methods.map((meth) => {
    const all = d.audits.filter((a) => a.method === meth.id);
    const own = all.filter((a) => g.ids.has(a.c));
    const src = own.length >= 3 ? own : all;
    const ratio = median(src.map((a) => (a.qy / a.q) / (1 + a.bonus / 100)));
    const costPerScu = median(src.map((a) => (a.cost / a.q) * unitsPerScu));
    const minutesPerScu = median(src.map((a) => (a.time / a.q) * unitsPerScu));
    return {
      ...meth, ratio: ratio ? Math.min(1, ratio) : FALLBACK_YIELD[meth.ry] || 0.6, costPerScu: costPerScu ?? null,
      minutesPerScu: minutesPerScu ?? null, samples: src.length, specific: own.length >= 3, estimated: !src.length,
    };
  });
}
/** toutes les façons de raffiner puis vendre qty SCU bruts ; opts = { system, refinery (nom), sell (id du terminal) } */
export function refiningPlan(g, qty, opts = {}) {
  const system = opts.system || 'all';
  const sells = sellListFor(g, system).filter((p) => p.form === 'Raffiné' || !g.refinable);
  const refineries = refineListFor(g, system);
  const raws = rawListFor(g, system);
  const sell = sells.find((p) => p.t === opts.sell) || sells[0] || null;
  const refinery = refineries.find((r) => r.tn === opts.refinery) || refineries[0] || null;
  const price = sell?.price || (system === 'all' ? g.main.price_sell : 0);
  const bonus = refinery?.value || 0;
  let options = [];
  if (g.refinable) {
    options = methodStats(g).map((s) => {
      const refined = qty * s.ratio * (1 + bonus / 100);
      const value = refined * price;
      const cost = s.costPerScu != null ? s.costPerScu * qty : 0;
      const hours = s.minutesPerScu != null ? (s.minutesPerScu * qty) / 60 : (FALLBACK_TIME_H[s.rs] || 6) * (qty / 32);
      return { key: `m${s.id}`, method: s, name: s.name, refined, value, cost, net: value - cost, hours };
    });
    if (raws[0]) options.push({ key: 'raw', method: null, name: 'Vente brute (sans raffinage)', refined: qty, value: qty * raws[0].price, cost: 0, net: qty * raws[0].price, hours: 0, rawAt: raws[0] });
  } else {
    options = [{ key: 'direct', method: null, name: 'Vente directe (ne se raffine pas)', refined: qty, value: qty * price, cost: 0, net: qty * price, hours: 0 }];
  }
  options.sort((a, b) => b.net - a.net);
  return { sells, refineries, sell, refinery, price, bonus, options, best: options[0] || null };
}

// ---------------------------------------------------------------- chargement et classement
let loadPromise = null;
export function ensureMiningModel(force = false) {
  if (force) { m.loaded = false; loadPromise = null; }
  if (m.loaded) return Promise.resolve(m);
  if (!loadPromise) {
    loadPromise = fetchData(force).then((d) => {
      m.data = { ...d, _terms: new Map(d.terminals.map((t) => [t.id, t])) };
      m.ores = buildOres(m.data);
      m.salvage = buildSalvage(m.data);
      m.loaded = true;
      return m;
    }).catch((e) => { loadPromise = null; throw e; });
  }
  return loadPromise;
}
export const miningModel = () => (m.loaded ? m : null);
export const oreById = (id) => m.ores.find((o) => o.id === id);
export function miningSystems() {
  const systems = new Set();
  m.data.terminals.forEach((t) => t.system && systems.add(t.system));
  m.data.yields.forEach((y) => y.system && systems.add(y.system));
  return [...systems].sort();
}
// tiers : par rang (beaucoup de ressources) ou par rapport au meilleur prix (peu de ressources)
const RELATIVE_TIERS = { S: 0.7, A: 0.4, B: 0.2, C: 0.08, D: 0 };
export function assignTiers(items, system = 'all', mode = 'rank') {
  const ranked = items.map((o) => ({ ...o, best: bestPrice(o, system) })).filter((o) => o.best > 0).sort((a, b) => b.best - a.best);
  if (mode === 'relative') {
    const max = ranked[0]?.best || 1;
    const tierOf = (o) => TIERS.find((x) => o.best / max >= RELATIVE_TIERS[x.id])?.id;
    return TIERS.map((t) => ({ ...t, items: ranked.filter((o) => tierOf(o) === t.id) })).filter((t) => t.items.length);
  }
  let i = 0;
  const out = [];
  for (const t of TIERS) {
    const n = t.id === 'D' ? ranked.length - i : Math.max(1, Math.round(ranked.length * t.share));
    out.push({ ...t, items: ranked.slice(i, i + n) });
    i += n;
  }
  return out.filter((t) => t.items.length);
}
/** minerais du plus rentable au moins rentable, avec leur tier */
export const oresRanked = (system = 'all') => assignTiers(m.ores, system).flatMap((t) => t.items.map((o) => ({ ...o, tier: t.id })));
/** « il y a 3 h » à partir d'un horodatage UEX (secondes) */
export function ago(ts) {
  if (!ts) return '—';
  const h = (Date.now() / 1000 - ts) / 3600;
  if (h < 1) return 'il y a moins d\'1 h';
  if (h < 48) return `il y a ${Math.round(h)} h`;
  return `il y a ${Math.round(h / 24)} j`;
}
