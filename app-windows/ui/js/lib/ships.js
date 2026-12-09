// Catalogue des vaisseaux (données publiques UEX Corp, sans clé), comme sur le site
// vehicles + vehicles_purchases_prices_all + vehicles_rentals_prices_all, gardé 12 h sur le PC
const UEX = 'https://api.uexcorp.uk/2.0';
const WIKI = 'https://api.star-citizen.wiki/api/vehicles';
const CACHE_KEY = 'uex-ships-cache-v2';
const CACHE_TTL = 12 * 60 * 60 * 1000;
// location : prix UEX = 1 jour ; remise en jeu de 10 % sur 3 jours et 25 % sur 7 jours
export const RENT_DAYS = [
  { days: 1, label: '1 jour', factor: 1 },
  { days: 3, label: '3 jours', factor: 3 * 0.9 },
  { days: 7, label: '1 semaine', factor: 7 * 0.75 },
];
const ROLES = {
  is_cargo: 'Cargo', is_mining: 'Minage', is_salvage: 'Salvage', is_military: 'Combat', is_bomber: 'Bombardier', is_interdiction: 'Interdiction',
  is_stealth: 'Furtif', is_boarding: 'Abordage', is_emp: 'EMP', is_exploration: 'Exploration', is_scanning: 'Scan', is_science: 'Science',
  is_research: 'Science', is_datarunner: 'Data', is_passenger: 'Passagers', is_medical: 'Médical', is_racing: 'Course', is_refinery: 'Raffinerie',
  is_refuel: 'Ravitaillement', is_repair: 'Réparation', is_construction: 'Construction', is_carrier: 'Porte-vaisseaux', is_industrial: 'Industriel',
  is_starter: 'Débutant', is_ground_vehicle: 'Véhicule terrestre',
};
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
    if (c && (any || Date.now() - c.at < CACHE_TTL)) return c.ships;
  } catch { /* indisponible */ }
  return null;
}
async function fetchShips() {
  const cached = readCache();
  if (cached) return cached;
  let vehicles;
  let prices;
  let rentals;
  try {
    [vehicles, prices, rentals] = await Promise.all([
      uex('vehicles'), uex('vehicles_purchases_prices_all').catch(() => []), uex('vehicles_rentals_prices_all').catch(() => []),
    ]);
  } catch (e) {
    const old = readCache(true); // hors ligne : le dernier catalogue connu, même ancien
    if (old) return old;
    throw e;
  }
  const group = (rows, field) => {
    const map = new Map();
    for (const p of rows) {
      const price = +p[field];
      if (!(price > 0)) continue;
      const list = map.get(p.id_vehicle) || [];
      list.push({ price, where: p.terminal_name });
      map.set(p.id_vehicle, list);
    }
    return map;
  };
  const byBuy = group(prices, 'price_buy');
  const byRent = group(rentals, 'price_rent');
  const ships = vehicles
    .filter((v) => +v.is_spaceship === 1 || +v.is_ground_vehicle === 1 || (v.is_spaceship == null && v.is_ground_vehicle == null))
    .map((v) => {
      const buy = (byBuy.get(v.id) || []).sort((a, b) => a.price - b.price);
      const rent = (byRent.get(v.id) || []).sort((a, b) => a.price - b.price);
      const roles = [...new Set(Object.entries(ROLES).filter(([k]) => +v[k] === 1).map(([, label]) => label))];
      const maker = v.company_name || '';
      const name = v.name || v.name_full || '';
      return {
        id: v.id, name, full: v.name_full || (maker && !name.startsWith(maker) ? `${maker} ${name}` : name), maker,
        photo: v.url_photo || '', roles: roles.length ? roles : ['Autre'], scu: +v.scu || 0, crew: v.crew || '', concept: +v.is_concept === 1,
        price: buy[0]?.price || null, where: buy[0]?.where || '', shops: buy.length,
        rent: rent[0]?.price || null, rentWhere: rent[0]?.where || '', rentShops: rent.length,
      };
    })
    .sort((a, b) => a.full.localeCompare(b.full, 'fr'));
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), ships })); } catch { /* trop gros */ }
  memo = ships;
  return ships;
}
let shipsPromise = null;
export function loadShips() {
  if (!shipsPromise) shipsPromise = fetchShips().catch((e) => { shipsPromise = null; throw e; });
  return shipsPromise;
}
let memo = null; // catalogue gardé en mémoire (relu une seule fois sur le PC)
export const cachedShips = () => memo || (memo = readCache(true));
export const priceOf = (s, mode) => (mode === 'rent' ? s.rent : s.price);
/** filtre + tri. f = { q, maker, role, min, max, scu, available, sort, mode } */
export function filterShips(ships, f) {
  const q = (f.q || '').trim().toLowerCase();
  const pr = (s) => priceOf(s, f.mode);
  let out = ships.filter((s) => {
    if (q && !`${s.full} ${s.maker}`.toLowerCase().includes(q)) return false;
    if (f.maker && s.maker !== f.maker) return false;
    if (f.role && !s.roles.includes(f.role)) return false;
    if (f.available && !pr(s)) return false;
    if (f.min && (!pr(s) || pr(s) < f.min)) return false;
    if (f.max && (!pr(s) || pr(s) > f.max)) return false;
    if (f.scu && f.scu !== '0') {
      const [lo, hi] = String(f.scu).split('-').map(Number);
      if (s.scu < lo || (hi && s.scu > hi)) return false;
    }
    return true;
  });
  const byPrice = (dir) => (a, b) => {
    if (!pr(a) && !pr(b)) return a.full.localeCompare(b.full, 'fr');
    if (!pr(a)) return 1;
    if (!pr(b)) return -1;
    return dir * (pr(a) - pr(b));
  };
  if (f.sort === 'price-asc') out = out.sort(byPrice(1));
  else if (f.sort === 'price-desc') out = out.sort(byPrice(-1));
  else if (f.sort === 'scu-desc') out = out.sort((a, b) => b.scu - a.scu || a.full.localeCompare(b.full, 'fr'));
  else if (f.sort === 'scu-asc') out = out.sort((a, b) => (a.scu || Infinity) - (b.scu || Infinity) || a.full.localeCompare(b.full, 'fr'));
  else if (f.sort === 'rent-asc') out = out.sort((a, b) => (a.rent || Infinity) - (b.rent || Infinity) || a.full.localeCompare(b.full, 'fr'));
  return out;
}
export function shipFacets(ships) {
  return {
    makers: [...new Set(ships.map((s) => s.maker).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    roles: [...new Set(ships.flatMap((s) => s.roles))].sort((a, b) => a.localeCompare(b, 'fr')),
  };
}
// ---------------------------------------------------------------- fiche Star Citizen Wiki
const wikiFound = new Map(); // nom -> { v: fiche, img: photo } (null si le wiki ne la connaît pas)
/** fiche du wiki ; undefined = wiki injoignable (on réessaiera), null = vaisseau inconnu du wiki */
async function wikiLookup(name) {
  if (wikiFound.has(name)) return wikiFound.get(name);
  try {
    const res = await fetch(`${WIKI}?${new URLSearchParams({ 'filter[name]': name })}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return undefined;
    const list = (await res.json()).data || [];
    const n = name.toLowerCase();
    const low = (x) => String(x.name || '').toLowerCase();
    const exact = list.filter((x) => low(x) === n);
    const close = list.filter((x) => low(x) && low(x) !== n && (n.includes(low(x)) || low(x).includes(n)));
    const pic = (x) => x?.images?.find((i) => i.thumbnail_url || i.original_url);
    // le wiki a parfois plusieurs fiches du même vaisseau : on garde celle qui a une photo
    const v = exact.find(pic) || exact[0] || close.find(pic) || close[0] || list[0] || null;
    const p = pic(exact.find(pic) || close.find(pic));
    const out = { v, img: p ? p.thumbnail_url || p.original_url : '' };
    wikiFound.set(name, out);
    return out;
  } catch { return undefined; }
}
/** fiche détaillée (description, dimensions, vitesse…) ; null si indisponible */
export const wikiShip = async (name) => (await wikiLookup(name))?.v ?? null;
/** photo de secours quand UEX n'en a pas : '' si le wiki n'en a pas, null si le wiki ne répond pas */
export async function wikiImage(name) {
  const r = await wikiLookup(name);
  return r === undefined ? null : r.img;
}
