// Vaisseaux : tout le catalogue du jeu avec les prix en jeu (UEX Corp), la fiche détaillée (Star Citizen Wiki),
// « ＋ Ma flotte » et « En faire un objectif », comme sur le site
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, missing, openModal, closeModal, openGoalDraft, pseudo } from '../lib/store.js';
import { activeFleet, safeUrl, imgSrc } from '../lib/rules.js';
import { loadShips, cachedShips, filterShips, shipFacets, wikiShip, wikiImage } from '../lib/ships.js';
import { fmt, store } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';
import { addShip } from './profile.js';

const PAGE = 48;
const DEF = { q: '', maker: '', role: '', scu: '0', avail: 'all', sort: 'name' };

// ---------------------------------------------------------------- photos de secours (wiki), 3 recherches à la fois
const IMG_KEY = 'ship-wiki-photos-v1';
const photos = store.get(IMG_KEY, {});
const queue = [];
const waiting = new Map();
let active = 0;
let saveTimer = null;
function wikiPhoto(name) {
  if (name in photos) return Promise.resolve(photos[name]);
  if (!waiting.has(name)) waiting.set(name, new Promise((resolve) => { queue.push({ name, resolve }); pump(); }));
  return waiting.get(name);
}
function pump() {
  while (active < 3 && queue.length) {
    const { name, resolve } = queue.shift();
    active++;
    wikiImage(name).then((u) => {
      waiting.delete(name);
      if (u === null) { resolve(''); return; } // wiki injoignable : on réessaiera plus tard
      photos[name] = safeUrl(u);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => store.set(IMG_KEY, photos), 800);
      resolve(photos[name]);
    }).finally(() => { active--; pump(); });
  }
}
/** photo UEX, sinon celle du wiki, sinon une fusée */
function ShipPhoto({ s }) {
  const init = () => { const u = safeUrl(s.photo); return u ? { src: u, stage: 'uex' } : { src: photos[s.name] || '', stage: 'wiki' }; };
  const [p, setP] = useState(init);
  useEffect(() => { setP(init()); }, [s.id]);
  useEffect(() => {
    if (p.src || p.stage === 'none' || !navigator.onLine) return undefined;
    let alive = true;
    wikiPhoto(s.name).then((u) => { if (alive) setP(u ? { src: u, stage: 'wiki' } : { src: '', stage: 'none' }); });
    return () => { alive = false; };
  }, [s.id, p.src, p.stage]);
  const onError = () => setP((o) => (o.stage === 'uex' ? { src: photos[s.name] || '', stage: 'wiki' } : { src: '', stage: 'none' }));
  return p.src ? html`<img src=${imgSrc(p.src)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${onError} />` : html`<span class="sh-rocket">🚀</span>`;
}

const myCount = (id) => activeFleet().filter((r) => r.ship_id === id && r.owner_id === user.value?.id).length;
const orgOwners = (id) => activeFleet().filter((r) => r.ship_id === id);

async function toFleet(s, e) {
  e?.stopPropagation();
  if (missing.value.fleet) return;
  await addShip(s);
}
function toGoal(s, e) {
  e?.stopPropagation();
  closeModal();
  openGoalDraft({ kind: 'ship', ship: s, mode: !s.price && s.rent ? 'rent' : 'buy' });
}

function ShipCard({ s }) {
  const mine = myCount(s.id);
  const org = orgOwners(s.id).length;
  const open = () => openSheet(s);
  return html`<article class="sh-card" tabindex="0" role="button" aria-label=${`Fiche du ${s.full}`} onClick=${open} onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
    <div class="sh-media">
      <${ShipPhoto} s=${s} />
      ${s.concept ? html`<span class="sh-concept">Concept</span>` : null}
      <button type="button" class=${`sh-fleet ${mine ? 'owned' : ''}`} title="Ajouter à ma flotte" onClick=${(e) => toFleet(s, e)}>${mine ? `✓ ×${mine} · ＋` : '＋ Ma flotte'}</button>
    </div>
    <div class="sh-body">
      <span class="fl-maker">${s.maker}</span>
      <span class="fl-name">${s.name}</span>
      <div class="fl-roles">${s.roles.slice(0, 3).map((r) => html`<span key=${r} class="chip">${r}</span>`)}</div>
      <span class="muted small">📦 ${s.scu ? `${fmt(s.scu)} SCU` : 'pas de soute'}${s.crew ? ` · 👥 ${s.crew}` : ''}</span>
      <div class="sh-prices">
        <div><span class="muted small">Achat</span>${s.price ? html`<b>${fmt(s.price)} <small>aUEC</small></b>${s.where ? html`<small class="muted sh-where">${s.where}${s.shops > 1 ? ` · +${s.shops - 1}` : ''}</small>` : null}` : html`<small class="muted">pas en vente en jeu</small>`}</div>
        <div><span class="muted small">Location</span>${s.rent ? html`<b>${fmt(s.rent)} <small>/ jour</small></b>${s.rentWhere ? html`<small class="muted sh-where">${s.rentWhere}</small>` : null}` : html`<small class="muted">pas en location</small>`}</div>
      </div>
      ${org ? html`<span class="sh-org">🏛 ${org} dans la flotte de l'orga</span>` : null}
      ${s.price || s.rent ? html`<button type="button" class="btn btn-sm btn-ghost sh-goal" onClick=${(e) => toGoal(s, e)}>🎯 En faire un objectif</button>` : null}
    </div>
  </article>`;
}

// ---------------------------------------------------------------- fiche détaillée
const tr = (o) => (o && typeof o === 'object' ? o.fr_FR || o.en_EN || Object.values(o)[0] || '' : o || '');
const STATUS_FR = { 'flight-ready': 'Jouable en jeu', 'in-concept': 'Concept', 'in-production': 'En production' };
const SIZE_FR = { Vehicle: 'Véhicule', Snub: 'Très petit', Small: 'Petit', Medium: 'Moyen', Large: 'Grand', Capital: 'Capital' };
const m1 = (x) => Number(x).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
function openSheet(s) {
  openModal({ title: s.full, wide: true, body: () => html`<${ShipSheet} s=${s} />` });
}
function ShipSheet({ s }) {
  const [v, setV] = useState(undefined); // undefined = en cours, null = indisponible
  useEffect(() => { let alive = true; wikiShip(s.name).then((x) => { if (alive) setV(x); }); return () => { alive = false; }; }, [s.name]);
  const spec = [];
  const add = (label, val) => { if (val !== undefined && val !== null && val !== '' && val !== 0 && val !== '0') spec.push([label, val]); };
  add('Fabricant', s.maker);
  add('Rôles', s.roles.join(', '));
  if (v) {
    add('Rôle précis', tr(v.foci?.[0]) || v.role || '');
    add('Taille', SIZE_FR[tr(v.size)] || tr(v.size));
    add('Statut', STATUS_FR[tr(v.production_status)] || tr(v.production_status));
    add('Équipage', v.crew ? (v.crew.max && v.crew.max !== v.crew.min ? `${v.crew.min} à ${v.crew.max}` : v.crew.min) : '');
    add('Dimensions', v.sizes?.length ? `${m1(v.sizes.length)} × ${m1(v.sizes.beam)} × ${m1(v.sizes.height)} m` : '');
    add('Masse', v.mass_total || v.mass ? `${fmt(Math.round((v.mass_total || v.mass) / 1000))} t` : '');
    add('Vitesse', v.speed?.scm ? `${fmt(v.speed.scm)} m/s (max ${fmt(v.speed.max)} m/s)` : '');
    add('Coque', v.health ? `${fmt(v.health)} PV` : '');
    add('Bouclier', v.shield?.hp ? `${fmt(v.shield.hp)} PV` : '');
    add('Saut quantique', v.quantum?.quantum_speed ? `${fmt(Math.round(v.quantum.quantum_speed / 1000))} km/s` : '');
    add('Minerai', v.ore_capacity ? `${fmt(v.ore_capacity)} SCU` : '');
    add('Prix en boutique RSI', v.msrp ? `${fmt(v.msrp)} $` : '');
  }
  add('Cargo', s.scu ? `${fmt(s.scu)} SCU` : (v?.cargo_capacity ? `${fmt(v.cargo_capacity)} SCU` : 'pas de soute'));
  const shops = (v?.uex_prices?.purchase || []).filter((x) => Number(x.price_buy) > 0).sort((a, b) => a.price_buy - b.price_buy).slice(0, 6);
  const desc = tr(v?.game_description) || tr(v?.description);
  const owners = [...new Set(orgOwners(s.id).map((r) => r.owner_id))];
  const wiki = safeUrl(v?.web_url);
  return html`<div class="sh-sheet">
    <div class="sh-sheet-img"><${ShipPhoto} s=${s} />${s.concept ? html`<span class="sh-concept">Concept</span>` : null}</div>
    <div class="fl-roles">${s.roles.map((r) => html`<span key=${r} class="chip">${r}</span>`)}</div>
    ${desc ? html`<p class="sh-desc">${desc}</p>` : html`<p class="muted small">${v === undefined ? 'Chargement de la description…' : 'Pas de description disponible.'}</p>`}
    <dl class="sh-specs">${spec.map(([k, val]) => html`<div key=${k}><dt>${k}</dt><dd>${val}</dd></div>`)}</dl>
    <h3 class="sub-h">Prix en jeu</h3>
    <div class="sh-prices big">
      <div><span class="muted small">Achat</span>${s.price ? html`<b>${fmt(s.price)} <small>aUEC</small></b><small class="muted">${s.where || ''}</small>` : html`<small class="muted">pas en vente en jeu</small>`}</div>
      <div><span class="muted small">Location</span>${s.rent ? html`<b>${fmt(s.rent)} <small>/ jour</small></b><small class="muted">${s.rentWhere || ''}</small>` : html`<small class="muted">pas en location</small>`}</div>
    </div>
    ${shops.length > 1 ? html`<ul class="kv-list sh-shops">${shops.map((x, i) => html`<li key=${i}><span>${x.terminal_name || x.terminal || x.city_name || x.space_station_name || 'Terminal'}</span><b>${fmt(x.price_buy)} aUEC</b></li>`)}</ul>` : null}
    ${owners.length ? html`<p class="sh-org">🏛 Dans la flotte de : ${owners.map((id) => pseudo(id)).join(', ')}</p>` : null}
    <div class="modal-actions">
      ${wiki ? html`<button type="button" class="btn btn-ghost btn-sm" onClick=${() => window.open(wiki, '_blank')}><${Icon} name="external" size=${14} /> Fiche complète (wiki)</button>` : null}
      <button type="button" class="btn btn-sm" onClick=${() => toFleet(s)}>＋ Ma flotte</button>
      ${s.price || s.rent ? html`<button type="button" class="btn btn-sm btn-primary" onClick=${() => toGoal(s)}>🎯 En faire un objectif</button>` : null}
    </div>
  </div>`;
}

// ---------------------------------------------------------------- page
export function Ships() {
  const [ships, setShips] = useState(() => cachedShips());
  const [err, setErr] = useState('');
  const [f, setF] = useState(() => ({ ...DEF, ...store.get('ships-filters', {}), q: '' }));
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    let alive = true;
    loadShips().then((x) => { if (alive) { setShips(x); setErr(''); } }).catch((e) => { if (alive && !cachedShips()) setErr(e.message || String(e)); });
    return () => { alive = false; };
  }, []);
  const set = (patch) => { setShown(PAGE); setF((o) => { const n = { ...o, ...patch }; const { q, ...keep } = n; store.set('ships-filters', keep); return n; }); };
  void data.fleet.value; // la page se met à jour quand la flotte change (« ✓ ×2 », « dans la flotte de l'orga »)
  const head = html`<div class="home-head"><div><h1>Vaisseaux</h1><p class="muted">Tout le catalogue du jeu avec les prix en jeu. Clique sur un vaisseau pour sa fiche ; ajoute-le à ta flotte ou fais-en un objectif.</p></div></div>`;
  if (!ships) {
    return html`<div class="page ships">${head}<${Panel}><${Empty}>${err ? `Impossible de charger la liste des vaisseaux (${err}).` : 'Chargement des vaisseaux…'}<//><//></div>`;
  }
  const { makers, roles } = shipFacets(ships);
  let list = filterShips(ships, { q: f.q, maker: f.maker, role: f.role, scu: f.scu, sort: f.sort, mode: 'buy' });
  if (f.avail === 'buy') list = list.filter((s) => s.price);
  if (f.avail === 'rent') list = list.filter((s) => s.rent);
  if (f.avail === 'owned') { const ids = new Set(activeFleet().map((r) => r.ship_id)); list = list.filter((s) => ids.has(s.id)); }
  if (f.avail === 'concept') list = list.filter((s) => s.concept);
  return html`<div class="page ships">
    ${head}
    <${Panel} title="Tous les vaisseaux" aside=${`${fmt(list.length)} vaisseau${list.length > 1 ? 'x' : ''}`}>
      <div class="sh-tools">
        <input type="search" placeholder="Rechercher un vaisseau (ex : Cutlass, Prospector)" value=${f.q} onInput=${(e) => set({ q: e.currentTarget.value })} aria-label="Rechercher un vaisseau" />
        <select value=${f.maker} onChange=${(e) => set({ maker: e.currentTarget.value })} aria-label="Fabricant"><option value="">Tous les fabricants</option>${makers.map((x) => html`<option key=${x} value=${x}>${x}</option>`)}</select>
        <select value=${f.role} onChange=${(e) => set({ role: e.currentTarget.value })} aria-label="Rôle"><option value="">Tous les rôles</option>${roles.map((x) => html`<option key=${x} value=${x}>${x}</option>`)}</select>
        <select value=${f.scu} onChange=${(e) => set({ scu: e.currentTarget.value })} aria-label="Taille du cargo">
          <option value="0">Cargo : toutes tailles</option><option value="1">Avec soute</option><option value="1-31">Petit (1 à 31 SCU)</option>
          <option value="32-99">Moyen (32 à 99 SCU)</option><option value="100-399">Grand (100 à 399 SCU)</option><option value="400">Très grand (400 SCU et +)</option>
        </select>
        <select value=${f.avail} onChange=${(e) => set({ avail: e.currentTarget.value })} aria-label="Disponibilité">
          <option value="all">Tous les vaisseaux</option><option value="buy">Achetables en jeu</option><option value="rent">Louables en jeu</option>
          <option value="owned">Dans la flotte de l'orga</option><option value="concept">Concepts (pas encore en jeu)</option>
        </select>
        <select value=${f.sort} onChange=${(e) => set({ sort: e.currentTarget.value })} aria-label="Trier">
          <option value="name">Nom (A → Z)</option><option value="price-asc">Prix d'achat croissant</option><option value="price-desc">Prix d'achat décroissant</option>
          <option value="rent-asc">Location la moins chère</option><option value="scu-desc">Cargo : le plus grand</option><option value="scu-asc">Cargo : le plus petit</option>
        </select>
      </div>
      ${list.length ? html`<div class="sh-grid">${list.slice(0, shown).map((s) => html`<${ShipCard} key=${s.id} s=${s} />`)}</div>`
        : html`<${Empty}>Aucun vaisseau ne correspond à ces filtres.<//>`}
      ${list.length > shown ? html`<p class="center"><button type="button" class="btn btn-ghost btn-sm" onClick=${() => setShown(shown + PAGE)}>Afficher plus (${fmt(list.length - shown)} restants)</button></p>` : null}
      <p class="muted small">Prix en jeu : données UEX Corp (envoyées par les joueurs). Fiches : Star Citizen Wiki.</p>
    <//>
  </div>`;
}
