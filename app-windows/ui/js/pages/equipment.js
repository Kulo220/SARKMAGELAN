// Équipement : tous les objets du jeu (armures, armes, composants…), avec leur fiche et où les acheter
// Données : api.star-citizen.wiki (catalogue et filtres) et UEX Corp (prix), comme sur le site
import { useState, useEffect, useRef } from 'preact/hooks';
import { html } from '../lib/html.js';
import { openModal } from '../lib/store.js';
import { safeUrl, imgSrc } from '../lib/rules.js';
import { fmt, store } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';

const WIKI = 'https://api.star-citizen.wiki/api';
const UEX = 'https://api.uexcorp.uk/2.0';
const FILTERS_KEY = 'sc-items-filters-v2';
const PAGE_SIZE = 48;

// grandes catégories (regroupent les « types » du wiki)
const GROUPS = [
  { id: 'fps', label: 'Armes', icon: '🔫', test: (v) => /^WeaponPersonal$/.test(v) },
  { id: 'attach', label: 'Accessoires d\'armes', icon: '🔭', test: (v) => /^WeaponAttachment$/.test(v) },
  { id: 'armor', label: 'Armures', icon: '🛡', test: (v) => /^Char_Armor_|^Suit$/.test(v) },
  { id: 'clothing', label: 'Vêtements', icon: '👕', test: (v) => /^Char_Clothing_|^Char_Accessory_|^Char_Head_/.test(v) },
  { id: 'shipw', label: 'Armes de vaisseau', icon: '💥', test: (v) => /^(WeaponGun|WeaponDefensive|Missile|MissileLauncher|Bomb|BombLauncher|Turret|TurretBase|SpaceMine|GroundVehicleMissileLauncher|WeaponMount)$/.test(v) },
  { id: 'comp', label: 'Composants de vaisseau', icon: '⚙', test: (v) => /^(Shield|PowerPlant|Cooler|QuantumDrive|JumpDrive|Radar|LifeSupportGenerator|FuelTank|QuantumFuelTank|FuelIntake|ExternalFuelTank|EMP|QuantumInterdictionGenerator|SelfDestruct|FlightController|Armor|Battery|ManneuverThruster|MainThruster)$/.test(v) },
  { id: 'industry', label: 'Minage et salvage', icon: '⛏', test: (v) => /^(WeaponMining|MiningModifier|Module|SalvageHead|SalvageModifier|SalvageFillerStation|TractorBeam|TowingBeam|ToolArm|UtilityTurret)$/.test(v) },
  { id: 'tools', label: 'Outils et gadgets', icon: '🧰', test: (v) => /^(Gadget|Grenade|MobiGlas|RemovableChip|InventoryContainer)$/.test(v) },
  { id: 'consumable', label: 'Consommables', icon: '💊', test: (v) => /^(Food|Drink|FPS_Consumable|Bottle)$/.test(v) },
  { id: 'paint', label: 'Peintures', icon: '🎨', test: (v) => /^Paints$/.test(v) },
  { id: 'flair', label: 'Décorations', icon: '🖼', test: (v) => /^Flair_/.test(v) },
];
const OTHER = { id: 'other', label: 'Autres', icon: '📦' };
const ALL_GROUP = { id: 'all', label: 'Tout', icon: '🔎' };
const groupOf = (type) => GROUPS.find((g) => g.test(type)) || OTHER;
const RARITY = { Common: 'var(--rar-common)', Uncommon: 'var(--rar-uncommon)', Rare: 'var(--rar-rare)', Epic: 'var(--rar-epic)', Legendary: 'var(--rar-legendary)' };
const GRADE_LABEL = { 1: 'A', 2: 'B', 3: 'C', 4: 'D', A: 'A', B: 'B', C: 'C', D: 'D' };
const FILTERS = [['maker', 'manufacturer', 'Tous fabricants'], ['size', 'size', 'Toutes tailles'], ['grade', 'grade', 'Tous grades'], ['klass', 'class', 'Toutes classes'], ['rarity', 'rarity', 'Toutes raretés'], ['subType', 'sub_type', 'Tous sous-types']];
const PARAM = { maker: 'manufacturer', size: 'size', grade: 'grade', klass: 'class', rarity: 'rarity', subType: 'sub_type' };
const EMPTY_Q = { q: '', type: '', maker: '', size: '', grade: '', klass: '', rarity: '', subType: '' };

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
let filtersMemo = null;
async function loadFilters() {
  if (filtersMemo) return filtersMemo;
  const c = store.get(FILTERS_KEY, null);
  if (c && Date.now() - c.at < 24 * 3600 * 1000 && Array.isArray(c.f?.type)) { filtersMemo = c.f; return c.f; }
  try {
    const raw = await getJson(`${WIKI}/items/filters`);
    const f = raw.filters || raw.data?.filters || raw.data || raw; // { filters: { type: [...], size: [...] } }
    if (!Array.isArray(f?.type)) throw new Error('format des filtres inattendu');
    store.set(FILTERS_KEY, { at: Date.now(), f });
    filtersMemo = f;
    return f;
  } catch (e) {
    if (Array.isArray(c?.f?.type)) { filtersMemo = c.f; return c.f; } // hors ligne : derniers filtres connus
    throw e;
  }
}
const optsOf = (filters, key) => (filters?.[key] || []).filter((o) => o && o.value !== null && o.value !== '' && o.label !== 'Unknown');
function groupTypes(filters, gid) {
  const all = optsOf(filters, 'type');
  return gid === 'other' ? all.filter((o) => !GROUPS.some((g) => g.test(o.value))) : all.filter((o) => GROUPS.find((g) => g.id === gid)?.test(o.value));
}
const pickLang = (d) => {
  if (!d) return '';
  if (typeof d === 'string') return d;
  const k = Object.keys(d);
  return d[k.find((x) => /fr/i.test(x))] || d[k.find((x) => /en/i.test(x))] || d[k[0]] || '';
};
/** description du jeu : sépare la fiche technique (« Clé : valeur ») du texte */
function cleanDesc(raw) {
  const lines = String(raw || '').replace(/__NEWLINE_\d+__/g, ' ').replace(/\\n/g, '\n').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const stats = [];
  const lore = [];
  for (const l of lines) {
    const mm = l.match(/^([^:]{2,40}?)\s*:\s*(.+)$/);
    if (mm && !/[.!?]$/.test(mm[1]) && mm[2].length < 90) stats.push([mm[1], mm[2]]); else lore.push(l);
  }
  return { lore: lore.join('\n'), stats };
}
function slim(i) {
  return {
    desc: cleanDesc(pickLang(i.description)).lore, uuid: i.uuid, name: i.name, type: i.type, typeLabel: i.type_label || i.type,
    subType: i.sub_type_label && i.sub_type_label !== 'Undefined' ? i.sub_type_label : '',
    size: i.size, grade: GRADE_LABEL[i.grade] || i.grade || '', klass: i.class || '', rarity: i.rarity || '',
    maker: i.manufacturer?.name && i.manufacturer.name !== 'Unknown' ? i.manufacturer.name : '',
    thumb: i.images?.[0]?.thumbnail_url || i.images?.[0]?.original_url || '',
    price: Math.min(...((i.uex_prices?.purchase || []).map((p) => +p.price_buy).filter((n) => n > 0)), Infinity),
  };
}
const pages = new Map(); // adresse -> page déjà chargée
function queryUrl(filters, st, page) {
  const p = new URLSearchParams();
  const types = st.type ? [st.type] : (st.q && st.group === 'all' ? [] : groupTypes(filters, st.group).map((o) => o.value));
  if (st.group !== 'all' && types.length) p.set('filter[type]', types.join(','));
  if (st.q) p.set('filter[name]', st.q);
  for (const [k, param] of Object.entries(PARAM)) if (st[k]) p.set(`filter[${param}]`, st[k]);
  p.set('page[size]', PAGE_SIZE);
  p.set('page[number]', page);
  return `${WIKI}/items?${p}`;
}
async function fetchPage(url) {
  if (pages.has(url)) return pages.get(url);
  const json = await getJson(url);
  const out = { items: (json.data || []).map(slim), total: json.meta?.total ?? (json.data || []).length };
  pages.set(url, out);
  return out;
}

function Thumb({ i }) {
  const [broken, setBroken] = useState(false);
  const u = safeUrl(i.thumb);
  return u && !broken ? html`<img src=${imgSrc(u)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${() => setBroken(true)} />` : html`<span>${groupOf(i.type).icon}</span>`;
}
const Rarity = ({ r }) => (RARITY[r] ? html`<span class="chip" style=${`color:${RARITY[r]};border-color:color-mix(in srgb, ${RARITY[r]} 40%, transparent)`}>${r}</span>` : null);

function ItemCard({ i }) {
  return html`<button type="button" class="eq-card" onClick=${() => openItem(i)}>
    <div class="eq-img"><${Thumb} i=${i} />${i.size != null && i.size !== '' ? html`<span class="eq-size" title="Taille">S${i.size}</span>` : null}</div>
    <div class="eq-body">
      <span class="fl-maker">${i.maker || '—'}</span>
      <span class="eq-name">${i.name}</span>
      <div class="fl-roles">
        <span class="chip">${i.typeLabel}</span>
        ${i.subType ? html`<span class="chip">${i.subType}</span>` : null}
        ${(i.grade && i.grade !== 'A') || i.klass ? html`<span class="chip">${i.klass ? `${i.klass} ` : ''}${i.grade ? `Grade ${i.grade}` : ''}</span>` : null}
        <${Rarity} r=${i.rarity} />
      </div>
      ${i.desc ? html`<p class="eq-desc-short">${i.desc}</p>` : null}
      ${Number.isFinite(i.price) ? html`<span class="eq-price">${fmt(i.price)} <small>aUEC</small></span>` : null}
    </div>
  </button>`;
}

// ---------------------------------------------------------------- fiche d'un objet
function openItem(i) { openModal({ title: i.name, wide: true, body: () => html`<${ItemSheet} uuid=${i.uuid} />` }); }
function statsRows(item) {
  const rows = [];
  const dd = item.description_data;
  if (Array.isArray(dd)) dd.forEach((x) => x && (x.name || x.key) && rows.push([x.name || x.key, x.value]));
  else if (dd && typeof dd === 'object') Object.entries(dd).forEach(([k, v]) => rows.push([k, typeof v === 'object' ? JSON.stringify(v) : v]));
  if (item.size != null) rows.push(['Taille', `S${item.size}`]);
  if (item.grade) rows.push(['Grade', GRADE_LABEL[item.grade] || item.grade]);
  if (item.class) rows.push(['Classe', item.class]);
  if (item.mass) rows.push(['Masse', `${fmt(item.mass)} kg`]);
  if (item.dimension?.volume) rows.push(['Volume', `${item.dimension.volume} SCU`]);
  if (item.classification_label) rows.push(['Classification', item.classification_label]);
  return rows;
}
function ItemSheet({ uuid }) {
  const [item, setItem] = useState(undefined); // undefined = chargement, null = erreur
  const [err, setErr] = useState('');
  const [hero, setHero] = useState('');
  const [shops, setShops] = useState(null);
  useEffect(() => {
    let alive = true;
    getJson(`${WIKI}/items/${encodeURIComponent(uuid)}?include=shops`).then((j) => {
      if (!alive) return;
      const it = j.data || j;
      setItem(it);
      setHero(safeUrl(it.images?.[0]?.original_url || it.images?.[0]?.thumbnail_url));
      // prix : UEX (par uuid), sinon les magasins du wiki
      getJson(`${UEX}/items_prices?uuid=${encodeURIComponent(uuid)}`).then((p) => (p.data || []).map((x) => ({
        where: x.terminal_name, buy: +x.price_buy || 0, sell: +x.price_sell || 0,
        place: [x.space_station_name || x.city_name || x.outpost_name || x.poi_name || x.moon_name || x.planet_name, x.star_system_name].filter(Boolean).join(' · '),
      })).filter((r) => r.buy || r.sell)).catch(() => []).then((rows) => {
        let list = rows;
        if (!list.length && Array.isArray(it.shops)) list = it.shops.map((s) => ({ where: s.name || s.shop_name, place: s.position || s.location || '', buy: +(s.items?.[0]?.price_calculated || s.price || s.base_price || 0), sell: 0 })).filter((r) => r.where);
        list.sort((a, b) => (a.buy || Infinity) - (b.buy || Infinity));
        if (alive) setShops(list);
      });
    }).catch((e) => { if (alive) { setItem(null); setErr(e.message || String(e)); } });
    return () => { alive = false; };
  }, [uuid]);
  if (item === undefined) return html`<p class="muted">Chargement de la fiche…</p>`;
  if (!item) return html`<p class="muted">Fiche indisponible (${err}).</p>`;
  const gallery = (item.images || []).slice(0, 6).map((x) => safeUrl(x.thumbnail_url)).filter(Boolean);
  const cd = cleanDesc(pickLang(item.description));
  const hasData = Array.isArray(item.description_data) ? item.description_data.length : item.description_data && Object.keys(item.description_data).length;
  const rows = statsRows(item);
  const wiki = safeUrl(item.web_url) || 'https://starcitizen.tools';
  return html`<div class="eq-sheet">
    <div class="eq-sheet-head">
      ${hero ? html`<img class="eq-hero" src=${imgSrc(hero)} alt="" referrerpolicy="no-referrer" />` : null}
      <div>
        <span class="fl-maker">${item.manufacturer?.name || ''}</span>
        <div class="fl-roles">
          <span class="chip">${item.type_label || item.type}</span>
          ${item.sub_type_label && item.sub_type_label !== 'Undefined' ? html`<span class="chip">${item.sub_type_label}</span>` : null}
          <${Rarity} r=${item.rarity} />
        </div>
        ${gallery.length > 1 ? html`<div class="eq-gallery">${gallery.map((u) => html`<button key=${u} type="button" onClick=${() => setHero(u)} aria-label="Voir cette image"><img src=${imgSrc(u)} alt="" loading="lazy" referrerpolicy="no-referrer" /></button>`)}</div>` : null}
      </div>
    </div>
    <h3 class="sub-h">Description</h3>
    ${cd.lore ? html`<p class="eq-desc">${cd.lore}</p>` : html`<p class="muted small">Le jeu ne donne pas de description pour cet objet.</p>`}
    ${!hasData && cd.stats.length ? html`<dl class="sh-specs">${cd.stats.map(([k, v]) => html`<div key=${k}><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : null}
    <div class="eq-cols">
      <div><h3 class="sub-h">Caractéristiques</h3>${rows.length ? html`<dl class="sh-specs one">${rows.map(([k, v], n) => html`<div key=${n}><dt>${k}</dt><dd>${String(v)}</dd></div>`)}</dl>` : html`<p class="muted small">Pas de caractéristiques détaillées.</p>`}</div>
      <div><h3 class="sub-h">Où l'acheter</h3>
        ${shops === null ? html`<p class="muted small">Recherche des prix…</p>`
          : shops.length ? html`<div class="tbl-wrap"><table class="table mn-tbl"><thead><tr><th>Magasin</th><th class="num">Achat</th><th class="num">Revente</th></tr></thead>
            <tbody>${shops.slice(0, 20).map((r, n) => html`<tr key=${n}><td><strong>${r.where}</strong>${n === 0 && r.buy ? html` <span class="best-tag">Moins cher</span>` : null}${r.place ? html`<br /><small class="muted">${r.place}</small>` : null}</td>
              <td class="num">${r.buy ? fmt(r.buy) : '—'}</td><td class="num">${r.sell ? fmt(r.sell) : '—'}</td></tr>`)}</tbody></table></div>`
          : html`<p class="muted small">Aucun magasin connu : objet à looter, de récompense, ou pas encore relevé sur UEX.</p>`}
      </div>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-ghost btn-sm" onClick=${() => window.open(wiki, '_blank')}><${Icon} name="external" size=${14} /> Star Citizen Wiki</button>
    </div>
    <p class="muted small">Sources : Star Citizen Wiki · prix UEX Corp${item.version ? ` · version ${item.version}` : ''}</p>
  </div>`;
}

// ---------------------------------------------------------------- page
export function Equipment() {
  const [filters, setFilters] = useState(filtersMemo);
  const [err, setErr] = useState('');
  const [st, setSt] = useState(() => ({ group: 'fps', ...EMPTY_Q, ...store.get('equip-filters', {}) }));
  const [qText, setQText] = useState(st.q);
  const [res, setRes] = useState({ items: [], total: 0, page: 1, loading: true, error: '' });
  const req = useRef(0);
  useEffect(() => { if (!filters) loadFilters().then(setFilters).catch((e) => setErr(e.message || String(e))); }, []);
  useEffect(() => { const t = setTimeout(() => { if (qText.trim() !== st.q) set({ q: qText.trim() }); }, 400); return () => clearTimeout(t); }, [qText]);
  const set = (patch) => setSt((o) => { const n = { ...o, ...patch }; store.set('equip-filters', n); return n; });
  const run = async (page, append) => {
    if (!filters) return;
    const id = ++req.current;
    setRes((o) => ({ ...o, loading: true, error: '', ...(append ? {} : { items: [], page: 1 }) }));
    try {
      const r = await fetchPage(queryUrl(filters, st, page));
      if (id !== req.current) return;
      setRes((o) => ({ items: append ? o.items.concat(r.items) : r.items, total: r.total, page, loading: false, error: '' }));
    } catch (e) {
      if (id === req.current) setRes((o) => ({ ...o, loading: false, error: e.message || String(e) }));
    }
  };
  useEffect(() => { run(1, false); }, [filters, st]);
  const head = html`<div class="home-head"><div><h1>Équipement</h1><p class="muted">Armures, armes, composants et améliorations de vaisseau… Fiches du Star Citizen Wiki, prix UEX Corp.</p></div></div>`;
  if (!filters) {
    return html`<div class="page equipment">${head}<${Panel}><${Empty}>${err ? `Impossible de charger le catalogue (${err}). Vérifie ta connexion.` : 'Chargement du catalogue…'}<//><//></div>`;
  }
  const counts = new Map();
  for (const o of optsOf(filters, 'type')) { const g = groupOf(o.value).id; counts.set(g, (counts.get(g) || 0) + (o.count || 0)); }
  const types = st.group === 'all' ? [] : groupTypes(filters, st.group).sort((a, b) => (b.count || 0) - (a.count || 0));
  const any = Object.keys(EMPTY_Q).some((k) => st[k]);
  return html`<div class="page equipment">
    ${head}
    <${Panel} title="Équipement du jeu" aside=${res.loading && !res.items.length ? 'Recherche…' : `${fmt(res.total)} objet${res.total > 1 ? 's' : ''}`}>
      <div class="eq-groups" role="tablist" aria-label="Catégories">${[...GROUPS, OTHER, ALL_GROUP].map((g) => html`<button key=${g.id} type="button" role="tab" aria-selected=${st.group === g.id} class=${`eq-group ${st.group === g.id ? 'on' : ''}`} onClick=${() => set({ group: g.id, type: '' })}>
        <span class="eq-gicon">${g.icon}</span><span>${g.label}</span>${counts.get(g.id) ? html`<small>${fmt(counts.get(g.id))}</small>` : null}
      </button>`)}</div>
      <div class="eq-tools">
        <input type="search" placeholder="Nom de l'objet (ex : Arrowhead, FS-9, Morozov, Bulwark…)" value=${qText} onInput=${(e) => setQText(e.currentTarget.value)} aria-label="Nom de l'objet" />
        ${FILTERS.map(([k, key, first]) => html`<select key=${k} value=${st[k]} onChange=${(e) => set({ [k]: e.currentTarget.value })} aria-label=${first}>
          <option value="">${first}</option>${optsOf(filters, key).map((o) => html`<option key=${o.value} value=${String(o.value)}>${k === 'size' ? `Taille ${o.label}` : k === 'grade' ? `Grade ${GRADE_LABEL[o.label] || o.label}` : o.label}${o.count ? ` (${fmt(o.count)})` : ''}</option>`)}
        </select>`)}
        <button type="button" class="btn btn-ghost btn-sm" disabled=${!any} onClick=${() => { setQText(''); set({ ...EMPTY_Q }); }}>Réinitialiser</button>
      </div>
      ${types.length > 1 ? html`<div class="fl-chips" role="group" aria-label="Types">
        <button type="button" class=${`pick ${!st.type ? 'on' : ''}`} aria-pressed=${!st.type} onClick=${() => set({ type: '' })}>Tous <b>${fmt(types.reduce((t, o) => t + (o.count || 0), 0))}</b></button>
        ${types.map((o) => html`<button key=${o.value} type="button" class=${`pick ${st.type === o.value ? 'on' : ''}`} aria-pressed=${st.type === o.value} onClick=${() => set({ type: o.value })}>${o.label} <b>${fmt(o.count || 0)}</b></button>`)}
      </div>` : null}
      ${res.error ? html`<${Empty}>Impossible de charger les objets (${res.error}). Réessaie dans un moment.<//>`
        : res.items.length ? html`<div class="eq-grid">${res.items.map((i) => html`<${ItemCard} key=${i.uuid} i=${i} />`)}</div>`
        : html`<${Empty}>${res.loading ? 'Chargement…' : 'Aucun objet ne correspond à ces critères.'}<//>`}
      ${res.items.length && res.items.length < res.total ? html`<p class="center"><button type="button" class="btn btn-ghost btn-sm" disabled=${res.loading} onClick=${() => run(res.page + 1, true)}>${res.loading ? 'Chargement…' : 'Afficher plus'}</button></p>` : null}
    <//>
  </div>`;
}
