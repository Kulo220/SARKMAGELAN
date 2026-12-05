// =====================================================================
//  Onglet Minage — données UEX Corp (https://uexcorp.space)
//  Endpoints publics, sans clé : commodities, commodities_prices_all,
//  commodities_raw_prices_all, refineries_yields, refineries_methods,
//  refineries_audits, star_systems, terminals
// =====================================================================

const UEX = 'https://api.uexcorp.uk/2.0';
const CACHE_KEY = 'uex-mining-cache-v3';
const CACHE_TTL = 60 * 60 * 1000; // 1 h

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('fr-FR');
const fmt = (n) => nf.format(Math.round(n || 0));

const TIERS = [
  { id: 'S', share: 0.12, color: '#ff4d6d' },
  { id: 'A', share: 0.2, color: '#ff9f43' },
  { id: 'B', share: 0.23, color: '#ffd34d' },
  { id: 'C', share: 0.23, color: '#3ddc97' },
  { id: 'D', share: 1, color: '#39c6ff' },
];

const m = {
  loaded: false,
  data: null,
  system: 'all',
  search: '',
  selected: null,
};

// --------------------------------------------------------------- chargement
async function uex(path) {
  const res = await fetch(`${UEX}/${path}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`UEX ${path} : HTTP ${res.status}`);
  const json = await res.json();
  if (json.status !== 'ok') throw new Error(`UEX ${path} : ${json.message || json.status}`);
  return json.data || [];
}

function readCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (c && Date.now() - c.at < CACHE_TTL) return c;
  } catch { /* stockage indisponible */ }
  return null;
}
function writeCache(c) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* trop gros ou indisponible */ }
}

async function fetchData(force = false) {
  const cached = !force && readCache();
  if (cached) return cached;

  const [commodities, prices, rawPrices, yields, methods, audits] = await Promise.all([
    uex('commodities'),
    uex('commodities_prices_all'),
    uex('commodities_raw_prices_all').catch(() => []),
    uex('refineries_yields').catch(() => []),
    uex('refineries_methods').catch(() => []),
    uex('refineries_audits').catch(() => []),
  ]);

  // On ne garde que les produits liés au minage et au salvage (allège le cache)
  const isSalvage = (c) => SALVAGE_KINDS.includes(c.kind);
  const isMining = (c) => !isSalvage(c) && (+c.is_mineral || +c.is_extractable || +c.is_raw) && !(+c.is_harvestable && !+c.is_mineral);
  const miningIds = new Set();
  const byId = new Map(commodities.map((c) => [c.id, c]));
  for (const c of commodities) if (isSalvage(c)) miningIds.add(c.id);
  for (const c of commodities) {
    if (!isMining(c)) continue;
    miningIds.add(c.id);
    if (c.id_parent) miningIds.add(c.id_parent); // forme raffinée liée
  }
  for (const c of commodities) if (c.id_parent && miningIds.has(c.id_parent) && byId.has(c.id)) miningIds.add(c.id);
  // forme raffinée reliée seulement par le nom (ex : "Gold (Ore)" -> "Gold")
  const miningNames = new Set([...miningIds].map((id) => byId.get(id)).filter(Boolean).map((c) => baseName(c.name).toLowerCase()));
  for (const c of commodities) if (miningNames.has(baseName(c.name).toLowerCase()) && !+c.is_harvestable) miningIds.add(c.id);

  // Terminaux (pour connaître le système de chaque point de vente) — facultatif
  let terminals = [];
  try {
    const all = await uex('star_systems');
    let systems = all.filter((s) => Number(s.is_available_live) === 1);
    if (!systems.length) systems = all.filter((s) => ['Stanton', 'Pyro', 'Nyx'].includes(s.name));
    systems = systems.slice(0, 6);
    const lists = await Promise.all(systems.map((s) => uex(`terminals?id_star_system=${s.id}`).catch(() => [])));
    terminals = lists.flat().map((t) => ({
      id: t.id,
      system: t.star_system_name,
      place: t.space_station_name || t.city_name || t.outpost_name || t.moon_name || t.planet_name || t.orbit_name || '',
    }));
  } catch { /* on fera sans */ }

  const slim = {
    at: Date.now(),
    commodities: commodities.filter((c) => miningIds.has(c.id)).map((c) => ({
      id: c.id, id_parent: c.id_parent, name: c.name, code: c.code, kind: c.kind || '',
      is_mineral: +c.is_mineral, is_raw: +c.is_raw, is_refined: +c.is_refined, is_refinable: +c.is_refinable,
      is_extractable: +c.is_extractable, is_harvestable: +c.is_harvestable, is_sellable: +c.is_sellable,
      is_illegal: +c.is_illegal, is_volatile_qt: +c.is_volatile_qt, price_sell: +c.price_sell || 0,
    })),
    prices: prices.filter((p) => +p.price_sell > 0 && miningIds.has(p.id_commodity)).map((p) => ({
      c: p.id_commodity, t: p.id_terminal, tn: p.terminal_name, price: +p.price_sell, avg: +p.price_sell_avg || 0,
      demand: +p.scu_sell || +p.scu_sell_avg || 0, at: p.date_modified,
    })),
    rawPrices: rawPrices.filter((p) => +p.price_sell > 0 && miningIds.has(p.id_commodity)).map((p) => ({
      c: p.id_commodity, t: p.id_terminal, tn: p.terminal_name, price: +p.price_sell, at: p.date_modified,
    })),
    yields: yields.map((y) => ({
      c: y.id_commodity, tn: y.terminal_name, system: y.star_system_name,
      place: y.space_station_name || y.city_name || y.outpost_name || y.moon_name || y.planet_name || y.orbit_name || '',
      value: +y.value || 0, week: y.value_week, month: y.value_month, at: y.date_modified,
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

// --------------------------------------------------------------- modèle
const SALVAGE_KINDS = ['Scrap', 'Waste'];
const baseName = (n) => n.replace(/\s*\((raw|ore|brut)\)\s*$/i, '').trim();

/** Regroupe forme brute + forme raffinée d'un même minerai */
function buildOres(d) {
  const byId = new Map(d.commodities.map((c) => [c.id, c]));
  const mining = d.commodities.filter((c) => !SALVAGE_KINDS.includes(c.kind) && (c.is_mineral || c.is_extractable || c.is_raw) && !(c.is_harvestable && !c.is_mineral));
  const groups = new Map();

  for (const c of mining) {
    // forme "principale" = la forme raffinée / vendable
    let main = c;
    if (c.is_raw) {
      const parent = c.id_parent && byId.get(c.id_parent);
      const twin = parent || d.commodities.find((x) => x !== c && !x.is_raw && baseName(x.name) === baseName(c.name));
      if (twin) main = twin;
    }
    const key = main.id;
    if (!groups.has(key)) groups.set(key, { id: key, name: baseName(main.name), main, ids: new Set([main.id]), raw: [] });
    const g = groups.get(key);
    g.ids.add(c.id);
    if (c !== main) g.raw.push(c);
  }

  return [...groups.values()].map((g) => {
    g.refinable = g.raw.length > 0 || g.main.is_refinable === 1;
    g.illegal = [g.main, ...g.raw].some((c) => c.is_illegal);
    g.volatile = [g.main, ...g.raw].some((c) => c.is_volatile_qt);
    return g;
  });
}

/** Ressources du salvage (RMC, Construction Materials et leurs formes brutes, Scrap, Waste) */
const SALVAGE_INFO = {
  RMC: { icon: '♻', how: 'Hull scraping : on gratte la coque des épaves' },
  CMAT: { icon: '🏗', how: 'Salvage structurel : fracturer puis désintégrer l\'épave, puis raffiner' },
  SCRA: { icon: '🔩', how: 'Ferraille récupérée sur les épaves et en mission' },
  WAST: { icon: '🗑', how: 'Déchets : faible valeur, utile pour vider la soute' },
};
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
  return [...groups.values()].map((g) => {
    g.refinable = g.raw.length > 0;
    g.info = SALVAGE_INFO[g.main.code] || { icon: '♻', how: '' };
    return g;
  });
}

function terminalInfo(d, id, fallbackName) {
  const t = d._terms.get(id);
  return { system: t?.system || '', place: t?.place || '', name: fallbackName };
}

function sellListFor(g, system = m.system) {
  const d = m.data;
  const list = d.prices.filter((p) => g.ids.has(p.c)).map((p) => {
    const info = terminalInfo(d, p.t, p.tn);
    const raw = g.raw.some((r) => r.id === p.c);
    return { ...p, ...info, form: raw ? 'Brut' : 'Raffiné' };
  });
  return list.filter((p) => system === 'all' || !p.system || p.system === system).sort((a, b) => b.price - a.price);
}

function rawListFor(g, system = m.system) {
  const d = m.data;
  return d.rawPrices.filter((p) => g.ids.has(p.c)).map((p) => ({ ...p, ...terminalInfo(d, p.t, p.tn) }))
    .filter((p) => system === 'all' || !p.system || p.system === system).sort((a, b) => b.price - a.price);
}

function refineListFor(g, system = m.system) {
  return m.data.yields.filter((y) => g.ids.has(y.c))
    .filter((y) => system === 'all' || !y.system || y.system === system)
    .sort((a, b) => b.value - a.value);
}

function bestPrice(g, system = m.system) {
  const s = sellListFor(g, system)[0]?.price;
  if (s) return s;
  const r = rawListFor(g, system)[0]?.price;
  if (r) return r;
  return system === 'all' ? g.main.price_sell : 0;
}

// --------------------------------------------------------------- raffinage
const median = (arr) => {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  const i = Math.floor(a.length / 2);
  return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
};
const FALLBACK_YIELD = { 1: 0.55, 2: 0.7, 3: 0.85 };   // si aucun rapport de raffinage
const FALLBACK_TIME_H = { 1: 12, 2: 6, 3: 2 };          // heures pour ~32 SCU

/**
 * Statistiques par méthode, tirées des rapports de raffinage réels (refineries_audits).
 * ratio = SCU raffinés / SCU bruts, hors bonus de la raffinerie.
 */
function methodStats(g) {
  const d = m.data;
  // unités des rapports : cSCU si les quantités sont grandes
  const unitsPerScu = (median(d.audits.map((a) => a.q)) || 0) > 300 ? 100 : 1;
  return d.methods.map((meth) => {
    const all = d.audits.filter((a) => a.method === meth.id);
    const own = all.filter((a) => g.ids.has(a.c));
    const src = own.length >= 3 ? own : all;
    const ratio = median(src.map((a) => (a.qy / a.q) / (1 + a.bonus / 100)));
    const costPerScu = median(src.map((a) => (a.cost / a.q) * unitsPerScu));
    const minutesPerScu = median(src.map((a) => (a.time / a.q) * unitsPerScu));
    return {
      ...meth,
      ratio: ratio ? Math.min(1, ratio) : FALLBACK_YIELD[meth.ry] || 0.6,
      costPerScu: costPerScu ?? null,
      minutesPerScu: minutesPerScu ?? null,
      samples: src.length,
      specific: own.length >= 3,
      estimated: !src.length,
    };
  });
}

/**
 * Calcule toutes les options pour raffiner puis vendre `qty` SCU de minerai brut.
 * opts : { system, refinery (nom), sell (id terminal) }
 */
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
    const rawBest = raws[0];
    if (rawBest) {
      options.push({ key: 'raw', method: null, name: 'Vente brute (sans raffinage)', refined: qty, value: qty * rawBest.price, cost: 0, net: qty * rawBest.price, hours: 0, rawAt: rawBest });
    }
  } else {
    options = [{ key: 'direct', method: null, name: 'Vente directe (ne se raffine pas)', refined: qty, value: qty * price, cost: 0, net: qty * price, hours: 0 }];
  }
  options.sort((a, b) => b.net - a.net);
  return { sells, refineries, sell, refinery, price, bonus, options, best: options[0] || null };
}

/** Charge (une seule fois) les données de minage et renvoie le modèle */
let loadPromise = null;
export function ensureMiningModel(force = false) {
  if (force) { m.loaded = false; loadPromise = null; }
  if (m.loaded) return Promise.resolve(m);
  if (!loadPromise) {
    loadPromise = fetchData(force).then((data) => {
      m.data = data;
      m.data._terms = new Map(m.data.terminals.map((t) => [t.id, t]));
      m.ores = buildOres(m.data);
      m.salvage = buildSalvage(m.data);
      m.loaded = true;
      return m;
    }).catch((e) => { loadPromise = null; throw e; });
  }
  return loadPromise;
}

/** Minerais triés du plus rentable au moins rentable, avec leur tier */
export function oresRanked() {
  const tiers = assignTiers(m.ores);
  return tiers.flatMap((t) => t.ores.map((o) => ({ ...o, tier: t.id, tierColor: t.color })));
}
export const oreById = (id) => m.ores?.find((o) => o.id === id);

// Tiers : par rang (beaucoup d'éléments) ou par rapport au meilleur prix (peu d'éléments)
const RELATIVE_TIERS = { S: 0.7, A: 0.4, B: 0.2, C: 0.08, D: 0 };
function assignTiers(ores, system = m.system, mode = 'rank') {
  const ranked = ores.map((o) => ({ ...o, best: bestPrice(o, system) })).filter((o) => o.best > 0).sort((a, b) => b.best - a.best);
  if (mode === 'relative') {
    const max = ranked[0]?.best || 1;
    return TIERS.map((t) => ({
      ...t,
      ores: ranked.filter((o) => {
        const r = o.best / max;
        const idx = TIERS.findIndex((x) => r >= RELATIVE_TIERS[x.id]);
        return TIERS[idx]?.id === t.id;
      }),
    })).filter((t) => t.ores.length);
  }
  let i = 0;
  const out = [];
  for (const t of TIERS) {
    const n = t.id === 'D' ? ranked.length - i : Math.max(1, Math.round(ranked.length * t.share));
    out.push({ ...t, ores: ranked.slice(i, i + n) });
    i += n;
  }
  return out.filter((t) => t.ores.length);
}

// --------------------------------------------------------------- rendu
const ago = (ts) => {
  if (!ts) return '—';
  const h = (Date.now() / 1000 - ts) / 3600;
  if (h < 1) return 'il y a < 1 h';
  if (h < 48) return `il y a ${Math.round(h)} h`;
  return `il y a ${Math.round(h / 24)} j`;
};

// Vue réutilisable (Minage et Salvage) : tier list + fiche détaillée
function makeView(cfg) {
  const v = { ...cfg, system: 'all', search: '', selected: null };
  const el = (id) => $(`#${cfg.prefix}-${id}`);

  v.render = () => {
    if (!m.data) return;
    const items = cfg.groups().filter((o) => !v.search || o.name.toLowerCase().includes(v.search));
    const tiers = assignTiers(items, v.system, cfg.tierMode);
    el('updated').textContent = `Données UEX Corp · chargées ${ago(m.data.at / 1000)}`;
    el('root').innerHTML = tiers.length ? tiers.map((t) => `
      <div class="tier-row">
        <div class="tier-label" style="--tc:${t.color}">${t.id}</div>
        <div class="tier-ores">
          ${t.ores.map((o) => `
            <button class="ore ${v.selected === o.id ? 'active' : ''}" data-ore="${o.id}" style="--tc:${t.color}">
              <span class="ore-name">${esc(o.name)}</span>
              <span class="ore-price">${fmt(o.best)} <small>aUEC/SCU</small></span>
              <span class="ore-tags">${cfg.tags(o)}</span>
            </button>`).join('')}
        </div>
      </div>`).join('') : `<p class="empty">${cfg.labels.none}</p>`;
    v.renderDetail();
  };

  v.renderDetail = () => {
    const box = el('detail');
    const g = cfg.groups().find((o) => o.id === v.selected);
    if (!g) { box.innerHTML = `<p class="empty">${cfg.labels.pick}</p>`; return; }
    const sells = sellListFor(g, v.system);
    const raws = rawListFor(g, v.system);
    const refs = refineListFor(g, v.system);
    const best = sells[0]?.price || 0;
    const sellRows = sells.length ? sells.slice(0, 25).map((p, i) => `
      <tr>
        <td class="rank">${i + 1}</td>
        <td><strong>${esc(p.name)}</strong><br><small class="muted">${esc([p.place, p.system].filter(Boolean).join(' · '))}</small></td>
        <td><span class="form-tag">${p.form}</span></td>
        <td class="num">${fmt(p.price)}<br><small class="${p.price >= best * 0.95 ? 'good' : 'muted'}">${best ? Math.round((p.price / best) * 100) + ' %' : ''}</small></td>
        <td class="num muted">${p.demand ? fmt(p.demand) + ' SCU' : '—'}</td>
        <td class="muted small">${ago(p.at)}</td>
      </tr>`).join('') : `<tr><td colspan="6" class="empty">Aucun point de vente connu${v.system !== 'all' ? ' dans ce système' : ''}.</td></tr>`;
    const refRows = refs.length ? refs.map((y) => `
      <tr>
        <td><strong>${esc(y.tn)}</strong><br><small class="muted">${esc([y.place, y.system].filter(Boolean).join(' · '))}</small></td>
        <td class="num"><span class="yield ${y.value > 0 ? 'pos' : y.value < 0 ? 'neg' : ''}">${y.value > 0 ? '+' : ''}${y.value} %</span></td>
        <td class="muted small">${ago(y.at)}</td>
      </tr>`).join('') : `<tr><td colspan="3" class="empty">${g.refinable ? 'Pas de données de rendement' : 'Ne se raffine pas : se vend tel quel'}.</td></tr>`;
    const rawRows = raws.length ? `
      <h3>${cfg.labels.rawTitle}</h3>
      <table class="table compact"><tbody>${raws.slice(0, 8).map((p) => `
        <tr><td><strong>${esc(p.name)}</strong><br><small class="muted">${esc([p.place, p.system].filter(Boolean).join(' · '))}</small></td>
        <td class="num">${fmt(p.price)} aUEC/SCU</td><td class="muted small">${ago(p.at)}</td></tr>`).join('')}
      </tbody></table>` : '';
    box.innerHTML = `
      <div class="detail-head">
        <div>
          <h2 class="detail-title">${esc(g.name)}</h2>
          <div class="muted">${cfg.subtitle(g)}</div>
        </div>
        <div class="detail-best"><small>Meilleur prix</small><strong>${fmt(best || bestPrice(g, v.system))}</strong><small>aUEC / SCU</small></div>
      </div>
      <div class="detail-grid">
        <div>
          <h3>Où vendre <small class="muted">(du meilleur au pire)</small></h3>
          <div class="table-wrap"><table class="table compact">
            <thead><tr><th>#</th><th>Terminal</th><th>Forme</th><th class="num">Prix / SCU</th><th class="num">Demande</th><th>MàJ</th></tr></thead>
            <tbody>${sellRows}</tbody>
          </table></div>
        </div>
        <div>
          <h3>Où raffiner <small class="muted">(bonus de rendement)</small></h3>
          <div class="table-wrap"><table class="table compact">
            <thead><tr><th>Raffinerie</th><th class="num">Rendement</th><th>MàJ</th></tr></thead>
            <tbody>${refRows}</tbody>
          </table></div>
          ${rawRows}
        </div>
      </div>`;
  };

  v.fillSystems = () => {
    const sel = el('system');
    sel.innerHTML = `<option value="all">Tous les systèmes</option>` +
      miningSystems().map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
    sel.value = v.system;
  };

  v.load = async (force = false) => {
    el('root').innerHTML = `<p class="empty">Chargement des données UEX…</p>`;
    try {
      await ensureMiningModel(force);
      Object.values(views).forEach((x) => x.fillSystems());
      Object.values(views).forEach((x) => x.render());
    } catch (e) {
      console.error(e);
      el('root').innerHTML = `<p class="empty">Impossible de charger les données UEX (${esc(e.message)}).<br>Réessaie dans un moment.</p>`;
    }
  };

  v.open = () => { if (!m.loaded) v.load(); else { v.fillSystems(); v.render(); } };

  el('system').addEventListener('change', (e) => { v.system = e.target.value; v.render(); });
  el('search').addEventListener('input', (e) => { v.search = e.target.value.trim().toLowerCase(); v.render(); });
  el('refresh').addEventListener('click', () => v.load(true));
  el('root').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ore]');
    if (!b) return;
    v.selected = Number(b.dataset.ore);
    v.render();
    if (window.innerWidth < 900) el('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  return v;
}

export function miningSystems() {
  const systems = new Set();
  m.data.terminals.forEach((t) => t.system && systems.add(t.system));
  m.data.yields.forEach((y) => y.system && systems.add(y.system));
  return [...systems].sort();
}

const views = {
  mining: makeView({
    prefix: 'mining',
    groups: () => m.ores || [],
    tierMode: 'rank',
    labels: {
      none: 'Aucun minerai trouvé.',
      pick: 'Clique sur un minerai pour voir où le vendre et où le raffiner.',
      rawTitle: 'Rachat du minerai brut',
    },
    tags: (o) => `${o.refinable ? '<i title="Se raffine">⚗</i>' : '<i title="Se vend tel quel (gemme / minerai pur)">💎</i>'}${o.illegal ? '<i title="Illégal dans certaines juridictions">⚠</i>' : ''}${o.volatile ? '<i title="Instable en quantum">⚡</i>' : ''}`,
    subtitle: (g) => `${g.refinable ? '⚗ Se raffine avant la vente' : '💎 Se vend tel quel'}${g.illegal ? ' · ⚠ illégal par endroits' : ''}${g.volatile ? ' · ⚡ instable en quantum' : ''}`,
  }),
  salvage: makeView({
    prefix: 'salvage',
    groups: () => m.salvage || [],
    tierMode: 'relative',
    labels: {
      none: 'Aucune ressource de salvage trouvée.',
      pick: 'Clique sur une ressource pour voir où la vendre (et où la raffiner pour les Construction Materials).',
      rawTitle: 'Rachat de la forme brute',
    },
    tags: (o) => `<i title="${esc(o.info.how)}">${o.info.icon}</i>${o.refinable ? '<i title="Se raffine">⚗</i>' : ''}`,
    subtitle: (g) => `${g.info.icon} ${esc(g.info.how)}${g.raw.length ? ` · formes brutes : ${g.raw.map((r) => esc(r.name)).join(', ')}` : ''}`,
  }),
};

// --------------------------------------------------------------- init
export const openMining = () => views.mining.open();
export const openSalvage = () => views.salvage.open();
