// Commerce : les meilleures routes achat → revente selon la soute, le capital, le système, le départ et la légalité
// (données publiques UEX Corp, gardées 30 min sur le PC et réutilisées hors ligne), comme sur le site
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { user, me, data, toast, prefillGain } from '../lib/store.js';
import { activeFleet } from '../lib/rules.js';
import { fmt, parseAmount, store, timeAgo } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';

const UEX = 'https://api.uexcorp.uk/2.0';
const CACHE_KEY = 'uex-trade-cache-v1';
const TTL = 30 * 60 * 1000;
const short = (name) => String(name || '').replace(/^(Admin|TDD|Commodity Shop|Trade Terminal)\s*-\s*/i, '');

async function uex(path) {
  const res = await fetch(`${UEX}/${path}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`UEX ${path} : HTTP ${res.status}`);
  const j = await res.json();
  if (j.status !== 'ok') throw new Error(`UEX ${path} : ${j.message || j.status}`);
  return j.data || [];
}
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; } };
async function fetchTrade(force) {
  const cached = readCache();
  if (!force && cached && Date.now() - cached.at < TTL) return cached;
  let commodities;
  let prices;
  try {
    [commodities, prices] = await Promise.all([uex('commodities'), uex('commodities_prices_all')]);
  } catch (e) {
    if (cached) return { ...cached, stale: true }; // hors ligne : derniers prix connus
    throw e;
  }
  let terminals = [];
  try {
    const systems = (await uex('star_systems')).filter((s) => Number(s.is_available_live) === 1).slice(0, 6);
    const lists = await Promise.all(systems.map((s) => uex(`terminals?id_star_system=${s.id}`).catch(() => [])));
    terminals = lists.flat().map((x) => ({ id: x.id, system: x.star_system_name || '', place: x.space_station_name || x.city_name || x.outpost_name || x.moon_name || x.planet_name || '' }));
  } catch { /* sans les systèmes */ }
  const d = {
    at: Date.now(),
    commodities: commodities.map((x) => ({ id: x.id, name: x.name, illegal: +x.is_illegal === 1 })),
    prices: prices.filter((p) => +p.price_buy > 0 || +p.price_sell > 0).map((p) => ({
      c: p.id_commodity, t: p.id_terminal, tn: p.terminal_name, buy: +p.price_buy || 0, sell: +p.price_sell || 0,
      stock: +p.scu_buy || +p.scu_buy_avg || 0, demand: +p.scu_sell || +p.scu_sell_avg || 0, at: p.date_modified,
    })),
    terminals,
  };
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch { /* trop gros */ }
  return d;
}
let model = null; // { d, term, names } partagé entre les visites de la page
let loading = null;
function loadTrade(force = false) {
  if (model && !force) return Promise.resolve(model);
  if (!loading || force) {
    loading = fetchTrade(force).then((d) => {
      model = { d, term: new Map(d.terminals.map((x) => [x.id, x])), names: new Map(d.commodities.map((x) => [x.id, x])) };
      return model;
    }).finally(() => { loading = null; });
  }
  return loading;
}

/** les meilleures routes (2 au plus par marchandise, 40 en tout) */
function computeRoutes(md, { scu, capital, sys, origin, same, illegal }) {
  const sysOf = (id) => md.term.get(id)?.system || '';
  const byC = new Map();
  for (const p of md.d.prices) {
    const o = byC.get(p.c) || { buys: [], sells: [] };
    if (p.buy > 0) o.buys.push(p);
    if (p.sell > 0) o.sells.push(p);
    byC.set(p.c, o);
  }
  const routes = [];
  for (const [cid, o] of byC) {
    const com = md.names.get(cid);
    if (!com || (!illegal && com.illegal) || !o.buys.length || !o.sells.length) continue;
    const local = [];
    for (const b of o.buys) {
      if (origin && b.t !== origin) continue;
      if (sys !== 'all' && sysOf(b.t) && sysOf(b.t) !== sys) continue;
      let best = null;
      for (const s of o.sells) {
        if (s.t === b.t) continue;
        if (sys !== 'all' && sysOf(s.t) && sysOf(s.t) !== sys) continue;
        if (same && sysOf(s.t) !== sysOf(b.t)) continue;
        const margin = s.sell - b.buy;
        if (margin <= 0) continue;
        let qty = scu;
        if (Number.isFinite(capital)) qty = Math.min(qty, Math.floor(capital / b.buy));
        if (b.stock > 0) qty = Math.min(qty, b.stock);
        if (s.demand > 0) qty = Math.min(qty, s.demand);
        if (qty <= 0) continue;
        const profit = qty * margin;
        if (!best || profit > best.profit) best = { key: `${cid}-${b.t}-${s.t}`, name: com.name, illegal: com.illegal, buy: { ...b, price: b.buy }, sell: { ...s, price: s.sell }, margin, qty, profit, cost: qty * b.buy };
      }
      if (best) local.push(best);
    }
    local.sort((a, b) => b.profit - a.profit);
    routes.push(...local.slice(0, 2));
  }
  return routes.sort((a, b) => b.profit - a.profit).slice(0, 40);
}

const DEF = { scu: '46', capital: '', system: 'all', origin: '', same: false, illegal: false };

export function Trade() {
  const [md, setMd] = useState(model);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(!model);
  const [f, setF] = useState(() => {
    const saved = { ...DEF, ...store.get('trade-form', {}) };
    if (!saved.capital && Number(me.value.balance) > 0) saved.capital = fmt(me.value.balance);
    return saved;
  });
  const [applied, setApplied] = useState(f); // soute et capital pris en compte après une courte pause de frappe
  useEffect(() => { const t = setTimeout(() => setApplied(f), 250); return () => clearTimeout(t); }, [f]);
  const load = async (force = false) => {
    setBusy(true);
    try {
      const x = await loadTrade(force);
      setMd(x); setErr('');
      if (force) toast(x.d.stale ? 'UEX ne répond pas : derniers prix connus gardés' : 'Prix rechargés');
    } catch (e) { setErr(e.message || String(e)); }
    setBusy(false);
  };
  useEffect(() => { if (!model) load(); }, []);
  const set = (patch) => setF((o) => { const n = { ...o, ...patch }; store.set('trade-form', n); return n; });
  const myShips = [];
  const seen = new Set();
  for (const r of activeFleet()) if (r.owner_id === user.value?.id && Number(r.scu) > 0 && !seen.has(r.ship_name)) { seen.add(r.ship_name); myShips.push(r); }
  void data.fleet.value;
  const head = html`<div class="home-head">
    <div><h1>Commerce</h1><p class="muted">Les meilleurs trajets achat → revente selon ta soute et ton capital. Prix envoyés par les joueurs sur UEX Corp.</p></div>
    ${md ? html`<button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => load(true)}><${Icon} name="reload" size=${16} /> ${busy ? 'Chargement…' : 'Recharger les prix'}</button>` : null}
  </div>`;
  if (!md) {
    return html`<div class="page trade">${head}<${Panel}>${err ? html`<${Empty}>Impossible de charger les prix UEX Corp (${err}).<//><p class="center"><button type="button" class="btn btn-primary" onClick=${() => load()}>Réessayer</button></p>`
      : html`<${Empty}>Chargement des prix UEX Corp…<//>`}<//></div>`;
  }
  const systems = [...new Set(md.d.terminals.map((x) => x.system).filter(Boolean))].sort();
  const sys = f.system === 'all' || systems.includes(f.system) ? f.system : 'all';
  // points de départ : terminaux qui vendent au moins une marchandise
  const origins = [];
  const oSeen = new Set();
  for (const p of md.d.prices) {
    if (p.buy <= 0 || oSeen.has(p.t)) continue;
    oSeen.add(p.t);
    const system = md.term.get(p.t)?.system || '';
    if (sys === 'all' || !system || system === sys) origins.push({ id: p.t, name: short(p.tn), system });
  }
  origins.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const origin = origins.some((x) => String(x.id) === String(f.origin)) ? Number(f.origin) : null;
  const scu = Math.max(1, parseInt(applied.scu, 10) || 1);
  const capRaw = String(applied.capital || '').trim();
  const capParsed = capRaw ? parseAmount(capRaw) : Infinity;
  const capital = Number.isNaN(capParsed) ? Infinity : capParsed;
  const routes = computeRoutes(md, { scu, capital, sys, origin, same: f.same, illegal: f.illegal });
  const place = (p) => { const x = md.term.get(p.t); return [x?.place, x?.system].filter(Boolean).join(' · '); };
  const old = (p) => p.at && (Date.now() / 1000 - p.at) > 3 * 86400;
  const note = (r) => prefillGain({
    task: `Cargo : ${r.name} ${short(r.buy.tn)} → ${short(r.sell.tn)}`.slice(0, 80), activity: 'Cargo / Commerce', amount: Math.round(r.profit),
    note: `${fmt(r.qty)} SCU · achat ${fmt(r.buy.price)} / vente ${fmt(r.sell.price)} aUEC par SCU`,
  });
  return html`<div class="page trade">
    ${head}
    <${Panel} title="Routes commerciales" aside=${md.d.stale ? `hors ligne : derniers prix connus (${timeAgo(new Date(md.d.at).toISOString())})` : `prix chargés ${timeAgo(new Date(md.d.at).toISOString())}`}>
      <div class="trade-form">
        <label class="f">Soute (SCU)<input type="number" min="1" max="100000" value=${f.scu} onInput=${(e) => set({ scu: e.currentTarget.value })} /></label>
        <label class="f">Vaisseau de ma flotte<select value="" onChange=${(e) => { if (e.currentTarget.value) set({ scu: e.currentTarget.value }); }}>
          <option value="">${myShips.length ? '— choisir —' : 'aucun avec soute'}</option>${myShips.map((r) => html`<option key=${r.id} value=${String(r.scu)}>${r.ship_name} (${fmt(r.scu)} SCU)</option>`)}
        </select></label>
        <label class="f">Capital (aUEC)<input type="text" inputmode="decimal" placeholder="illimité" value=${f.capital} onInput=${(e) => set({ capital: e.currentTarget.value })} /></label>
        <label class="f">Système<select value=${sys} onChange=${(e) => set({ system: e.currentTarget.value, origin: '' })}>
          <option value="all">Tous</option>${systems.map((x) => html`<option key=${x} value=${x}>${x}</option>`)}
        </select></label>
        <label class="f">Départ<select value=${origin ? String(origin) : ''} onChange=${(e) => set({ origin: e.currentTarget.value })}>
          <option value="">N'importe où</option>${origins.map((x) => html`<option key=${x.id} value=${String(x.id)}>${x.name}${x.system ? ` · ${x.system}` : ''}</option>`)}
        </select></label>
        <div class="trade-checks">
          <label class="check"><input type="checkbox" checked=${f.same} onChange=${(e) => set({ same: e.currentTarget.checked })} /> <span>Même système uniquement</span></label>
          <label class="check"><input type="checkbox" checked=${f.illegal} onChange=${(e) => set({ illegal: e.currentTarget.checked })} /> <span>Inclure l'illégal</span></label>
        </div>
      </div>
      <p class="muted small">${fmt(routes.length)} meilleures routes · soute ${fmt(scu)} SCU · capital ${Number.isFinite(capital) ? `${fmt(capital)} aUEC` : 'illimité'}${capRaw && Number.isNaN(capParsed) ? ' (montant illisible, ex : 500k)' : ''}</p>
      ${routes.length ? html`<div class="tbl-wrap"><table class="table mn-tbl trade-tbl">
        <thead><tr><th class="rank">#</th><th>Marchandise</th><th>Acheter à</th><th>Revendre à</th><th class="num">Marge / SCU</th><th class="num">Quantité</th><th class="num">Mise</th><th class="num">Bénéfice</th><th></th></tr></thead>
        <tbody>${routes.map((r, i) => html`<tr key=${r.key}>
          <td class="rank">${i + 1}</td>
          <td><strong>${r.name}</strong>${r.illegal ? html` <span title="Illégal dans certaines juridictions">⚠</span>` : null}</td>
          <td><strong>${short(r.buy.tn)}</strong> <span class="muted">${fmt(r.buy.price)}</span><br /><small class="muted">${place(r.buy)}${r.buy.stock ? ` · stock ${fmt(r.buy.stock)}` : ''}${old(r.buy) ? ' · ⏳ prix ancien' : ''}</small></td>
          <td><strong>${short(r.sell.tn)}</strong> <span class="muted">${fmt(r.sell.price)}</span><br /><small class="muted">${place(r.sell)}${r.sell.demand ? ` · demande ${fmt(r.sell.demand)}` : ''}${old(r.sell) ? ' · ⏳ prix ancien' : ''}</small></td>
          <td class="num">${fmt(r.margin)}</td>
          <td class="num">${fmt(r.qty)} SCU</td>
          <td class="num">${fmt(r.cost)}</td>
          <td class="num strong">${fmt(r.profit)}<br /><small class="good">+${Math.round((r.profit / r.cost) * 100)} %</small></td>
          <td><button type="button" class="ic-btn" title="Noter ce trajet comme tâche" aria-label="Noter ce trajet comme tâche" onClick=${() => note(r)}>📝</button></td>
        </tr>`)}</tbody>
      </table></div>` : html`<${Empty}>Aucune route rentable avec ces critères.<//>`}
    <//>
  </div>`;
}
