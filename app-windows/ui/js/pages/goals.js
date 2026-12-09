// Objectifs : projets du groupe, objectifs perso, dons, cagnotte de l'orga et ses votes, création d'objectif
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, pseudo, toast, ask, askAmount, isOfficer, isAdmin, missing, openProfile, goalDraft } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import {
  goalProgress, goalGains, isCount, isOwner, lockedFor, sum, KIND, MISSION_TYPES, safeUrl, imgSrc, treasuryCash, treasuryPledges,
  myTreasuryShare, treasuryAvailable, pendingAllocations, votesOf, treasuryGoals,
} from '../lib/rules.js';
import { loadShips, cachedShips, filterShips, shipFacets, priceOf, RENT_DAYS, wikiImage } from '../lib/ships.js';
import { MiningPlanner } from './mining.js';
import { fmt, fmtShort, prettyDate, localDate, parseAmount, timeAgo, store, dateTime } from '../lib/util.js';
import { ShipPic } from '../ui/shippic.js';
import { Panel, Empty, Icon, Who } from '../ui/kit.js';

const uid = () => user.value?.id;
const kept = (r) => (r.offline ? ' (gardé : envoyé dès que la base répond)' : '');
const failed = (r) => { toast(r.error?.message || 'Action impossible', true); };

// ---------------------------------------------------------------- actions sur un objectif
async function togglePriority(g) {
  if (lockedFor(g)) { toast('Seul le joueur qui a créé cet objectif perso peut le rendre prioritaire', true); return; }
  const r = await run({ t: 'update', table: 'goals', row: { priority: !g.priority }, match: { id: g.id }, label: `priorité « ${g.title} »` });
  if (!r.ok) { failed(r); return; }
  toast(!g.priority ? `⭐ « ${g.title} » est prioritaire` : `« ${g.title} » n'est plus prioritaire`);
}
async function addMoney(g, kind) {
  const { collected, pending } = goalProgress(g);
  const left = Math.max(0, g.target - collected);
  const bal = Number(me.value.balance) || 0;
  let amount;
  if (kind === 'group') {
    if (!bal) { toast('Indique d\'abord l\'argent de ton personnage dans ton profil (page Profils, « Modifier mon profil »).', true); openProfile(null, { edit: true }); return; }
    amount = await askAmount({
      title: `Mettre de mon argent dans « ${g.title} »`,
      text: `L'argent est retiré de ton compte (${fmt(bal)} aUEC) et fait avancer l'objectif tout de suite. Reste à trouver : ${fmt(left)} aUEC. Pense à donner l'argent en jeu à celui qui fera l'achat.`,
      ok: 'Mettre cet argent', max: Math.min(bal, left || bal), slider: Math.min(bal, left || bal),
    });
  } else if (kind === 'own') {
    amount = await askAmount({ title: `Ajouter de mon argent à « ${g.title} »`, text: `Indique combien de ton argent tu mets de côté pour cet objectif. Reste à trouver : ${fmt(left)} aUEC.`, ok: 'Ajouter', slider: bal || null });
  } else {
    const p = me.value;
    amount = await askAmount({
      title: `Faire un don à ${pseudo(g.created_by)}`,
      text: `Envoie d'abord l'argent à ${pseudo(g.created_by)} dans le jeu, puis déclare ton don ici : il comptera dès que ${pseudo(g.created_by)} aura confirmé l'avoir reçu.${p.pledge ? ` Tu as ${fmt(p.pledge)} aUEC à disposition des projets.` : ''}${pending.length ? ` ${fmt(sum(pending))} aUEC de dons sont déjà en attente.` : ''}`,
      ok: 'Déclarer mon don', max: bal || null, slider: bal || null,
    });
  }
  if (!amount) return;
  const r = await run({
    t: 'insert', table: 'goal_contributions', label: kind === 'donation' ? `don pour « ${g.title} »` : `argent pour « ${g.title} »`,
    row: { goal_id: g.id, from_id: uid(), amount, kind, status: kind === 'donation' ? 'pending' : 'confirmed' },
  });
  if (!r.ok) { failed(r); return; }
  toast(`${kind === 'donation' ? `Don de ${fmt(amount)} aUEC envoyé, en attente de confirmation 🎁` : `+${fmt(amount)} aUEC pour « ${g.title} » 💰`}${kept(r)}`);
  reloadSoon(300);
}
async function decideDonation(c, ok) {
  const yes = await ask(ok
    ? { title: 'Confirmer le don ?', text: `Tu as bien reçu ${fmt(c.amount)} aUEC de ${pseudo(c.from_id)} dans le jeu ?`, ok: '✓ Reçu' }
    : { title: 'Refuser le don ?', text: `Refuser le don de ${fmt(c.amount)} aUEC de ${pseudo(c.from_id)} (pas reçu) ?`, ok: 'Refuser', danger: true });
  if (!yes) return;
  const r = await run({ t: 'update', table: 'goal_contributions', row: { status: ok ? 'confirmed' : 'rejected' }, match: { id: c.id }, label: ok ? 'don confirmé' : 'don refusé' });
  if (!r.ok) { failed(r); return; }
  toast(`${ok ? 'Don confirmé, merci ! 🎉' : 'Don refusé'}${kept(r)}`);
}
async function deleteContribution(it) {
  const yes = await ask({
    title: 'Supprimer cette contribution ?', danger: true, ok: 'Supprimer',
    text: `Contribution de ${fmt(it.amount)} aUEC de ${pseudo(it.who)}.${it.type === 'gain' ? ' La tâche sera aussi retirée de son calendrier et de son solde.' : ''}`,
  });
  if (!yes) return;
  const r = await run({ t: 'delete', table: it.type === 'gain' ? 'gains' : 'goal_contributions', match: { id: it.id }, returning: 'id', label: 'contribution supprimée' });
  if (!r.ok) { failed(r); return; }
  if (!r.offline && Array.isArray(r.data) && !r.data.length) { toast('Suppression refusée par la base : lance le script SQL « suppression des contributions » (dans le chat).', true); return; }
  toast(`Contribution supprimée${kept(r)}`);
  reloadSoon(300);
}
async function cancelDonation(c) {
  if (!await ask({ title: 'Annuler ton don ?', text: `Ton don de ${fmt(c.amount)} aUEC en attente sera retiré.`, ok: 'Annuler mon don' })) return;
  const r = await run({ t: 'delete', table: 'goal_contributions', match: { id: c.id }, label: 'don annulé' });
  if (!r.ok) failed(r); else toast(`Don annulé${kept(r)}`);
}
async function deleteGoal(g) {
  if (lockedFor(g)) { toast('Seul le joueur qui a créé cet objectif perso peut le supprimer', true); return; }
  if (!await ask({ title: `Supprimer « ${g.title} » ?`, text: 'Les gains liés resteront, mais iront dans la cagnotte générale.', ok: 'Supprimer', danger: true })) return;
  const r = await run({ t: 'delete', table: 'goals', match: { id: g.id }, label: `objectif « ${g.title} » supprimé` });
  if (!r.ok) failed(r); else toast(`Objectif supprimé${kept(r)}`);
}
async function toggleGoal(g) {
  if (lockedFor(g)) { toast('Seul le joueur qui a créé cet objectif perso peut le valider', true); return; }
  const done = !g.completed;
  const r = await run({ t: 'update', table: 'goals', row: { completed: done }, match: { id: g.id }, label: `objectif « ${g.title} » ${done ? 'terminé' : 'réactivé'}` });
  if (!r.ok) { failed(r); return; }
  toast(`${done ? 'Bravo, objectif terminé ! 🚀' : 'Objectif réactivé'}${kept(r)}`);
  // vaisseau acheté ou loué : il va directement dans la flotte de celui qui termine l'objectif
  const sd = g.details || {};
  if (!done || g.kind !== 'ship') return;
  const qty = Math.max(1, Number(sd.qty) || 1);
  const unit = Number(sd.unit_price) || Math.round(g.target / qty);
  const known = (cachedShips() || []).find((x) => x.id === sd.ship_id);
  const rent = sd.mode === 'rent';
  const name = rent ? g.title.replace(/^Location\s+/i, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/^\d+\s*×\s*/, '') : g.title.replace(/^\d+\s*×\s*/, '');
  const start = new Date();
  const end = new Date(start.getTime() + (Number(sd.days) || 1) * 86400000);
  const rows = Array.from({ length: qty }, () => ({
    owner_id: uid(), ship_id: sd.ship_id || null, ship_name: name, maker: known?.maker || null, image_url: g.image_url || null,
    roles: (known?.roles || []).filter((x) => x !== 'Autre'), scu: known?.scu || 0, price: unit,
    ...(rent ? { rental_start: start.toISOString(), rental_end: end.toISOString() } : {}),
  }));
  const f = await run({ t: 'insert', table: 'fleet', row: rows, label: `${name} ajouté à la flotte` });
  if (!f.ok) failed(f);
  else toast(rent ? `🔑 ${name} est dans ta flotte, loué jusqu'au ${dateTime(end.toISOString())}${kept(f)}` : `🚀 ${qty > 1 ? `${qty} × ` : ''}${name} ajouté${qty > 1 ? 's' : ''} à ta flotte${kept(f)}`);
  reloadSoon(300);
}

// ---------------------------------------------------------------- carte d'un objectif
function GoalImage({ goal, k }) {
  const [broken, setBroken] = useState(false);
  const url = safeUrl(goal.image_url);
  if (goal.kind === 'ship' && (url || goal.details?.ship_id)) {
    return html`<div class="gc-img"><${ShipPic} url=${goal.image_url} shipId=${goal.details?.ship_id} empty=${html`<span class="gc-sym">${k.sym}</span>`} /><span class="gc-kind">${k.label}</span></div>`;
  }
  if (url && !broken) return html`<div class="gc-img"><img src=${imgSrc(url)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${() => setBroken(true)} /><span class="gc-kind">${k.label}</span></div>`;
  return html`<div class=${`gc-img sym k-${goal.kind}`}><span class="gc-sym">${k.sym}</span><span class="gc-kind">${k.label}</span></div>`;
}
function ContribList({ goal }) {
  const items = [
    ...goalGains(goal).map((g) => ({
      type: 'gain', id: g.id, who: g.player_id, amount: g.amount, date: g.earned_on,
      label: (g.task || g.activity || 'Tâche') + (isCount(goal) ? ` · ${Math.max(1, Number(g.missions) || 1)} mission${(Number(g.missions) || 1) > 1 ? 's' : ''}` : ''),
    })),
    ...data.contribs.value.filter((c) => c.goal_id === goal.id && c.status !== 'rejected').map((c) => ({
      type: 'contrib', id: c.id, who: c.from_id, amount: c.amount, date: (c.created_at || '').slice(0, 10),
      label: c.kind === 'own' ? 'Argent perso' : c.kind === 'group' ? 'Argent de son compte' : c.status === 'pending' ? 'Don (en attente)' : 'Don reçu',
    })),
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!items.length) return null;
  return html`<details class="gc-contribs"><summary>Contributions (${items.length})</summary>
    <ul>${items.map((it) => html`<li key=${`${it.type}${it.id}`}>
      <span class="muted small">${/^\d{4}-\d{2}-\d{2}$/.test(it.date) ? prettyDate(it.date) : ''}</span>
      <span class="grow"><strong>${pseudo(it.who)}</strong> · ${it.label}</span>
      <span class="num">${fmt(it.amount)}</span>
      ${String(it.id).startsWith('tmp') ? html`<span class="muted small" title="Pas encore envoyé à la base">⏳</span>`
        : html`<button type="button" class="ic-btn" title="Supprimer cette contribution" onClick=${() => deleteContribution(it)}><${Icon} name="close" size=${14} /></button>`}
    </li>`)}</ul>
  </details>`;
}
export function GoalCard({ goal }) {
  const { collected, pct, contributors, pending, pendingTotal } = goalProgress(goal);
  const reached = collected >= goal.target;
  const k = KIND[goal.kind] || KIND.money;
  const unit = isCount(goal) ? (goal.target > 1 ? 'missions' : 'mission') : 'aUEC';
  const sd = goal.kind === 'ship' && goal.details;
  const md = goal.kind === 'mining' && goal.details;
  const canStar = !goal.completed && !lockedFor(goal);
  const myPending = pending.filter((c) => c.from_id === uid());
  const temp = String(goal.id).startsWith('tmp');
  const moneyOk = !goal.completed && !isCount(goal) && goal.kind !== 'salvage';
  let actions = null;
  if (temp) actions = html`<p class="muted small">⏳ Pas encore envoyé à la base : les actions seront possibles après l'envoi.</p>`;
  else if (!goal.personal) {
    actions = html`<div class="gc-actions">
      ${moneyOk ? html`<button type="button" class="btn btn-sm" onClick=${() => addMoney(goal, 'group')}>＋ Mon argent</button>` : null}
      <button type="button" class="btn btn-sm" onClick=${() => toggleGoal(goal)}>${goal.completed ? 'Réactiver' : goal.kind === 'ship' ? '✓ Acheté / terminé' : '✓ Terminé'}</button>
      <button type="button" class="btn btn-sm btn-ghost" onClick=${() => deleteGoal(goal)}>Supprimer</button>
    </div>`;
  } else if (isOwner(goal)) {
    actions = html`
      ${pending.length ? html`<div class="gc-dons"><p>🎁 Dons à confirmer</p>${pending.map((c) => html`<div key=${c.id} class="gc-don">
        <span><strong>${pseudo(c.from_id)}</strong> · ${fmt(c.amount)} aUEC</span>
        <span class="row-btns"><button type="button" class="btn btn-sm btn-primary" onClick=${() => decideDonation(c, true)}>✓ Reçu</button>
          <button type="button" class="ic-btn" title="Refuser / pas reçu" onClick=${() => decideDonation(c, false)}><${Icon} name="close" size=${14} /></button></span>
      </div>`)}</div>` : null}
      <div class="gc-actions">
        ${moneyOk ? html`<button type="button" class="btn btn-sm" onClick=${() => addMoney(goal, 'own')}>＋ Mon argent</button>` : null}
        <button type="button" class="btn btn-sm" onClick=${() => toggleGoal(goal)}>${goal.completed ? 'Réactiver' : '✓ Terminé'}</button>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${() => deleteGoal(goal)}>Supprimer</button>
      </div>`;
  } else {
    actions = html`
      ${myPending.length ? html`<div class="gc-wait">⏳ Ton don de ${fmt(sum(myPending))} aUEC attend la confirmation de ${pseudo(goal.created_by)}
        <button type="button" class="ic-btn" title="Annuler mon don" onClick=${() => cancelDonation(myPending[0])}><${Icon} name="close" size=${14} /></button></div>` : null}
      <div class="gc-actions">
        ${goal.completed ? html`<span class="muted small">Objectif terminé par son propriétaire.</span>`
          : isCount(goal) || goal.kind === 'salvage' ? html`<span class="muted small">Objectif perso : seul son propriétaire le fait avancer.</span>`
          : html`<button type="button" class="btn btn-sm" onClick=${() => addMoney(goal, 'donation')}>🎁 Faire un don</button>`}
      </div>`;
  }
  return html`<article class=${`gc ${goal.completed ? 'done' : ''} ${reached ? 'reached' : ''} ${goal.personal ? 'perso' : ''} ${goal.priority && !goal.completed ? 'prio' : ''}`}>
    <div class="gc-media">
      <${GoalImage} goal=${goal} k=${k} />
      ${goal.completed ? null : canStar ? html`<button type="button" class=${`gc-star ${goal.priority ? 'on' : ''}`} aria-pressed=${!!goal.priority} title=${goal.priority ? 'Retirer des prioritaires' : 'Marquer comme prioritaire'} onClick=${() => togglePriority(goal)} disabled=${temp}>${goal.priority ? '★' : '☆'}</button>`
        : goal.priority ? html`<span class="gc-star on" title="Prioritaire">★</span>` : null}
      ${sd && sd.qty > 1 ? html`<span class="gc-qty">×${sd.qty}</span>` : null}
      ${goal.priority && !goal.completed ? html`<span class="gc-prio">Prioritaire</span>` : null}
    </div>
    <div class="gc-body">
      <h3 class="gc-title">${goal.title}</h3>
      ${goal.personal ? html`<p class="gc-owner">Objectif perso de <strong>${pseudo(goal.created_by)}</strong>${isOwner(goal) ? ' (toi)' : ''}</p>` : null}
      ${md ? html`<p class="gc-detail">${md.refinery ? `⚗ ${md.method} · ${md.refinery}${md.bonus ? ` (${md.bonus > 0 ? '+' : ''}${md.bonus} %)` : ''}` : md.method}${md.sell ? html`<br />💰 Vente : ${md.sell}${md.refined ? ` · ${String(md.refined).replace('.', ',')} SCU` : ''}` : null}</p>` : null}
      ${sd ? html`<p class="gc-detail">${sd.mode === 'rent' ? `🔑 Location ${(RENT_DAYS.find((x) => x.days === sd.days) || RENT_DAYS[0]).label}` : '🛒 Achat'}${sd.qty > 1 ? ` · ${sd.qty} vaisseaux${sd.unit_price ? ` à ${fmt(sd.unit_price)} l'unité` : ''}` : ''}${sd.where ? ` · ${sd.where}` : ''}</p>` : null}
      ${goal.kind === 'missions' && goal.details?.mission_type ? html`<p class="gc-detail">📜 ${goal.details.mission_type}</p>` : null}
      ${goal.kind === 'salvage' ? html`<p class="gc-detail">♻ Compte les tâches Salvage depuis le ${prettyDate(goal.details?.since || (goal.created_at || '').slice(0, 10))}${goal.personal ? ' (celles du propriétaire)' : ''}</p>` : null}
      <div class="gauge"><span style=${`width:${pct}%`}></span></div>
      <div class="gc-nums"><span><strong>${fmt(collected)}</strong> / ${fmt(goal.target)} ${unit}</span><span>${Math.floor(pct)} %</span></div>
      <p class="gc-left">${reached ? '🎉 Objectif atteint !' : `Reste ${fmt(Math.max(0, goal.target - collected))} ${unit}`}${pendingTotal ? html` <span class="muted">· ${fmt(pendingTotal)} en attente</span>` : null}</p>
      ${contributors.length ? html`<div class="gc-chips">${contributors.slice(0, 6).map((c) => html`<span key=${c.id} class="chip">${c.id === '__org' ? '🏦 Cagnotte' : pseudo(c.id)} · ${fmtShort(c.total)}</span>`)}</div>` : null}
      <${ContribList} goal=${goal} />
      ${actions}
    </div>
  </article>`;
}

// ---------------------------------------------------------------- cagnotte de l'orga
function Treasury() {
  const [goalId, setGoalId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  if (missing.value.treasury) return html`<${Panel} title="Cagnotte de l'orga"><${Empty}>Lance le script SQL « base complète » pour activer la cagnotte.<//><//>`;
  const cs = Math.max(0, treasuryCash());
  const pl = treasuryPledges();
  const mine = myTreasuryShare();
  const goals = treasuryGoals();
  const members = data.profiles.value.length;
  const chosen = goals.find((x) => String(x.g.id) === goalId) || goals[0];
  const v = parseAmount(amount);
  const av = treasuryAvailable();
  let hint = '';
  if (chosen) {
    if (v > 0) {
      const fromCash = Math.min(cs, v);
      hint = v > chosen.left ? `Il ne manque que ${fmt(chosen.left)} aUEC à ce projet.` : v > av ? `La cagnotte disponible n'est que de ${fmt(av)} aUEC.`
        : `Si tout le monde vote oui : ${fmt(fromCash)} pris dans le compte de l'orga${v - fromCash > 0 ? ` et ${fmt(v - fromCash)} sur l'argent mis de côté par les joueurs (au prorata)` : ''}.`;
    } else hint = `Maximum possible pour ce projet : ${fmt(Math.min(chosen.left, av))} aUEC.`;
  }
  const deposit = async () => {
    const bal = Number(me.value.balance) || 0;
    if (!bal) { toast('Indique d\'abord l\'argent de ton personnage dans ton profil (page Profils, « Modifier mon profil »).', true); openProfile(null, { edit: true }); return; }
    const x = await askAmount({ title: 'Déposer dans la cagnotte de l\'orga', text: `L'argent quitte ton compte (${fmt(bal)} aUEC) pour le compte de l'orga. Pense à le transférer en jeu au trésorier.`, ok: 'Déposer', max: bal, slider: bal });
    if (!x) return;
    const r = await run({ t: 'rpc', fn: 'treasury_deposit', args: { p_amount: x, p_note: null }, label: `dépôt de ${fmt(x)} aUEC dans la cagnotte` });
    if (!r.ok) failed(r); else toast(`${fmt(x)} aUEC déposés dans la cagnotte 🏦${kept(r)}`);
    reloadSoon(300);
  };
  const withdraw = async () => {
    const x = await askAmount({ title: 'Retirer mon argent de la cagnotte', text: `Tu peux retirer uniquement l'argent que tu as déposé et qui n'a pas encore servi à un projet : ${fmt(mine)} aUEC. Il revient sur ton compte ; le trésorier te le rend en jeu.`, ok: 'Retirer', max: mine, slider: mine });
    if (!x) return;
    const r = await run({ t: 'rpc', fn: 'treasury_withdraw', args: { p_amount: x, p_note: null }, label: `retrait de ${fmt(x)} aUEC de la cagnotte` });
    if (!r.ok) failed(r); else toast(`${fmt(x)} aUEC retirés de la cagnotte ↩${kept(r)}`);
    reloadSoon(300);
  };
  const vote = async (a, yes) => {
    if (!yes && !await ask({ title: 'Voter non ?', text: 'Un seul « non » suffit pour refuser la proposition.', ok: 'Voter non', danger: true })) return;
    const r = await run({ t: 'rpc', fn: 'vote_allocation', args: { p_id: a.id, p_vote: yes }, label: `vote « ${yes ? 'oui' : 'non'} » cagnotte` });
    if (!r.ok) { failed(r); return; }
    toast(r.offline ? `Vote gardé : envoyé dès que la base répond` : r.data === 'approved' ? 'Vote unanime : l\'argent est affecté au projet 🎉' : r.data === 'rejected' ? 'Proposition refusée' : r.data === 'failed' ? 'Pas assez d\'argent dans la cagnotte : proposition annulée' : 'Vote enregistré');
    reloadSoon(300);
  };
  const cancel = async (a) => {
    if (!await ask({ title: 'Annuler cette proposition ?', ok: 'Annuler la proposition' })) return;
    const r = await run({ t: 'rpc', fn: 'cancel_allocation', args: { p_id: a.id }, label: 'proposition de la cagnotte annulée' });
    if (!r.ok) failed(r); else reloadSoon(300);
  };
  const revert = async (a) => {
    if (!await ask({ title: 'Annuler cette affectation ?', text: 'L\'argent sort du projet et revient dans la cagnotte et sur le compte de chaque joueur concerné.', ok: 'Annuler l\'affectation', danger: true })) return;
    const r = await run({ t: 'rpc', fn: 'revert_allocation', args: { p_id: a.id }, label: 'affectation de la cagnotte annulée' });
    if (!r.ok) failed(r); else { toast(`Affectation annulée, l'argent est revenu ↩${kept(r)}`); reloadSoon(300); }
  };
  const propose = async (e) => {
    e.preventDefault();
    if (!chosen) return;
    if (!(v > 0)) { toast('Montant invalide (ex : 2M, 500k)', true); return; }
    const r = await run({ t: 'rpc', fn: 'propose_allocation', args: { p_goal: chosen.g.id, p_amount: v, p_note: note.trim() || null }, label: `proposition cagnotte pour « ${chosen.g.title} »` });
    if (!r.ok) { failed(r); return; }
    setAmount(''); setNote('');
    toast(`Proposition envoyée : chaque membre doit voter 🗳${kept(r)}`);
    reloadSoon(300);
  };
  const label = { approved: '✅ Accordé', rejected: '❌ Refusé', canceled: '↩ Annulé', failed: '⚠ Pas assez d\'argent', reverted: '↩ Annulé par un admin' };
  const recent = data.allocations.value.filter((a) => a.status !== 'pending').sort((a, b) => String(b.decided_at || '').localeCompare(String(a.decided_at || ''))).slice(0, 5);
  return html`<section class="pn tr">
    <h2 class="pn-h"><span>Cagnotte de l'orga</span></h2>
    <p class="tr-total">${fmt(cs + pl)}<small>aUEC disponibles</small></p>
    <dl class="kv">
      <dt>Déposé dans le compte de l'orga</dt><dd>${fmt(cs)}</dd>
      ${mine > 0 ? html`<dt>dont à toi</dt><dd>${fmt(mine)}</dd>` : null}
      <dt>Mis de côté par les joueurs</dt><dd>${fmt(pl)}</dd>
    </dl>
    <p class="muted small">Utilisable uniquement pour les projets de groupe, après un vote où tout le monde dit oui. Jamais pour un projet perso.</p>
    <div class="row-btns"><button type="button" class="btn btn-sm" onClick=${deposit}>Déposer de mon argent</button>
      ${mine > 0 ? html`<button type="button" class="btn btn-sm btn-ghost" onClick=${withdraw}>Retirer mon argent</button>` : null}</div>
    ${pendingAllocations().map((a) => {
      const g = data.goals.value.find((x) => x.id === a.goal_id);
      const vs = votesOf(a.id);
      const yesIds = vs.filter((x) => x.vote).map((x) => x.player_id);
      const waiting = data.profiles.value.filter((p) => !vs.some((x) => x.player_id === p.id));
      const my = vs.find((x) => x.player_id === uid());
      return html`<div key=${a.id} class="tr-vote">
        <p><strong>${fmt(a.amount)} aUEC</strong> pour <strong>${g?.title || 'projet supprimé'}</strong></p>
        <p class="muted small">proposé par ${pseudo(a.proposed_by)} · ${timeAgo(a.created_at)}${a.note ? ` · « ${a.note} »` : ''}</p>
        <p class="small">Oui : ${yesIds.length} / ${members}${yesIds.length ? ` (${yesIds.map((id) => pseudo(id)).join(', ')})` : ''}${waiting.length ? html`<span class="muted"> · en attente : ${waiting.map((p) => p.pseudo).join(', ')}</span>` : null}</p>
        <div class="row-btns">
          ${my ? html`<span class="muted small">Tu as voté ${my.vote ? 'oui' : 'non'}.</span>` : html`
            <button type="button" class="btn btn-sm btn-primary" onClick=${() => vote(a, true)}>✓ Oui</button>
            <button type="button" class="btn btn-sm btn-ghost" onClick=${() => vote(a, false)}>✕ Non</button>`}
          ${a.proposed_by === uid() || isOfficer.value ? html`<button type="button" class="link small" onClick=${() => cancel(a)}>Annuler la proposition</button>` : null}
        </div>
      </div>`;
    })}
    <form class="tr-form" onSubmit=${propose}>
      <label class="f">Affecter à un projet de groupe
        <select value=${chosen ? String(chosen.g.id) : ''} onChange=${(e) => setGoalId(e.currentTarget.value)} disabled=${!goals.length}>
          ${goals.length ? goals.map((x) => html`<option key=${x.g.id} value=${String(x.g.id)}>${x.g.title} · manque ${fmtShort(x.left)}</option>`) : html`<option value="">Aucun projet de groupe à financer</option>`}
        </select></label>
      <div class="f-row two">
        <label class="f">Montant<input type="text" inputmode="decimal" placeholder="ex : 2M" value=${amount} onInput=${(e) => setAmount(e.currentTarget.value)} /></label>
        <label class="f">Pourquoi<input type="text" maxlength="120" placeholder="optionnel" value=${note} onInput=${(e) => setNote(e.currentTarget.value)} /></label>
      </div>
      ${hint ? html`<p class="muted small">${hint}</p>` : null}
      <button type="submit" class="btn btn-sm btn-primary" disabled=${!goals.length}>Proposer au vote</button>
    </form>
    ${recent.length ? html`<details class="tr-recent"><summary>Derniers votes</summary><ul class="rows">${recent.map((a) => {
      const g = data.goals.value.find((x) => x.id === a.goal_id);
      return html`<li key=${a.id}><span class="grow small">${label[a.status] || a.status} · <strong>${fmt(a.amount)}</strong> pour ${g?.title || 'projet supprimé'}</span>
        <small class="muted">${a.decided_at ? timeAgo(a.decided_at) : ''}</small>
        ${a.status === 'approved' && isAdmin.value ? html`<button type="button" class="link small" onClick=${() => revert(a)}>Annuler</button>` : null}</li>`;
    })}</ul></details>` : null}
  </section>`;
}

// ---------------------------------------------------------------- création d'un objectif
function ShipPicker({ pick, setPick }) {
  const [ships, setShips] = useState(() => cachedShips());
  const [err, setErr] = useState('');
  const [f, setF] = useState({ q: '', maker: '', role: '', sort: 'name', available: true, mode: pick.mode });
  const [shown, setShown] = useState(36);
  useEffect(() => { loadShips().then(setShips).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { setF((o) => ({ ...o, mode: pick.mode })); }, [pick.mode]);
  if (!ships) return html`<p class="empty">${err ? `Catalogue indisponible (${err}). Vérifie ta connexion.` : 'Chargement du catalogue des vaisseaux…'}</p>`;
  const { makers, roles } = shipFacets(ships);
  const list = filterShips(ships, f);
  const set = (k) => (e) => { const val = e.currentTarget.type === 'checkbox' ? e.currentTarget.checked : e.currentTarget.value; setF((o) => ({ ...o, [k]: val })); setShown(36); };
  const rent = pick.mode === 'rent';
  return html`<div class="sp">
    <div class="sp-filters">
      <input type="search" placeholder="Chercher un vaisseau…" value=${f.q} onInput=${set('q')} aria-label="Chercher un vaisseau" />
      <select value=${f.maker} onChange=${set('maker')} aria-label="Fabricant"><option value="">Tous les fabricants</option>${makers.map((m) => html`<option key=${m} value=${m}>${m}</option>`)}</select>
      <select value=${f.role} onChange=${set('role')} aria-label="Rôle"><option value="">Tous les rôles</option>${roles.map((r) => html`<option key=${r} value=${r}>${r}</option>`)}</select>
      <select value=${f.sort} onChange=${set('sort')} aria-label="Tri"><option value="name">Nom</option><option value="price-asc">Prix croissant</option><option value="price-desc">Prix décroissant</option><option value="scu-desc">Plus grande soute</option></select>
      <label class="check"><input type="checkbox" checked=${f.available} onChange=${set('available')} /> <span>${rent ? 'En location en jeu' : 'En vente en jeu'}</span></label>
    </div>
    <p class="muted small">${list.length} vaisseau${list.length > 1 ? 'x' : ''} · prix en jeu relevés sur UEX Corp</p>
    <div class="sp-grid">${list.slice(0, shown).map((s) => {
      const price = priceOf(s, pick.mode);
      const on = pick.ship?.id === s.id;
      return html`<button type="button" key=${s.id} class=${`sp-card ${on ? 'on' : ''}`} aria-pressed=${on} onClick=${() => setPick({ ...pick, ship: s })}>
        <span class="sp-img"><${ShipPic} url=${s.photo} shipId=${s.id} name=${s.name} empty=${html`<span>🚀</span>`} /></span>
        <span class="sp-maker">${s.maker}</span><span class="sp-name">${s.name}</span>
        <span class="sp-meta">${s.roles.slice(0, 2).join(' · ')}${s.scu ? ` · ${fmt(s.scu)} SCU` : ''}</span>
        <span class="sp-price">${price ? `${fmt(price)} aUEC${rent ? ' / jour' : ''}` : rent ? 'Pas en location' : 'Pas en vente'}</span>
      </button>`;
    })}</div>
    ${list.length > shown ? html`<p class="more"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => setShown(shown + 36)}>Voir plus</button></p>` : null}
  </div>`;
}
function shipValues(pick) {
  const s = pick.ship;
  const q = Math.max(1, Math.min(50, parseInt(pick.qty, 10) || 1));
  const n = q > 1 ? `${q}× ` : '';
  if (pick.mode === 'rent') {
    const d = RENT_DAYS.find((x) => x.days === pick.days) || RENT_DAYS[0];
    const u = Math.round((s.rent || 0) * d.factor);
    return { unit: u, qty: q, target: u * q, title: `Location ${n}${s.full} (${d.label})`, where: s.rentWhere, days: d.days };
  }
  return { unit: s.price || 0, qty: q, target: (s.price || 0) * q, title: `${n}${s.full}`, where: s.where, days: null };
}
function GoalCreate({ onDone }) {
  // objectif proposé par une autre page (vaisseau du catalogue, minerai…) : lu une fois, puis oublié
  const [draft] = useState(() => goalDraft.peek() || {});
  useEffect(() => { goalDraft.value = null; }, []);
  const [kind, setKind] = useState(draft.kind || 'money');
  const [title, setTitle] = useState(draft.title || '');
  const [titleAuto, setTitleAuto] = useState(!draft.title);
  const [target, setTarget] = useState(draft.target ? fmt(draft.target) : '');
  const [personal, setPersonal] = useState(false);
  const [mType, setMType] = useState(MISSION_TYPES[0]);
  const [mOther, setMOther] = useState('');
  const [mCount, setMCount] = useState('10');
  const [mplan, setMplan] = useState(null); // planificateur de minage : { title, net, details }
  const [pick, setPick] = useState({ ship: draft.ship || null, mode: draft.mode || 'buy', qty: 1, days: 3 });
  const [busy, setBusy] = useState(false);
  const missionType = mType === '__other' ? mOther.trim() : mType;
  const sv = kind === 'ship' && pick.ship ? shipValues(pick) : null;
  // titres proposés tant qu'on ne les modifie pas
  let autoTitle = '';
  if (kind === 'missions') { const n = Math.max(1, Math.min(999, parseInt(mCount, 10) || 0)); autoTitle = missionType ? `${n} mission${n > 1 ? 's' : ''} de ${missionType.toLowerCase()}` : ''; }
  if (kind === 'salvage') { const v = parseAmount(target); autoTitle = v > 0 ? `Générer ${fmt(v)} aUEC en salvage` : ''; }
  if (kind === 'mining') autoTitle = mplan?.title || '';
  if (sv) autoTitle = sv.title;
  const shownTitle = titleAuto && autoTitle ? autoTitle : title;
  const choose = (k) => { setKind(k); setTitle(''); setTitleAuto(true); setTarget(''); };
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    let tgt = sv ? sv.target : parseAmount(target);
    if (kind === 'ship' && !pick.ship) { toast('Choisis un vaisseau dans la liste', true); return; }
    if (kind === 'ship' && !(tgt > 0)) { toast(pick.mode === 'rent' ? 'Ce vaisseau n\'est pas en location en jeu' : 'Ce vaisseau n\'est pas en vente en jeu', true); return; }
    if (kind === 'missions') {
      tgt = parseInt(mCount, 10);
      if (!(tgt >= 1 && tgt <= 999)) { toast('Nombre de missions invalide (1 à 999)', true); return; }
      if (!missionType) { toast('Indique le type de mission', true); return; }
    }
    if (!(tgt > 0)) { toast('Montant invalide (ex : 34M, 2500000)', true); return; }
    const t = (shownTitle || '').trim().slice(0, 80);
    if (!t) { toast('Donne un titre à l\'objectif', true); return; }
    setBusy(true);
    let image = '';
    if (sv) {
      image = safeUrl(pick.ship.photo);
      if (!image && navigator.onLine) image = safeUrl(await wikiImage(pick.ship.name));
    }
    const row = { kind, title: t, image_url: image || null, target: tgt };
    if (personal) row.personal = true;
    if (kind === 'missions') row.details = { mission_type: missionType, count: tgt };
    if (kind === 'salvage') row.details = { activity: 'Salvage', since: localDate() };
    if (kind === 'mining' && mplan) row.details = mplan.details;
    if (sv) row.details = { mode: pick.mode, days: sv.days, where: sv.where || null, ship_id: pick.ship.id, qty: sv.qty, unit_price: sv.unit };
    const r = await run({ t: 'insert', table: 'goals', row, label: `objectif « ${t} »` });
    setBusy(false);
    if (!r.ok) {
      const m = String(r.error?.message || '');
      toast(row.personal && /personal/i.test(m) ? 'La base doit être mise à jour pour les objectifs perso (script SQL dans le chat).'
        : /goals_kind_check|details/i.test(m) ? 'La base doit être mise à jour pour ce type d\'objectif (script SQL dans le chat).' : m || 'Erreur', true);
      return;
    }
    toast(`${personal ? 'Objectif perso créé 👤' : 'Objectif créé 🎯'}${kept(r)}`);
    reloadSoon(300);
    onDone();
  };
  return html`<form class="pn gcreate" onSubmit=${submit}>
    <div class="pn-head"><h2 class="pn-h"><span>Nouvel objectif</span></h2>
      <button type="button" class="btn btn-sm btn-ghost" onClick=${onDone}>Retour aux objectifs</button></div>
    <div class="tabs kinds" role="tablist">${Object.entries(KIND).map(([k, v]) => html`<button key=${k} type="button" role="tab" aria-selected=${kind === k} class=${kind === k ? 'on' : ''} onClick=${() => choose(k)}>${v.sym} ${v.label}</button>`)}</div>
    ${kind === 'ship' ? html`
      <div class="row-btns"><div class="seg">${[['buy', 'Acheter'], ['rent', 'Louer']].map(([m, l]) => html`<button type="button" key=${m} class=${pick.mode === m ? 'on' : ''} onClick=${() => setPick({ ...pick, mode: m })}>${l}</button>`)}</div>
        <span class="muted small">Choisis un vaisseau : le prix en jeu est repris automatiquement.</span></div>
      ${pick.ship ? html`<div class="sp-pick">
        <div><span class="sp-maker">${pick.ship.maker}</span><strong>${pick.ship.name}</strong>
          <span class="muted small">${pick.mode === 'rent' ? 'Location' : 'Achat'}${sv.where ? ` chez ${sv.where}` : ''}</span></div>
        <div class="sp-qty"><span class="muted small">Nombre</span>
          <button type="button" class="btn btn-sm btn-ghost" aria-label="Un de moins" onClick=${() => setPick({ ...pick, qty: Math.max(1, sv.qty - 1) })}>−</button>
          <input type="number" min="1" max="50" value=${sv.qty} aria-label="Nombre de vaisseaux" onInput=${(e) => setPick({ ...pick, qty: e.currentTarget.value })} />
          <button type="button" class="btn btn-sm btn-ghost" aria-label="Un de plus" onClick=${() => setPick({ ...pick, qty: Math.min(50, sv.qty + 1) })}>＋</button></div>
        ${pick.mode === 'rent' ? html`<div class="seg">${RENT_DAYS.map((d) => html`<button type="button" key=${d.days} class=${pick.days === d.days ? 'on' : ''} onClick=${() => setPick({ ...pick, days: d.days })}>${d.label}</button>`)}</div>` : null}
        <p class="sp-total">${fmt(sv.target)} <small>aUEC${sv.qty > 1 ? ` · ${sv.qty} × ${fmt(sv.unit)}` : ''}</small></p>
      </div>` : null}
      <${ShipPicker} pick=${pick} setPick=${setPick} />` : null}
    ${kind === 'missions' ? html`<div class="f-row">
      <label class="f">Type de mission<select value=${mType} onChange=${(e) => setMType(e.currentTarget.value)}>${MISSION_TYPES.map((m) => html`<option key=${m} value=${m}>${m}</option>`)}<option value="__other">Autre…</option></select></label>
      ${mType === '__other' ? html`<label class="f">Nom du type<input type="text" maxlength="40" placeholder="ex : Escorte" value=${mOther} onInput=${(e) => setMOther(e.currentTarget.value)} /></label>` : null}
      <label class="f">Nombre de missions<input type="number" min="1" max="999" value=${mCount} onInput=${(e) => setMCount(e.currentTarget.value)} /></label>
    </div>` : null}
    ${kind === 'mining' ? html`<${MiningPlanner} oreId=${draft.oreId || null} system=${draft.system || 'all'} onPlan=${(p) => { setMplan(p); if (p) setTarget(fmt(p.net)); }} />` : null}
    <label class="f">Titre<input type="text" maxlength="80" required placeholder=${KIND[kind].ph} value=${shownTitle} onInput=${(e) => { setTitle(e.currentTarget.value); setTitleAuto(false); }} /></label>
    ${kind !== 'missions' ? html`<label class="f">${kind === 'salvage' ? 'Montant à générer en salvage (aUEC)' : 'Montant à atteindre (aUEC)'}
      <input type="text" inputmode="decimal" placeholder=${kind === 'ship' ? 'Prix repris du vaisseau choisi' : 'ex : 34M'} readonly=${kind === 'ship'} value=${sv ? fmt(sv.target) : target} onInput=${(e) => setTarget(e.currentTarget.value)} /></label>` : null}
    <label class="check"><input type="checkbox" checked=${personal} onChange=${(e) => setPersonal(e.currentTarget.checked)} /> <span>Objectif perso <small class="muted">(pour toi : les autres peuvent seulement te faire des dons, la cagnotte ne peut pas servir)</small></span></label>
    <div class="row-btns"><button type="submit" class="btn btn-primary" disabled=${busy}>${busy ? 'Création…' : 'Créer l\'objectif'}</button></div>
  </form>`;
}

// ---------------------------------------------------------------- page
const OWNERS = [['all', 'Tous'], ['group', 'Groupe'], ['personal', 'Perso (tous)'], ['mine', 'Mes objectifs perso']];
const SORTS = [['recent', 'Plus récents'], ['old', 'Plus anciens'], ['pct', 'Plus avancés'], ['left', 'Bientôt atteints'], ['big', 'Plus gros montants'], ['name', 'Nom']];
export function Goals() {
  const [ui, setUi] = useState(() => ({ type: 'all', owner: 'all', sort: 'recent', ...store.get('goal-ui-app', {}) }));
  const [creating, setCreating] = useState(() => !!goalDraft.peek());
  const draftSeq = goalDraft.value?.seq;
  useEffect(() => { if (draftSeq) setCreating(true); }, [draftSeq]);
  const set = (p) => setUi((o) => { const n = { ...o, ...p }; store.set('goal-ui-app', n); return n; });
  if (creating) return html`<div class="page goals"><${GoalCreate} onDone=${() => setCreating(false)} /></div>`;
  const all = data.goals.value;
  const active = all.filter((g) => !g.completed);
  const done = all.filter((g) => g.completed);
  const counts = active.reduce((m, g) => ({ ...m, [g.kind]: (m[g.kind] || 0) + 1 }), {});
  const type = ui.type !== 'all' && !counts[ui.type] ? 'all' : ui.type;
  let list = active;
  if (type !== 'all') list = list.filter((g) => g.kind === type);
  if (ui.owner === 'group') list = list.filter((g) => !g.personal);
  if (ui.owner === 'personal') list = list.filter((g) => g.personal);
  if (ui.owner === 'mine') list = list.filter((g) => g.personal && isOwner(g));
  const prog = new Map(list.map((g) => [g.id, goalProgress(g)]));
  const by = {
    recent: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
    old: (a, b) => String(a.created_at).localeCompare(String(b.created_at)),
    pct: (a, b) => prog.get(b.id).pct - prog.get(a.id).pct,
    left: (a, b) => Math.max(0, a.target - prog.get(a.id).collected) - Math.max(0, b.target - prog.get(b.id).collected),
    big: (a, b) => b.target - a.target,
    name: (a, b) => a.title.localeCompare(b.title, 'fr'),
  }[ui.sort] || (() => 0);
  list = list.slice().sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0) || by(a, b));
  return html`<div class="page goals">
    <div class="home-head">
      <div><h1>Objectifs</h1><p class="muted">Projets du groupe et objectifs perso. Les gains notés pour un objectif le font avancer tout seuls.</p></div>
      <button type="button" class="btn btn-primary" onClick=${() => setCreating(true)}><${Icon} name="plus" size=${16} /> Nouvel objectif</button>
    </div>
    <div class="goals-layout">
      <div class="goals-main">
        <div class="goals-tools">
          <div class="seg types">${[['all', 'Tous', active.length], ...Object.entries(KIND).filter(([k]) => counts[k]).map(([k, v]) => [k, `${v.sym} ${v.label}`, counts[k]])].map(([k, l, n]) => html`<button type="button" key=${k} class=${type === k ? 'on' : ''} onClick=${() => set({ type: k })}>${l} <small>${n}</small></button>`)}</div>
          <select value=${ui.owner} onChange=${(e) => set({ owner: e.currentTarget.value })} aria-label="Objectifs de qui">${OWNERS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select>
          <select value=${ui.sort} onChange=${(e) => set({ sort: e.currentTarget.value })} aria-label="Trier">${SORTS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select>
        </div>
        ${list.length ? html`<div class="gc-grid">${list.map((g) => html`<${GoalCard} key=${g.id} goal=${g} />`)}</div>`
          : html`<${Empty}>${active.length ? 'Aucun objectif ne correspond à ce tri.' : 'Aucun objectif en cours : crée le premier avec « Nouvel objectif ».'}<//>`}
        ${done.length ? html`<details class="goals-done"><summary>Objectifs terminés (${done.length})</summary>
          <div class="gc-grid">${done.map((g) => html`<${GoalCard} key=${g.id} goal=${g} />`)}</div></details>` : null}
      </div>
      <aside class="goals-side"><${Treasury} /></aside>
    </div>
  </div>`;
}
