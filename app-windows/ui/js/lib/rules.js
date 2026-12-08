// Règles de l'orga, identiques à celles du site : périodes, objectifs, grades, flotte, locations.
// Les fonctions lisent les signaux : appelées dans un composant, l'affichage suit les changements.
import { data, user, pseudo } from './store.js';
import { localDate, daysAgo, specById, levelFor } from './util.js';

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
