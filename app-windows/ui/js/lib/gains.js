// Enregistrer un gain : formulaire de l'accueil, saisie rapide (raccourci global),
// montant lu à l'écran, file hors ligne. Mêmes règles que le site.
import { data, user, pseudo, toast } from './store.js';
import { reloadSoon } from './db.js';
import { run } from './outbox.js';
import { goalById, isCount, lockedFor, forcedActivity, fleetEarned, roiText } from './rules.js';
import { fmt, fmtPct, localDate, nowHHMM, store } from './util.js';
import { removePending } from './logsync.js';

const uid = () => user.value?.id;
export const rememberTarget = (target) => store.setRaw('gain-target', ['personal', 'pot'].includes(target) ? target : 'pot');
export const lastTarget = () => store.raw('gain-target', 'personal') || 'personal';

/** insertion (directe ou gardée hors ligne) avec les mêmes replis que le site si la base n'est pas à jour */
async function insertRow(row) {
  const ins = (r) => run({ t: 'insert', table: 'gains', row: r, label: `gain « ${r.task || 'Gain'} »` });
  let r = await ins(row);
  let warn = '';
  const msg = () => String(r.error?.message || '');
  if (!r.ok && row.fleet_id && /fleet_id/i.test(msg())) {
    const { fleet_id: _f, ...rest } = row;
    r = await ins(rest);
    warn = 'Lance le script SQL « base complète » pour suivre la rentabilité des vaisseaux.';
  }
  if (!r.ok && row.missions && /missions/i.test(msg())) return { error: new Error('La base doit être mise à jour pour les objectifs de missions (script SQL dans le chat).') };
  if (!r.ok && row.personal && /personal/i.test(msg())) return { error: new Error('La base doit être mise à jour pour les gains personnels (script SQL dans le chat).') };
  if (!r.ok && /task|started_at|ended_at/i.test(msg())) {
    const { task, started_at: _s, ended_at: _e, ...old } = row;
    old.note = [task, row.note].filter(Boolean).join(' — ');
    r = await ins(old);
    warn = 'Horaires non enregistrés : base à mettre à jour.';
  }
  return { error: r.ok ? null : r.error, warn, offline: !!r.offline };
}

/**
 * Formulaire de l'accueil.
 * f = { amount, task, date, start, end, activity, target, ship, missions, note }
 * renvoie true si le formulaire peut être vidé
 */
export async function submitGain(f) {
  if (!uid()) return false;
  const amount = Number(f.amount);
  if (!(amount > 0)) { toast('Montant invalide (ex : 250000, 250k, 1.5M)', true); return false; }
  const task = String(f.task || '').trim();
  if (!task) { toast('Donne un nom à la tâche', true); return false; }
  const start = f.start || null;
  // fin remplie automatiquement à l'heure actuelle : ignorée s'il n'y a pas d'heure de début
  const end = start ? (f.end || nowHHMM()) : null;
  const goalVal = String(f.target || 'personal');
  const targetGoal = /^\d+$/.test(goalVal) ? goalById(Number(goalVal)) : null;
  const donationTo = targetGoal && lockedFor(targetGoal) ? targetGoal : null;
  const personal = goalVal === 'personal' || !!targetGoal?.personal;
  rememberTarget(goalVal);
  const row = {
    player_id: uid(),
    amount,
    task: task.slice(0, 80),
    started_at: start,
    ended_at: end,
    activity: forcedActivity(targetGoal) || f.activity || 'Missions',
    goal_id: targetGoal && !donationTo ? targetGoal.id : null,
    earned_on: f.date || localDate(),
    note: String(f.note || '').trim() || null,
  };
  if (personal) row.personal = true;
  applyShip(row, f.ship);
  if (targetGoal && isCount(targetGoal)) {
    const n = parseInt(f.missions, 10);
    if (!(n >= 1 && n <= 999)) { toast('Nombre de missions invalide (1 à 999)', true); return false; }
    row.missions = n;
  }
  let res;
  try { res = await insertRow(row); } catch (e) { res = { error: e }; }
  if (res.error) { toast(res.error.message || String(res.error), true); return false; }
  const kept = res.offline ? ' (gardé sur ce PC : envoyé dès que la base répond)' : '';
  if (donationTo) {
    const d = await run({ t: 'insert', table: 'goal_contributions', label: `don à ${pseudo(donationTo.created_by)}`, row: {
      goal_id: donationTo.id, from_id: uid(), amount, kind: 'donation', status: 'pending', note: task,
    } });
    if (!d.ok) toast(`Tâche enregistrée, mais le don n'a pas pu être créé : ${d.error?.message}`, true);
    else toast(`Tâche enregistrée et don de ${fmt(amount)} aUEC envoyé à ${pseudo(donationTo.created_by)} (en attente) 🎁${kept}`);
    reloadSoon(300);
    return true;
  }
  if (res.offline) {
    toast(`📴 +${fmt(amount)} aUEC ${personal ? 'perso ' : ''}notés hors ligne : gardés sur ce PC et envoyés tout seuls dès que la base répond`);
    return true;
  }
  const usedShip = row.fleet_id && data.fleet.value.find((r) => r.id === row.fleet_id);
  toast(`+${fmt(amount)} aUEC ${personal ? 'perso ' : ''}notés${row.missions ? ` · ${row.missions} mission${row.missions > 1 ? 's' : ''}` : ''} 💰${shipRoi(usedShip, amount)}${res.warn ? ` (${res.warn})` : ''}`, !!res.warn);
  reloadSoon(300);
  return true;
}

// ---------------------------------------------------------------- saisie rapide et montant lu à l'écran
/** « · Cutlass Black : 64 % rentabilisé » ou « · Cutlass Black : bénéfice de 120 000 aUEC 🎉 » après un gain */
function shipRoi(ship, amount) {
  if (!ship || !Number(ship.price)) return '';
  const earned = fleetEarned(ship.id) + amount;
  return ` · ${ship.ship_name} : ${roiText(earned, Number(ship.price))}${earned >= Number(ship.price) ? ' 🎉' : ''}`;
}
/** vaisseau choisi (« 12 » = de ma flotte, « r5 » = loué à un membre) -> colonnes de la tâche */
function applyShip(row, shipVal) {
  const v = String(shipVal || '');
  if (/^\d+$/.test(v)) row.fleet_id = Number(v);
  if (/^r\d+$/.test(v)) row.rental_id = Number(v.slice(1));
  store.setRaw('gain-ship', v);
}
export function buildQuickRow(p) {
  const goal = /^\d+$/.test(String(p.target || '')) ? goalById(Number(p.target)) : null;
  const usable = goal && !goal.completed && (!goal.personal || goal.created_by === uid());
  const row = {
    player_id: uid(),
    amount: Math.round(Number(p.amount)),
    task: String(p.task || 'Gain').slice(0, 80),
    activity: forcedActivity(usable ? goal : null) || p.activity || 'Missions',
    goal_id: usable ? goal.id : null,
    earned_on: p.earned_on || localDate(),
    started_at: p.started_at && p.ended_at ? p.started_at : null,
    ended_at: p.started_at && p.ended_at ? p.ended_at : null,
    note: p.note || null,
  };
  if (p.target === 'personal' || (usable && goal.personal) || (!usable && p.target !== 'pot')) row.personal = true;
  if (usable && goal.kind === 'missions') row.missions = Math.max(1, Math.min(999, Number(p.missions) || 1));
  if (p.ship !== undefined) applyShip(row, p.ship);
  return row;
}
export async function saveQuick(payload) {
  if (!uid()) return { ok: false, error: 'Connecte-toi d\'abord dans l\'appli' };
  const row = buildQuickRow(payload);
  if (!(row.amount > 0)) return { ok: false, error: 'Montant invalide' };
  rememberTarget(payload.target);
  let res;
  try { res = await insertRow(row); } catch (e) { res = { error: e }; }
  if (res.error) return { ok: false, error: res.error.message || String(res.error) };
  if (payload.missionIds?.length) removePending(payload.missionIds);
  if (res.offline) return { ok: true, offline: true };
  toast(`+${fmt(row.amount)} aUEC ${row.personal ? 'perso ' : ''}notés 💰${shipRoi(row.fleet_id && data.fleet.value.find((r) => r.id === row.fleet_id), row.amount)}`);
  reloadSoon(300);
  return { ok: true };
}

