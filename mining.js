// =====================================================================
//  Onglet Minage — données UEX Corp (https://uexcorp.space)
//  Endpoints publics, sans clé : commodities, commodities_prices_all,
//  commodities_raw_prices_all, refineries_yields, star_systems, terminals
// =====================================================================

const UEX = 'https://api.uexcorp.uk/2.0';
const CACHE_KEY = 'uex-mining-cache-v1';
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

  const [commodities, prices, rawPrices, yields] = await Promise.all([
    uex('commodities'),
    uex('commodities_prices_all'),
    uex('commodities_raw_prices_all').catch(() => []),
    uex('refineries_yields').catch(() => []),
  ]);

  // On ne garde que les produits liés au minage (allège le cache)
  const isMining = (c) => (+c.is_mineral || +c.is_extractable || +c.is_raw) && !(+c.is_harvestable && !+c.is_mineral);
  const miningIds = new Set();
  const byId = new Map(commodities.map((c) => [c.id, c]));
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
      id: c.id, id_parent: c.id_parent, name: c.name, code: c.code,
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
  };
  writeCache(slim);
  return slim;
}

// --------------------------------------------------------------- modèle
const baseName = (n) => n.replace(/\s*\((raw|ore|brut)\)\s*$/i, '').trim();

/** Regroupe forme brute + forme raffinée d'un même minerai */
function buildOres(d) {
  const byId = new Map(d.commodities.map((c) => [c.id, c]));
  const mining = d.commodities.filter((c) => (c.is_mineral || c.is_extractable || c.is_raw) && !(c.is_harvestable && !c.is_mineral));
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

function terminalInfo(d, id, fallbackName) {
  const t = d._terms.get(id);
  return { system: t?.system || '', place: t?.place || '', name: fallbackName };
}

function sellListFor(g) {
  const d = m.data;
  const list = d.prices.filter((p) => g.ids.has(p.c)).map((p) => {
    const info = terminalInfo(d, p.t, p.tn);
    const raw = g.raw.some((r) => r.id === p.c);
    return { ...p, ...info, form: raw ? 'Brut' : 'Raffiné' };
  });
  return list.filter((p) => m.system === 'all' || !p.system || p.system === m.system).sort((a, b) => b.price - a.price);
}

function rawListFor(g) {
  const d = m.data;
  return d.rawPrices.filter((p) => g.ids.has(p.c)).map((p) => ({ ...p, ...terminalInfo(d, p.t, p.tn) }))
    .filter((p) => m.system === 'all' || !p.system || p.system === m.system).sort((a, b) => b.price - a.price);
}

function refineListFor(g) {
  return m.data.yields.filter((y) => g.ids.has(y.c))
    .filter((y) => m.system === 'all' || !y.system || y.system === m.system)
    .sort((a, b) => b.value - a.value);
}

function bestPrice(g) {
  const s = sellListFor(g)[0]?.price;
  if (s) return s;
  const r = rawListFor(g)[0]?.price;
  if (r) return r;
  return m.system === 'all' ? g.main.price_sell : 0;
}

function assignTiers(ores) {
  const ranked = ores.map((o) => ({ ...o, best: bestPrice(o) })).filter((o) => o.best > 0).sort((a, b) => b.best - a.best);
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

function render() {
  const root = $('#mining-root');
  if (!m.data) return;
  const ores = m.ores.filter((o) => !m.search || o.name.toLowerCase().includes(m.search));
  const tiers = assignTiers(ores);

  $('#mining-updated').textContent = `Données UEX Corp · chargées ${ago(m.data.at / 1000)}`;

  root.innerHTML = tiers.length ? tiers.map((t) => `
    <div class="tier-row">
      <div class="tier-label" style="--tc:${t.color}">${t.id}</div>
      <div class="tier-ores">
        ${t.ores.map((o) => `
          <button class="ore ${m.selected === o.id ? 'active' : ''}" data-ore="${o.id}" style="--tc:${t.color}">
            <span class="ore-name">${esc(o.name)}</span>
            <span class="ore-price">${fmt(o.best)} <small>aUEC/SCU</small></span>
            <span class="ore-tags">
              ${o.refinable ? '<i title="Se raffine">⚗</i>' : '<i title="Se vend tel quel (gemme / minerai pur)">💎</i>'}
              ${o.illegal ? '<i title="Illégal dans certaines juridictions">⚠</i>' : ''}
              ${o.volatile ? '<i title="Instable en quantum">⚡</i>' : ''}
            </span>
          </button>`).join('')}
      </div>
    </div>`).join('') : `<p class="empty">Aucun minerai trouvé.</p>`;

  renderDetail();
}

function renderDetail() {
  const box = $('#mining-detail');
  const g = m.ores.find((o) => o.id === m.selected);
  if (!g) { box.innerHTML = `<p class="empty">Clique sur un minerai pour voir où le vendre et où le raffiner.</p>`; return; }

  const sells = sellListFor(g);
  const raws = rawListFor(g);
  const refs = refineListFor(g);
  const best = sells[0]?.price || 0;

  const sellRows = sells.length ? sells.slice(0, 25).map((p, i) => `
    <tr>
      <td class="rank">${i + 1}</td>
      <td><strong>${esc(p.name)}</strong><br><small class="muted">${esc([p.place, p.system].filter(Boolean).join(' · '))}</small></td>
      <td><span class="form-tag">${p.form}</span></td>
      <td class="num">${fmt(p.price)}<br><small class="${p.price >= best * 0.95 ? 'good' : 'muted'}">${best ? Math.round((p.price / best) * 100) + ' %' : ''}</small></td>
      <td class="num muted">${p.demand ? fmt(p.demand) + ' SCU' : '—'}</td>
      <td class="muted small">${ago(p.at)}</td>
    </tr>`).join('') : `<tr><td colspan="6" class="empty">Aucun point de vente connu${m.system !== 'all' ? ' dans ce système' : ''}.</td></tr>`;

  const refRows = refs.length ? refs.map((y) => `
    <tr>
      <td><strong>${esc(y.tn)}</strong><br><small class="muted">${esc([y.place, y.system].filter(Boolean).join(' · '))}</small></td>
      <td class="num"><span class="yield ${y.value > 0 ? 'pos' : y.value < 0 ? 'neg' : ''}">${y.value > 0 ? '+' : ''}${y.value} %</span></td>
      <td class="muted small">${ago(y.at)}</td>
    </tr>`).join('') : `<tr><td colspan="3" class="empty">${g.refinable ? 'Pas de données de rendement' : 'Ne se raffine pas : se vend tel quel'}.</td></tr>`;

  const rawRows = raws.length ? `
    <h3>Rachat du minerai brut</h3>
    <table class="table compact"><tbody>${raws.slice(0, 8).map((p) => `
      <tr><td><strong>${esc(p.name)}</strong><br><small class="muted">${esc([p.place, p.system].filter(Boolean).join(' · '))}</small></td>
      <td class="num">${fmt(p.price)} aUEC/SCU</td><td class="muted small">${ago(p.at)}</td></tr>`).join('')}
    </tbody></table>` : '';

  box.innerHTML = `
    <div class="detail-head">
      <div>
        <h2 class="detail-title">${esc(g.name)}</h2>
        <div class="muted">${g.refinable ? '⚗ Se raffine avant la vente' : '💎 Se vend tel quel'}${g.illegal ? ' · ⚠ illégal par endroits' : ''}${g.volatile ? ' · ⚡ instable en quantum' : ''}</div>
      </div>
      <div class="detail-best"><small>Meilleur prix</small><strong>${fmt(best || bestPrice(g))}</strong><small>aUEC / SCU</small></div>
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
}

function fillSystems() {
  const systems = new Set();
  m.data.terminals.forEach((t) => t.system && systems.add(t.system));
  m.data.yields.forEach((y) => y.system && systems.add(y.system));
  const sel = $('#mining-system');
  sel.innerHTML = `<option value="all">Tous les systèmes</option>` +
    [...systems].sort().map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  sel.value = m.system;
}

async function load(force = false) {
  const root = $('#mining-root');
  root.innerHTML = `<p class="empty">Chargement des données UEX…</p>`;
  try {
    m.data = await fetchData(force);
    m.data._terms = new Map(m.data.terminals.map((t) => [t.id, t]));
    m.ores = buildOres(m.data);
    fillSystems();
    m.loaded = true;
    render();
  } catch (e) {
    console.error(e);
    root.innerHTML = `<p class="empty">Impossible de charger les données UEX (${esc(e.message)}).<br>Réessaie dans un moment.</p>`;
  }
}

// --------------------------------------------------------------- init
export function openMining() {
  if (!m.loaded) load();
}

$('#mining-system').addEventListener('change', (e) => { m.system = e.target.value; render(); });
$('#mining-search').addEventListener('input', (e) => { m.search = e.target.value.trim().toLowerCase(); render(); });
$('#mining-refresh').addEventListener('click', () => load(true));
$('#mining-root').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ore]');
  if (!b) return;
  m.selected = Number(b.dataset.ore);
  render();
  if (window.innerWidth < 900) $('#mining-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
