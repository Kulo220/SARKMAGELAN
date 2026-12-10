// Règles de l'orga, identiques à celles du site : périodes, objectifs, grades, flotte, locations.
// Les fonctions lisent les signaux : appelées dans un composant, l'affichage suit les changements.
import { data, user, pseudo } from './store.js';
import { localDate, daysAgo, specById, levelFor, fmt, fmtPct } from './util.js';

const uid = () => user.value?.id;
export const sum = (arr) => arr.reduce((s, g) => s + Number(g.amount), 0);
export function totalsByPlayer(gains) {
  const map = new Map();
  for (const g of gains) map.set(g.player_id, (map.get(g.player_id) || 0) + Number(g.amount));
  return [...map.entries()].map(([id, total]) => ({ id, total })).sort((a, b) => b.total - a.total);
}

// ---------------------------------------------------------------- périodes et saison (wipe)
export const currentSeason = () => data.seasons.value.filter((x) => !x.ended_at).sort((a, b) => b.started_at.localeCompare(a.started_at))[0] || null;
export const currentSeasonStart = () => (currentSeason() ? localDate(new Date(currentSeason().started_at)) : '0000-00-00');
/** gains rapportés au groupe (hors gains personnels) */
export const groupGains = () => data.gains.value.filter((g) => !g.personal);
export const PERIODS = [
  { id: 'today', label: 'Jour' },
  { id: 'week', label: '7 jours' },
  { id: 'month', label: 'Mois' },
  { id: 'all', label: 'Saison', title: 'Depuis le début de la saison (dernier wipe)' },
];
export function periodStart(period) {
  const today = localDate();
  return { today, week: daysAgo(6), month: `${today.slice(0, 8)}01`, all: currentSeasonStart() }[period] || today;
}
export function gainsForPeriod(period, { withPersonal = false } = {}) {
  const today = localDate();
  const start = periodStart(period);
  return (withPersonal ? data.gains.value : groupGains()).filter((g) => g.earned_on >= start && g.earned_on <= today);
}

// ---------------------------------------------------------------- objectifs
export const goalById = (id) => data.goals.value.find((g) => g.id === id);
export const isCount = (goal) => goal?.kind === 'missions';
export const isOwner = (goal) => goal?.created_by === uid();
/** objectif personnel d'un autre joueur : pas de contribution directe, seulement un don */
export const lockedFor = (goal) => !!goal?.personal && !isOwner(goal);

/** tâches qui alimentent un objectif (salvage : automatique par activité et date) */
export function goalGains(goal) {
  const gains = data.gains.value;
  if (goal.kind === 'salvage') {
    const since = goal.details?.since || (goal.created_at || '').slice(0, 10);
    return gains.filter((g) => g.goal_id === goal.id || (g.activity === 'Salvage' && g.earned_on >= since
      && (!goal.personal || g.player_id === goal.created_by)));
  }
  return gains.filter((g) => g.goal_id === goal.id);
}
export function goalProgress(goal) {
  const gains = goalGains(goal);
  if (isCount(goal)) {
    const parts = gains.map((g) => ({ player_id: g.player_id, amount: Math.max(1, Number(g.missions) || 1) }));
    const collected = sum(parts);
    return { collected, pct: Math.min(100, (collected / goal.target) * 100), contributors: totalsByPlayer(parts), pending: [], pendingTotal: 0 };
  }
  const contribs = data.contribs.value.filter((c) => c.goal_id === goal.id);
  const confirmed = contribs.filter((c) => c.status === 'confirmed');
  const pending = contribs.filter((c) => c.status === 'pending');
  // cagnotte de l'orga affectée par vote : part du compte de l'orga + part de chaque joueur
  const allocParts = goal.personal ? [] : data.allocations.value.filter((a) => a.goal_id === goal.id && a.status === 'approved').flatMap((a) => {
    const d = a.details || {};
    const list = (d.from_pledges || []).map((x) => ({ player_id: x.player, amount: Number(x.amount) }));
    const org = d.from_cash != null ? Number(d.from_cash) : Number(a.amount) - list.reduce((t, x) => t + x.amount, 0);
    return org > 0 ? [{ player_id: '__org', amount: org }, ...list] : list;
  });
  const parts = [...gains, ...confirmed.map((c) => ({ player_id: c.from_id, amount: c.amount })), ...allocParts];
  const collected = sum(parts);
  return { collected, pct: Math.min(100, (collected / goal.target) * 100), contributors: totalsByPlayer(parts), pending, pendingTotal: sum(pending) };
}

/** activité correspondant à un objectif (ex : « 12 missions de cargo » → Cargo / Commerce) */
export function activityForGoal(g) {
  if (!g) return null;
  if (g.kind === 'mining') return 'Minage';
  if (g.kind === 'salvage') return 'Salvage';
  if (g.kind !== 'missions') return null;
  const t = String(g.details?.mission_type || g.title || '').toLowerCase();
  if (/cargo|livraison|colis|transport|commerce/.test(t)) return 'Cargo / Commerce';
  if (/prime|mercenaire|bounty/.test(t)) return 'Primes';
  if (/salvage|récup/.test(t)) return 'Salvage';
  if (/minage|mining/.test(t)) return 'Minage';
  return 'Missions';
}
/** un objectif de missions / minage impose l'activité (les grades montent dans le bon secteur) */
export const forcedActivity = (g) => (g && !['ship', 'money'].includes(g.kind) ? activityForGoal(g) : null);

/** choix « Pour qui ? » du formulaire de gain (mêmes groupes que sur le site) */
export function gainTargets() {
  const goals = data.goals.value;
  const open = goals.filter((g) => !g.completed && g.kind !== 'salvage');
  return {
    minePerso: open.filter((g) => g.personal && isOwner(g)),
    group: open.filter((g) => !g.personal),
    othersPerso: open.filter((g) => g.personal && !isOwner(g) && !isCount(g)),
  };
}

/** dons reçus sur mes objectifs perso, à confirmer */
export function myPendingDonations() {
  const mine = new Set(data.goals.value.filter((g) => g.personal && isOwner(g)).map((g) => g.id));
  return data.contribs.value.filter((c) => c.status === 'pending' && mine.has(c.goal_id))
    .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
}

// ---------------------------------------------------------------- grades
export const earnedIn = (playerId, specId) => data.gains.value.filter((g) => g.player_id === playerId && g.activity === specId).reduce((t, g) => t + Number(g.amount), 0);
export function gradeOf(playerId, specId) {
  const spec = specById(specId);
  if (!spec) return null;
  return { spec, ...levelFor(earnedIn(playerId, specId)) };
}
export const mainGrade = (playerId) => gradeOf(playerId, data.profiles.value.find((p) => p.id === playerId)?.specialty);

// ---------------------------------------------------------------- flotte et locations
export const rentalOver = (r) => !!r.rental_end && new Date(r.rental_end) <= new Date();
export const activeFleet = () => data.fleet.value.filter((r) => !rentalOver(r));
export const fleetEarned = (id) => data.gains.value.filter((g) => g.fleet_id === id).reduce((t, g) => t + Number(g.amount), 0);
export function roiOf(r) {
  const earned = fleetEarned(r.id);
  const price = Number(r.price) || 0;
  return { earned, price, pct: price ? (earned / price) * 100 : null, tasks: data.gains.value.filter((g) => g.fleet_id === r.id).length };
}
/** « 64 % rentabilisé », puis « bénéfice de 120 000 aUEC » une fois le prix payé remboursé */
export const roiText = (earned, price) => (earned >= price ? `bénéfice de ${fmt(earned - price)} aUEC` : `${fmtPct((earned / price) * 100)} rentabilisé`);
/** location entre membres en cours sur un vaisseau de la flotte */
export const activeRentalOf = (fleetId) => data.rentals.value.find((r) => r.fleet_id === fleetId && r.status === 'active' && new Date(r.ends_at) > new Date());
export function timeLeft(iso) {
  const ms = new Date(iso) - new Date();
  if (ms <= 0) return 'terminée';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d ? `${d} j ${h} h` : h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m % 60} min`;
}
export const fleetKey = (r) => (r.ship_id ? `id:${r.ship_id}` : `n:${String(r.ship_name).toLowerCase()}`);
/** flotte regroupée par modèle de vaisseau (nombre, propriétaires, locations) */
export function fleetModels(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = fleetKey(r);
    if (!map.has(key)) map.set(key, { key, name: r.ship_name, maker: r.maker || '', image: r.image_url, roles: r.roles || [], scu: Number(r.scu) || 0, owners: new Map(), count: 0, rentals: [], rows: [] });
    const m = map.get(key);
    m.count++;
    m.rows.push(r);
    if (r.rental_end) m.rentals.push(r);
    if (!m.image && r.image_url) m.image = r.image_url;
    m.owners.set(r.owner_id, (m.owners.get(r.owner_id) || 0) + 1);
  }
  return [...map.values()];
}
/** mes locations en cours (je suis le locataire) */
export const myActiveRentals = () => data.rentals.value.filter((r) => r.renter_id === uid() && r.status === 'active' && new Date(r.ends_at) > new Date());
export const RENT_HOURS = [1, 2, 3, 4, 6, 12, 24, 48, 72, 168];
export const hLabel = (h) => (h >= 168 ? '1 semaine' : h >= 24 ? `${h / 24} jour${h > 24 ? 's' : ''}` : `${h} h`);

/** vaisseaux proposés dans « Vaisseau utilisé » : les miens (actifs) puis ceux que je loue */
export function gainShipOptions() {
  const mine = activeFleet().filter((r) => r.owner_id === uid()).sort((a, b) => a.ship_name.localeCompare(b.ship_name, 'fr') || a.id - b.id);
  const total = {};
  const seen = {};
  mine.forEach((r) => { total[r.ship_name] = (total[r.ship_name] || 0) + 1; });
  const own = mine.map((r) => {
    seen[r.ship_name] = (seen[r.ship_name] || 0) + 1;
    return { value: String(r.id), row: r, label: `${r.ship_name}${total[r.ship_name] > 1 ? ` n°${seen[r.ship_name]}` : ''}${r.rental_end ? ' (loué)' : ''}` };
  });
  const rented = myActiveRentals().map((r) => ({ value: `r${r.id}`, rental: r, label: `🔑 ${r.ship_name} de ${pseudo(r.owner_id)}${r.mode === 'share' ? ` (${r.share_pct} % pour lui)` : ''}` }));
  return { own, rented };
}

// ---------------------------------------------------------------- présence et sessions
export const inGame = (p) => !!p?.in_game_until && new Date(p.in_game_until) > new Date();
export function nextEvent() {
  const now = Date.now();
  return data.events.value.filter((e) => !e.canceled && new Date(e.starts_at).getTime() + (e.duration_min || 120) * 60000 > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] || null;
}

// ---------------------------------------------------------------- suggestions de noms de tâches
export const DEFAULT_TASKS = ['Run de minage', 'Salvage d\'épave', 'Livraison cargo', 'Contrat de prime', 'Mission de transport', 'Récupération de loot'];
export const taskSuggestions = () => [...new Set([...new Set(data.gains.value.map((g) => g.task).filter(Boolean))].slice(0, 40).concat(DEFAULT_TASKS))];

// ---------------------------------------------------------------- types d'objectifs
export const KIND = {
  ship: { label: 'Vaisseau', sym: '🚀', ph: 'ex : Anvil Carrack' },
  mining: { label: 'Minage', sym: '⛏', ph: 'ex : 32 SCU de Quantainium' },
  money: { label: 'Objectif', sym: '💰', ph: 'ex : Fonds pour le prochain vaisseau' },
  missions: { label: 'Missions', sym: '📜', ph: 'ex : 12 missions de cargo planétaire' },
  salvage: { label: 'Salvage', sym: '♻', ph: 'ex : Générer 130 000 aUEC en salvage' },
};
export const MISSION_TYPES = ['Cargo planétaire', 'Cargo stellaire', 'Cargo interstellaire', 'Livraison de colis', 'Chasse de primes', 'Mercenaire', 'Contrat de salvage', 'Contrat de minage', 'Investigation'];
/** adresse d'image sûre (http/https seulement) */
/** adresse d'une photo à afficher : dans l'appli, elle passe par sark://app/img (téléchargée par l'appli et gardée sur le PC) */
export function imgSrc(u) {
  const s = safeUrl(u);
  if (!s || !s.startsWith('https:') || typeof location === 'undefined' || location.protocol !== 'sark:') return s;
  return `/img?u=${encodeURIComponent(s)}`;
}
export function safeUrl(u) {
  try {
    const url = new URL(String(u || '').trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.href.replace(/['"()\\\s<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
  } catch { return ''; }
}

// ---------------------------------------------------------------- cagnotte de l'orga (mêmes calculs que la base)
const TREASURY_KINDS = new Set(['ship', 'money', 'mining']);
export const treasuryCash = () => data.treasury.value.reduce((t, r) => t + (r.kind === 'deposit' ? Number(r.amount) : -Number(r.amount)), 0);
export const treasuryPledges = () => data.profiles.value.reduce((t, p) => t + (Number(p.pledge) || 0), 0);
/** ce qui appartient encore à chaque déposant (comme treasury_shares dans la base) */
export function treasuryShares() {
  const net = new Map();
  for (const r of data.treasury.value) {
    if (!r.player_id) continue;
    net.set(r.player_id, (net.get(r.player_id) || 0) + (r.kind === 'deposit' ? Number(r.amount) : -Number(r.amount)));
  }
  const tot = [...net.values()].reduce((t, v) => t + Math.max(0, v), 0);
  const cs = Math.max(0, treasuryCash());
  const out = new Map();
  for (const [id, v] of net) out.set(id, tot > 0 ? Math.min(Math.max(0, v), Math.floor((Math.max(0, v) * cs) / tot)) : 0);
  return out;
}
export const myTreasuryShare = () => treasuryShares().get(uid()) || 0;
export const treasuryAvailable = () => Math.max(0, treasuryCash()) + treasuryPledges();
export const pendingAllocations = () => data.allocations.value.filter((a) => a.status === 'pending').sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
export const votesOf = (id) => data.allocVotes.value.filter((v) => v.allocation_id === id);
/** votes de la cagnotte que je dois encore donner */
export const myPendingVotes = () => (uid() ? pendingAllocations().filter((a) => !votesOf(a.id).some((v) => v.player_id === uid())).length : 0);
/** projets de groupe qu'on peut financer avec la cagnotte (jamais un projet perso) */
export function treasuryGoals() {
  const pend = pendingAllocations();
  return data.goals.value.filter((g) => !g.personal && !g.completed && TREASURY_KINDS.has(g.kind))
    .map((g) => ({ g, left: Math.max(0, g.target - goalProgress(g).collected) }))
    .filter((x) => x.left > 0 && !pend.some((a) => a.goal_id === x.g.id));
}

// ---------------------------------------------------------------- sessions planifiées
export const rsvpsOf = (id) => data.rsvps.value.filter((r) => r.event_id === id);
export const myRsvp = (id) => rsvpsOf(id).find((r) => r.player_id === uid())?.status || null;
export const eventEnd = (e) => new Date(new Date(e.starts_at).getTime() + (e.duration_min || 120) * 60000);
/** sessions pas terminées (les annulées restent visibles, barrées, jusqu'à leur date) */
export const eventsNotOver = () => data.events.value.filter((e) => eventEnd(e) > new Date()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
export const eventsPast = () => data.events.value.filter((e) => eventEnd(e) <= new Date()).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
/** sessions des 7 prochains jours sans réponse de ma part */
export const unansweredEvents = () => eventsNotOver().filter((e) => !e.canceled && new Date(e.starts_at) - new Date() < 7 * 86400000 && !myRsvp(e.id)).length;
