// Enregistrer un gain : formulaire de l'accueil, saisie rapide (raccourci global),
// montant lu à l'écran, file hors ligne. Mêmes règles que le site.
import { data, user, pseudo, toast } from './store.js';
import { sb, reloadSoon } from './db.js';
import { bridge } from './bridge.js';
import { goalById, isCount, lockedFor, forcedActivity, fleetEarned } from './rules.js';
import { fmt, fmtPct, localDate, nowHHMM, isNetErr, store } from './util.js';
import { removePending } from './logsync.js';

const uid = () => user.value?.id;
export const rememberTarget = (target) => store.setRaw('gain-target', ['personal', 'pot'].includes(target) ? target : 'pot');
export const lastTarget = () => store.raw('gain-target', 'personal') || 'personal';

/** insertion avec les mêmes replis que le site si la base n'est pas à jour */
async function insertRow(row) {
  let { error } = await sb.from('gains').insert(row);
  let warn = '';
  if (error && row.fleet_id && /fleet_id/i.test(error.message)) {
    const { fleet_id: _f, ...rest } = row;
    ({ error } = await sb.from('gains').insert(rest));
    warn = 'Lance le script SQL « base complète » pour suivre la rentabilité des vaisseaux.';
  }
  if (error && row.missions && /missions/i.test(error.message)) return { error: new Error('La base doit être mise à jour pour les objectifs de missions (script SQL dans le chat).') };
  if (error && row.personal && /personal/i.test(error.message)) return { error: new Error('La base doit être mise à jour pour les gains personnels (script SQL dans le chat).') };
  if (error && /task|started_at|ended_at/i.test(error.message)) {
    const { task, started_at: _s, ended_at: _e, ...old } = row;
    old.note = [task, row.note].filter(Boolean).join(' — ');
    ({ error } = await sb.from('gains').insert(old));
    warn = 'Horaires non enregistrés : base à mettre à jour.';
  }
  return { error, warn };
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
  const shipVal = String(f.ship || '');
  if (/^\d+$/.test(shipVal)) row.fleet_id = Number(shipVal);
  if (/^r\d+$/.test(shipVal)) row.rental_id = Number(shipVal.slice(1));
  store.setRaw('gain-ship', shipVal);
  if (targetGoal && isCount(targetGoal)) {
    const n = parseInt(f.missions, 10);
    if (!(n >= 1 && n <= 999)) { toast('Nombre de missions invalide (1 à 999)', true); return false; }
    row.missions = n;
  }
  let res;
  try { res = await insertRow(row); } catch (e) { res = { error: e }; }
  // sans connexion : le gain est gardé sur ce PC et envoyé au retour du réseau
  if (res.error && !donationTo && bridge?.offline && isNetErr(res.error)) {
    await bridge.offline.add({ kind: 'row', row });
    toast(`📴 Pas de connexion : +${fmt(amount)} aUEC gardés, envoyés tout seuls au retour du réseau`);
    return true;
  }
  if (res.error) { toast(res.error.message || String(res.error), true); return false; }
  if (donationTo) {
    const { error: dErr } = await sb.from('goal_contributions').insert({
      goal_id: donationTo.id, from_id: uid(), amount, kind: 'donation', status: 'pending', note: task,
    });
    if (dErr) toast(`Tâche enregistrée, mais le don n'a pas pu être créé : ${dErr.message}`, true);
    else toast(`Tâche enregistrée et don de ${fmt(amount)} aUEC envoyé à ${pseudo(donationTo.created_by)} (en attente) 🎁`);
    reloadSoon(300);
    return true;
  }
  const usedShip = row.fleet_id && data.fleet.value.find((r) => r.id === row.fleet_id);
  const roiNow = usedShip && Number(usedShip.price) ? ((fleetEarned(usedShip.id) + amount) / Number(usedShip.price)) * 100 : null;
  toast(`+${fmt(amount)} aUEC ${personal ? 'perso ' : ''}notés${row.missions ? ` · ${row.missions} mission${row.missions > 1 ? 's' : ''}` : ''} 💰${roiNow != null ? ` · ${usedShip.ship_name} rentabilisé à ${fmtPct(roiNow)}${roiNow >= 100 ? ' 🎉' : ''}` : ''}${res.warn ? ` (${res.warn})` : ''}`, !!res.warn);
  reloadSoon(300);
  return true;
}

// ---------------------------------------------------------------- saisie rapide et montant lu à l'écran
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
  return row;
}
export async function saveQuick(payload) {
  if (!uid()) return { ok: false, error: 'Connecte-toi d\'abord dans l\'appli' };
  const row = buildQuickRow(payload);
  if (!(row.amount > 0)) return { ok: false, error: 'Montant invalide' };
  rememberTarget(payload.target);
  let res;
  try { res = await insertRow(row); } catch (e) { res = { error: e }; }
  if (res.error && isNetErr(res.error) && bridge?.offline) {
    await bridge.offline.add({ kind: 'row', row });
    if (payload.missionIds?.length) removePending(payload.missionIds);
    return { ok: true, offline: true };
  }
  if (res.error) return { ok: false, error: res.error.message || String(res.error) };
  if (payload.missionIds?.length) removePending(payload.missionIds);
  toast(`+${fmt(row.amount)} aUEC ${row.personal ? 'perso ' : ''}notés 💰`);
  reloadSoon(300);
  return { ok: true };
}

// ---------------------------------------------------------------- file hors ligne
let flushing = false;
/** envoie les gains notés hors ligne ; renvoie le nombre restant en attente (ou null) */
export async function flushOffline() {
  if (flushing || !bridge?.offline || !uid() || !navigator.onLine) return null;
  flushing = true;
  try {
    const items = await bridge.offline.list();
    if (!items.length) return 0;
    const done = [];
    let sent = 0;
    for (const it of items) {
      const row = it.kind === 'row' ? { ...it.row, player_id: uid() } : buildQuickRow(it.payload);
      let { error } = await sb.from('gains').insert(row); // eslint-disable-line no-await-in-loop
      if (error && isNetErr(error)) break; // toujours pas de réseau : on réessaiera
      if (error && row.goal_id) {
        // objectif supprimé ou terminé entre-temps : gardé comme gain perso
        const { goal_id: _g, missions: _m, ...plain } = row;
        ({ error } = await sb.from('gains').insert({ ...plain, personal: true })); // eslint-disable-line no-await-in-loop
      }
      if (error) toast(`Gain hors ligne refusé (${row.task}) : ${error.message}`, true);
      else sent += 1;
      done.push(it.qid);
    }
    const left = done.length ? await bridge.offline.done(done) : items.length;
    if (sent) {
      toast(`📶 Connexion revenue : ${sent} gain${sent > 1 ? 's' : ''} noté${sent > 1 ? 's' : ''} hors ligne envoyé${sent > 1 ? 's' : ''}`);
      reloadSoon(300);
    }
    return left;
  } catch (e) {
    console.warn('envoi hors ligne', e);
    return null;
  } finally {
    flushing = false;
  }
}
