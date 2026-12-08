// Accueil : chiffres du jour, formulaire « Tâche effectuée », classement, dons à confirmer, nouvelles de l'orga
import { useState, useEffect, useRef } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, pseudo, gainDraft, toast, ask, missing } from '../lib/store.js';
import { sb, reloadSoon } from '../lib/db.js';
import {
  sum, totalsByPlayer, groupGains, gainsForPeriod, PERIODS, goalById, isCount, forcedActivity, gainTargets,
  gainShipOptions, roiOf, myPendingDonations, taskSuggestions,
} from '../lib/rules.js';
import { submitGain, lastTarget } from '../lib/gains.js';
import {
  fmt, fmtShort, fmtPct, localDate, nowHHMM, hhmm, minutesBetween, fmtDuration, parseAmount, ACTIVITIES, timeAgo, store,
} from '../lib/util.js';
import { Panel, Empty, Seg, Who } from '../ui/kit.js';

// ---------------------------------------------------------------- chiffres du jour
function Tiles() {
  const today = localDate();
  const meId = user.value.id;
  const day = gainsForPeriod('today');
  const ranking = totalsByPlayer(day);
  const perso = data.gains.value.filter((g) => g.personal);
  const pGoals = data.goals.value.filter((g) => g.personal && !g.completed);
  const mineGoals = pGoals.filter((g) => g.created_by === meId).length;
  const mins = data.gains.value.reduce((t, g) => t + (g.started_at && g.ended_at ? minutesBetween(hhmm(g.started_at), hhmm(g.ended_at)) || 0 : 0), 0);
  const T = (label, value, sub, cls = '') => html`<div class=${`tile ${cls}`}><span class="tile-l">${label}</span><span class="tile-v">${value}</span>${sub ? html`<span class="tile-s">${sub}</span>` : null}</div>`;
  return html`<div class="tiles">
    ${T('Groupe aujourd\'hui', fmt(sum(day)), 'aUEC', 'lead')}
    ${T('Meilleur du jour', ranking.length ? pseudo(ranking[0].id) : '—', ranking.length ? `${fmt(ranking[0].total)} aUEC` : '', 'name')}
    ${T('Tâches du jour', day.length, 'pour le groupe')}
    ${T('Total du groupe', fmtShort(sum(groupGains())), 'aUEC depuis le début')}
    ${T('Perso aujourd\'hui', fmt(sum(perso.filter((g) => g.earned_on === today))), 'aUEC', 'perso')}
    ${T('Perso au total', fmtShort(sum(perso)), 'aUEC', 'perso')}
    ${T('Objectifs perso', pGoals.length, pGoals.length ? `dont ${mineGoals} à toi` : '', 'perso')}
    ${T('Temps de jeu noté', fmt(mins), mins >= 60 ? `minutes · soit ${fmt(Math.floor(mins / 60))} h ${String(mins % 60).padStart(2, '0')}` : 'minutes')}
  </div>`;
}

// ---------------------------------------------------------------- formulaire « Tâche effectuée »
const blank = () => ({ task: '', date: localDate(), start: '', end: nowHHMM(), amount: '', activity: 'Minage', note: '', missions: '1' });
// activité proposée au départ : la spécialité du joueur (comme sur le site)
const defaultActivity = () => (ACTIVITIES.includes(me.value.specialty) ? me.value.specialty : 'Minage');
function GainForm() {
  const [f, setF] = useState(() => ({ ...blank(), activity: defaultActivity() }));
  const [endAuto, setEndAuto] = useState(true);
  const [target, setTarget] = useState(lastTarget);
  const [ship, setShip] = useState(() => store.raw('gain-ship', ''));
  const [busy, setBusy] = useState(false);
  const amountRef = useRef(null);
  const formRef = useRef(null);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.currentTarget.value }));

  // heure de fin : automatiquement l'heure actuelle tant qu'on ne la modifie pas
  useEffect(() => {
    if (!endAuto) return undefined;
    const t = setInterval(() => setF((o) => ({ ...o, end: nowHHMM() })), 30000);
    return () => clearInterval(t);
  }, [endAuto]);

  // mission terminée / run envoyé par le journal de bord : formulaire pré-rempli
  const draft = gainDraft.value;
  useEffect(() => {
    if (!draft) return;
    setF((o) => ({
      ...o,
      task: draft.task ?? o.task, activity: draft.activity && ACTIVITIES.includes(draft.activity) ? draft.activity : o.activity,
      note: draft.note ?? o.note, missions: draft.missions ? String(draft.missions) : o.missions,
      date: draft.date || o.date, end: draft.end || o.end, start: draft.start ?? o.start, amount: draft.amount ? fmt(draft.amount) : o.amount,
    }));
    if (draft.end) setEndAuto(false);
    gainDraft.value = null;
    setTimeout(() => { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); amountRef.current?.focus(); }, 60);
  }, [draft?.seq]);

  const { minePerso, group, othersPerso } = gainTargets();
  const validTarget = ['personal', 'pot'].includes(target) || [...minePerso, ...group, ...othersPerso].some((g) => String(g.id) === target) ? target : 'personal';
  const goal = /^\d+$/.test(validTarget) ? goalById(Number(validTarget)) : null;
  const forced = forcedActivity(goal);
  const ships = gainShipOptions();
  const hasShips = ships.own.length || ships.rented.length;
  const validShip = ships.own.some((o) => o.value === ship) || ships.rented.some((o) => o.value === ship) ? ship : '';

  const min = minutesBetween(f.start, f.end);
  const amount = parseAmount(f.amount);
  const hint = [min != null ? `Durée : ${fmtDuration(min)}` : '', min && amount > 0 ? `${fmt(amount / (min / 60))} aUEC/h` : ''].filter(Boolean).join(' · ');

  const onSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const ok = await submitGain({ ...f, amount, activity: forced || f.activity, target: validTarget, ship: validShip });
    setBusy(false);
    if (ok) { setF((o) => ({ ...blank(), activity: o.activity })); setEndAuto(true); }
  };

  return html`<form class="pn gf" ref=${formRef} onSubmit=${onSubmit}>
    <h2 class="pn-h"><span>Tâche effectuée</span><small>notée à ton nom : ${me.value.pseudo || ''}</small></h2>
    <label class="f f-wide">Nom de la tâche
      <input type="text" list="gf-tasks" maxlength="80" placeholder="ex : Run Quantainium Aberdeen" required value=${f.task} onInput=${set('task')} />
      <datalist id="gf-tasks">${taskSuggestions().map((n) => html`<option key=${n} value=${n} />`)}</datalist>
    </label>
    <div class="f-row">
      <label class="f">Date<input type="date" required value=${f.date} onInput=${set('date')} /></label>
      <label class="f">Début<input type="time" value=${f.start} onInput=${set('start')} /></label>
      <label class="f">Fin<input type="time" value=${f.end} onInput=${(e) => { setEndAuto(false); set('end')(e); }} /></label>
    </div>
    <div class="f-row">
      <label class="f">Argent empoché (aUEC)
        <input id="gf-amount" ref=${amountRef} type="text" inputmode="decimal" placeholder="ex : 250000, 250k, 1.5M" required value=${f.amount} onInput=${set('amount')} />
      </label>
      <label class="f">Activité
        <select value=${forced || f.activity} disabled=${!!forced} title=${forced ? 'Activité fixée par l\'objectif choisi' : null} onChange=${set('activity')}>
          ${ACTIVITIES.map((a) => html`<option key=${a} value=${a}>${a}</option>`)}
        </select>
      </label>
    </div>
    <p class="gf-hint" aria-live="polite">${hint}${amount > 0 ? html`<b>${fmt(amount)} aUEC</b>` : null}</p>
    ${hasShips ? html`<label class="f"><span>Vaisseau utilisé <small>(pour sa rentabilité)</small></span>
      <select value=${validShip} onChange=${(e) => setShip(e.currentTarget.value)}>
        <option value="">— Aucun (à pied, vaisseau d'un autre…) —</option>
        ${ships.own.map((o) => { const x = roiOf(o.row); return html`<option key=${o.value} value=${o.value}>${o.label}${x.pct != null ? ` · ${fmtPct(x.pct)} rentabilisé` : ''}</option>`; })}
        ${ships.rented.map((o) => html`<option key=${o.value} value=${o.value}>${o.label}</option>`)}
      </select></label>` : null}
    <label class="f">Pour qui ?
      <select value=${validTarget} onChange=${(e) => setTarget(e.currentTarget.value)}>
        <option value="personal">👤 Gain personnel (pour moi, pas pour le groupe)</option>
        <option value="pot">🏦 Cagnotte du groupe (aucun objectif précis)</option>
        ${minePerso.length ? html`<optgroup label="Mes objectifs perso">${minePerso.map((g) => html`<option key=${g.id} value=${String(g.id)}>${isCount(g) ? '📜' : '👤'} ${g.title}</option>`)}</optgroup>` : null}
        ${group.length ? html`<optgroup label="Contribuer à un projet du groupe">${group.map((g) => html`<option key=${g.id} value=${String(g.id)}>${isCount(g) ? '📜' : '🎯'} ${g.title}</option>`)}</optgroup>` : null}
        ${othersPerso.length ? html`<optgroup label="🎁 Faire un don à… (objectif perso d'un autre joueur)">${othersPerso.map((g) => html`<option key=${g.id} value=${String(g.id)}>🎁 ${pseudo(g.created_by)} — ${g.title}</option>`)}</optgroup>` : null}
      </select>
    </label>
    ${goal && isCount(goal) ? html`<label class="f">Missions accomplies dans cette tâche
      <input type="number" min="1" max="999" inputmode="numeric" value=${f.missions} onInput=${set('missions')} /></label>` : null}
    ${goal && goal.personal && goal.created_by !== user.value.id ? html`<p class="gf-note">La tâche reste ton gain perso, et un don de ce montant est envoyé à ${pseudo(goal.created_by)} : il le confirme quand il a reçu l'argent en jeu.</p>` : null}
    <label class="f"><span>Note <small>(optionnel)</small></span>
      <input type="text" maxlength="140" placeholder="ex : 2 rochers à 40 % de Quantainium" value=${f.note} onInput=${set('note')} /></label>
    <button type="submit" class="btn btn-primary gf-go" disabled=${busy}>${busy ? 'Enregistrement…' : 'Enregistrer la tâche'}</button>
  </form>`;
}

// ---------------------------------------------------------------- classement
function Leaderboard() {
  const [period, setPeriod] = useState(() => store.raw('lb-period', 'today') || 'today');
  const pick = (p) => { setPeriod(p); store.setRaw('lb-period', p); };
  // le classement compte tout ce que chacun a gagné, projets perso compris
  const gains = gainsForPeriod(period, { withPersonal: true });
  const ranking = totalsByPlayer(gains);
  const persoOf = (id) => gains.filter((g) => g.player_id === id && g.personal).reduce((t, g) => t + Number(g.amount), 0);
  const total = sum(gains) || 1;
  const max = ranking[0]?.total || 1;
  return html`<section class="pn lb">
    <div class="pn-head"><h2 class="pn-h"><span>Classement</span></h2><${Seg} value=${period} options=${PERIODS} onChange=${pick} label="Période du classement" /></div>
    ${ranking.length ? html`<ol class="lb-list">${ranking.map((r, i) => {
      const perso = persoOf(r.id);
      return html`<li key=${r.id} class=${i === 0 ? 'first' : ''}>
        <span class="lb-rank">${i + 1}</span>
        <div class="lb-main">
          <div class="lb-name"><${Who} id=${r.id} strong=${false} /><span class="lb-share">${Math.round((r.total / total) * 100)} %</span></div>
          <div class="lb-bar" title=${`Groupe : ${fmt(r.total - perso)} · Perso : ${fmt(perso)}`}><span style=${`width:${((r.total - perso) / max) * 100}%`}></span><span class="perso" style=${`width:${(perso / max) * 100}%`}></span></div>
          ${perso ? html`<div class="lb-split">dont ${fmt(perso)} en perso</div>` : null}
        </div>
        <span class="lb-amount">${fmt(r.total)}</span>
      </li>`;
    })}</ol>` : html`<${Empty}>Personne n'a encore rien rapporté sur cette période.<//>`}
  </section>`;
}

// ---------------------------------------------------------------- dons reçus à confirmer
function Donations() {
  const list = myPendingDonations();
  if (!list.length) return null;
  const decide = async (c, ok) => {
    const yes = await ask(ok
      ? { title: 'Confirmer le don ?', text: `Tu as bien reçu ${fmt(c.amount)} aUEC de ${pseudo(c.from_id)} dans le jeu ?`, ok: '✓ Reçu' }
      : { title: 'Refuser le don ?', text: `Refuser le don de ${fmt(c.amount)} aUEC de ${pseudo(c.from_id)} (pas reçu) ?`, ok: 'Refuser', danger: true });
    if (!yes) return;
    const { error } = await sb.from('goal_contributions').update({ status: ok ? 'confirmed' : 'rejected' }).eq('id', c.id);
    if (error) { toast(error.message, true); return; }
    toast(ok ? 'Don confirmé, merci ! 🎉' : 'Don refusé');
    reloadSoon(300);
  };
  return html`<${Panel} class="don attn" title=${`🎁 Dons à confirmer (${list.length})`} aside="Vérifie en jeu que tu as bien reçu l'argent avant de confirmer.">
    <ul class="rows">${list.map((c) => {
      const g = goalById(c.goal_id);
      return html`<li key=${c.id}>
        <span class="grow"><strong>${pseudo(c.from_id)}</strong> t'a envoyé <strong class="money">${fmt(c.amount)} aUEC</strong> pour <strong>${g?.title || '?'}</strong>${c.note ? html` <span class="muted">(« ${c.note} »)</span>` : null}
          <br /><small class="muted">${c.created_at ? timeAgo(c.created_at) : ''}</small></span>
        <span class="row-btns"><button type="button" class="btn btn-sm btn-primary" onClick=${() => decide(c, true)}>✓ Reçu</button>
          <button type="button" class="btn btn-sm btn-ghost" onClick=${() => decide(c, false)}>✕ Pas reçu</button></span>
      </li>`;
    })}</ul>
  <//>`;
}

// ---------------------------------------------------------------- nouvelles de l'orga (journal d'activité)
const K = { ship: 'vaisseau', mining: 'minage', money: 'montant libre', missions: 'missions', salvage: 'salvage' };
export function activityLine(a) {
  const W = a.actor_id ? html`<${Who} id=${a.actor_id} />` : html`<strong>Quelqu'un</strong>`;
  const what = a.title ? html`<strong class="act-title">${a.title}</strong>` : '';
  const money = a.amount ? html`<strong class="money">${fmt(a.amount)} aUEC</strong>` : '';
  const by = (id) => html`<strong>${pseudo(id)}</strong>`;
  const d = a.details || {};
  const m = (t) => html`<span class="muted">${t}</span>`;
  switch (a.kind) {
    case 'goal_created':
      if (d.personal) return ['👤', html`${W} a créé l'objectif perso ${what}${a.amount ? html` ${m(`(${fmt(a.amount)} aUEC)`)}` : ''}`];
      return ['🎯', html`${W} a ajouté ${what} comme nouveau projet${K[d.goal_kind] ? html` ${m(`(${K[d.goal_kind]}${a.amount && d.goal_kind !== 'missions' ? ` · objectif ${fmt(a.amount)} aUEC` : ''})`)}` : ''}`];
    case 'goal_completed': return ['🎉', html`Le projet ${what} est atteint ! ${m('(validé par ')}${W}${m(')')}`];
    case 'treasury_withdraw': return ['↩', html`${W} a retiré ${money} de la cagnotte (son propre argent)`];
    case 'treasury_deposit': return ['🏦', html`${W} a déposé ${money} dans la cagnotte de l'orga`];
    case 'allocation_proposed': return ['🗳', html`${W} propose d'affecter ${money} de la cagnotte au projet ${what} : à vous de voter`];
    case 'allocation_approved': return ['🏦', html`Vote unanime : ${money} de la cagnotte vont au projet ${what}`];
    case 'allocation_reverted': return ['↩', html`${W} a annulé l'affectation de ${fmt(a.amount)} aUEC au projet ${what} : l'argent revient dans la cagnotte`];
    case 'allocation_rejected': return ['❌', html`L'affectation de ${fmt(a.amount)} aUEC au projet ${what} a été refusée`];
    case 'goal_priority': return ['⭐', html`${W} a mis le projet ${what} en prioritaire`];
    case 'goal_reopened': return ['↩', html`${W} a réactivé le projet ${what}`];
    case 'goal_deleted': return ['🗑', html`${W} a supprimé le projet ${what}`];
    case 'gain': {
      const noted = a.by_id && a.by_id !== a.actor_id ? html` ${m(`(noté par ${pseudo(a.by_id)})`)}` : '';
      const act = d.activity ? html` ${m(`· ${d.activity}`)}` : '';
      const task = d.task ? `a terminé « ${d.task} » et ` : 'a ';
      if (d.personal) return ['👤', html`${W} ${task}gagné ${money} pour lui${act}${noted}`];
      return a.title ? ['💰', html`${W} ${task}contribué ${money} au projet ${what}${act}${noted}`]
        : ['💰', html`${W} ${task}rapporté ${money}${d.task ? '' : ' à la cagnotte'}${act}${noted}`];
    }
    case 'fleet_added': return ['🚀', html`${W} a ajouté ${what} à sa flotte`];
    case 'fleet_removed': return ['🛠', html`${W} a retiré ${what} de sa flotte`];
    case 'tip_added': return ['💡', html`${W} a partagé un bon plan : ${what}${a.amount ? ` (~${fmtShort(a.amount)}/h)` : ''}`];
    case 'gain_deleted': return ['🗑', html`${W} a supprimé la contribution de ${money} de ${by(a.by_id)}${a.title ? html` (${what})` : ''}`];
    case 'contribution_deleted': return ['🗑', html`${W} a supprimé ${d.kind === 'own' ? 'l\'argent perso' : 'le don'} de ${money} de ${by(a.by_id)} pour ${what}`];
    case 'group_contribution': return ['💰', html`${W} a mis ${money} de son compte dans le projet ${what}`];
    case 'own_contribution': return ['💰', html`${W} a mis ${money} de côté pour son objectif perso ${what}`];
    case 'donation_sent': return ['🎁', html`${W} a fait un don de ${money} à ${pseudo(a.by_id)} pour ${what} ${m('(en attente)')}`];
    case 'donation_confirmed': return ['🤝', html`${W} a bien reçu le don de ${money} de ${by(a.by_id)} pour ${what}`];
    case 'donation_rejected': return ['✕', html`${W} a refusé le don de ${money} de ${by(a.by_id)} pour ${what}`];
    default: return ['•', html`${W} : ${a.kind} ${what}`];
  }
}
function News() {
  const [n, setN] = useState(12);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 60000); return () => clearInterval(t); }, []); // « il y a … » à jour
  if (missing.value.activity) return null;
  const rows = data.activity.value;
  return html`<${Panel} class="news" title="Nouvelles de l'orga">
    ${rows.length ? html`<ul class="act-list">${rows.slice(0, n).map((a) => {
      const [icon, text] = activityLine(a);
      return html`<li key=${a.id}><span class="act-ic">${icon}</span><span class="act-text">${text}</span><time title=${new Date(a.created_at).toLocaleString('fr-FR')}>${timeAgo(a.created_at)}</time></li>`;
    })}</ul>
    ${rows.length > n ? html`<p class="more"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => setN(n + 30)}>Voir plus</button></p>` : null}`
    : html`<${Empty}>Rien pour l'instant : les ajouts de projets, contributions et vaisseaux apparaîtront ici.<//>`}
  <//>`;
}

export function Home() {
  return html`<div class="home">
    <${Donations} />
    <${Tiles} />
    <div class="home-grid">
      <${GainForm} />
      <div class="home-side"><${Leaderboard} /></div>
    </div>
    <${News} />
  </div>`;
}
