// Profils : la fiche de n'importe quel membre (grades, activités, flotte, objectifs perso, tâches)
// et, pour soi, « Modifier mon profil » : pseudo, Discord, argent, spécialités, ma flotte, mot de passe
import { useState, useEffect, useRef } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, isOfficer, toast, ask, askAmount, live, missing, profileView, openProfile } from '../lib/store.js';
import { reloadSoon, changePassword } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import {
  sum, gradeOf, inGame, goalProgress, roiOf, rentalOver, activeRentalOf, timeLeft, safeUrl, imgSrc,
} from '../lib/rules.js';
import { loadShips, filterShips, wikiImage } from '../lib/ships.js';
import {
  fmt, fmtShort, fmtPct, prettyDate, minutesBetween, hhmm, parseAmount, SPECIALTIES, ACTIVITIES, specById, levelFor,
} from '../lib/util.js';
import { Panel, Empty, Kpi, Grade, Icon } from '../ui/kit.js';
import { requestRental } from './fleet.js';

const ROLE = { admin: '👑 Admin', officer: '⭐ Officier', member: 'Membre' };
const uid = () => user.value?.id;
const kept = (r) => (r.offline ? ' (gardé : envoyé dès que la base répond)' : '');
const failed = (r, fallback = 'Action impossible') => toast(r.error?.message || fallback, true);
const hoursOf = (g) => (g.started_at && g.ended_at ? (minutesBetween(hhmm(g.started_at), hhmm(g.ended_at)) || 0) / 60 : 0);

// ---------------------------------------------------------------- tâches d'un membre (correction de l'activité, suppression)
async function setActivity(g, activity) {
  const r = await run({ t: 'update', table: 'gains', row: { activity }, match: { id: g.id }, label: 'activité corrigée' });
  if (!r.ok) { failed(r); return; }
  toast(`Activité corrigée : l'expérience passe dans le bon secteur${kept(r)}`);
  reloadSoon(300);
}
async function deleteGain(g) {
  if (!await ask({ title: 'Supprimer cette tâche ?', text: `${fmt(g.amount)} aUEC (« ${g.task || g.activity || 'gain'} ») sont retirés du solde du joueur et de son expérience (grades).`, ok: 'Supprimer', danger: true })) return;
  const r = await run({ t: 'delete', table: 'gains', match: { id: g.id }, label: 'tâche supprimée' });
  if (!r.ok) { failed(r); return; }
  toast(`Tâche supprimée${kept(r)}`);
  reloadSoon(300);
}
function Tasks({ p, canEdit }) {
  const [n, setN] = useState(10);
  const gains = data.gains.value.filter((g) => g.player_id === p.id);
  const sorted = gains.slice().sort((a, b) => String(b.earned_on).localeCompare(String(a.earned_on)) || String(b.created_at).localeCompare(String(a.created_at)));
  const acts = (cur) => [...ACTIVITIES, ...(cur && !ACTIVITIES.includes(cur) ? [cur] : [])];
  return html`<${Panel} title="Tâches" aside=${canEdit ? 'corrige l\'activité ou supprime une tâche en cas d\'erreur : le solde et les grades se recalculent' : `${gains.length} tâche${gains.length > 1 ? 's' : ''}`}>
    ${sorted.length ? html`<div class="tbl-wrap"><table class="table pr-tasks"><tbody>
      ${sorted.slice(0, n).map((g) => html`<tr key=${g.id}>
        <td class="nowrap">${prettyDate(g.earned_on)}</td>
        <td>${g.task || '—'}${g.personal ? html` <small class="muted">· perso</small>` : null}${g._pending ? html` <small class="muted">· en attente d'envoi</small>` : null}</td>
        <td>${canEdit && !g._pending ? html`<select aria-label="Activité" value=${g.activity || ''} onChange=${(e) => setActivity(g, e.currentTarget.value)}>${acts(g.activity).map((a) => html`<option key=${a} value=${a}>${specById(a)?.label || a}</option>`)}</select>` : specById(g.activity)?.label || g.activity || ''}</td>
        <td class="num">${fmt(g.amount)}</td>
        ${canEdit ? html`<td class="act-col">${g._pending ? null : html`<button type="button" class="ic-btn" title="Supprimer la tâche" onClick=${() => deleteGain(g)}><${Icon} name="close" size=${16} /></button>`}</td>` : null}
      </tr>`)}
    </tbody></table></div>
    ${sorted.length > n ? html`<p class="more"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => setN(n + 20)}>Afficher plus (${sorted.length - n})</button></p>` : null}`
    : html`<${Empty}>Aucune tâche notée.<//>`}
  <//>`;
}

// ---------------------------------------------------------------- fiche d'un membre
function View({ p }) {
  const isMe = p.id === uid();
  const gains = data.gains.value.filter((g) => g.player_id === p.id);
  const total = sum(gains);
  const hours = gains.reduce((t, g) => t + hoursOf(g), 0);
  const byAct = new Map();
  gains.forEach((g) => byAct.set(g.activity || 'Autre', (byAct.get(g.activity || 'Autre') || 0) + Number(g.amount)));
  const acts = [...byAct.entries()].sort((a, b) => b[1] - a[1]);
  const fleet = data.fleet.value.filter((r) => r.owner_id === p.id && !rentalOver(r)).sort((a, b) => a.ship_name.localeCompare(b.ship_name, 'fr'));
  const goals = data.goals.value.filter((g) => g.personal && g.created_by === p.id && !g.completed);
  const levels = SPECIALTIES.map((s) => {
    const earned = gains.filter((g) => g.activity === s.id).reduce((t, g) => t + Number(g.amount), 0);
    return { s, earned, lvl: levelFor(earned) };
  }).filter((x) => x.earned > 0 || x.s.id === p.specialty).sort((a, b) => b.earned - a.earned);
  const copy = async () => { try { await navigator.clipboard.writeText(p.discord); toast('Pseudo Discord copié 📋'); } catch { toast(p.discord); } };
  return html`
    <section class="pn pr-head">
      <div class="pr-avatar" aria-hidden="true">${p.pseudo.slice(0, 1).toUpperCase()}</div>
      <div class="pr-id">
        <h2>${p.pseudo} <${Grade} id=${p.id} /></h2>
        <div class="pr-tags">
          <span class=${`tag role-${p.role || 'member'}`}>${ROLE[p.role || 'member']}</span>
          <span class=${`tag ${inGame(p) ? 'ok' : ''}`}>${inGame(p) ? 'En jeu' : 'Hors jeu'}</span>
          ${p.discord ? html`<button type="button" class="discord" onClick=${copy} title="Copier le pseudo Discord">💬 ${p.discord}</button>`
            : html`<span class="muted small">${isMe ? 'Ajoute ton pseudo Discord dans « Modifier mon profil ».' : 'Pas de pseudo Discord'}</span>`}
        </div>
        <div class="muted small">Membre depuis ${p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : '—'}</div>
      </div>
      ${isMe ? html`<button type="button" class="btn btn-sm btn-primary" onClick=${() => openProfile(null, { edit: true })}><${Icon} name="pencil" size=${15} /> Modifier mon profil</button>` : null}
    </section>
    <div class="kpis pr-kpis">
      <${Kpi} tone="1" label="Gagné au total" value=${fmtShort(total)} sub=${`${fmt(total)} aUEC`} />
      <${Kpi} tone="2" label="Tâches" value=${fmt(gains.length)} sub=${gains.length ? `${fmtShort(total / gains.length)} aUEC en moyenne` : 'aucune'} />
      <${Kpi} tone="8" label="Heures notées" value=${hours ? `${fmt(Math.round(hours))} h` : '—'} sub=${hours ? `${fmtShort(sum(gains.filter((g) => hoursOf(g) > 0)) / hours)} aUEC par heure` : 'aucune tâche avec horaires'} />
      <${Kpi} tone="7" label="Vaisseaux" value=${fmt(fleet.length)} sub=${fleet.length ? `${new Set(fleet.map((r) => r.ship_name)).size} modèle${new Set(fleet.map((r) => r.ship_name)).size > 1 ? 's' : ''}` : 'aucun'} />
    </div>
    <div class="pr-grid">
      <${Panel} title="Grades">
        ${levels.length ? levels.map((x) => html`<div key=${x.s.id} class="pr-level" style=${`--gc:${x.s.color}`}>
          <div class="pr-level-head"><span>${x.s.icon} ${x.s.label}${x.s.id === p.specialty ? html` <small class="muted">· spécialité</small>` : null}</span><b>Niv. ${x.lvl.n} · ${x.lvl.name}</b></div>
          <div class="mb-bar"><span style=${`width:${Math.round(x.lvl.pct)}%`}></span></div>
          <small class="muted">${fmt(x.earned)} aUEC${x.lvl.next ? ` · ${fmtShort(x.lvl.next.min - x.earned)} pour le niveau suivant` : ' · niveau max'}</small>
        </div>`) : html`<${Empty}>Pas encore de grade.<//>`}
        ${acts.length ? html`<h3 class="sub-h">Ses activités</h3><ul class="kv-list">${acts.map(([a, v]) => html`<li key=${a}><span>${specById(a)?.label || a}</span><b>${fmt(v)}</b></li>`)}</ul>` : null}
      <//>
      <${Panel} title="Flotte">
        ${fleet.length ? html`<ul class="pr-fleet">${fleet.map((r) => {
          const rent = activeRentalOf(r.id);
          const asked = !isMe && data.rentals.value.some((x) => x.fleet_id === r.id && x.status === 'pending' && x.renter_id === uid());
          return html`<li key=${r.id}>
            <span class="mf-thumb">${safeUrl(r.image_url) ? html`<img src=${imgSrc(r.image_url)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${(e) => { e.currentTarget.style.display = 'none'; }} />` : '🚀'}</span>
            <span class="mf-name"><strong>${r.ship_name}</strong><small class="muted">${r.maker || ''}${r.rental_end ? ' · loué en jeu' : ''}${rent ? ` · loué à un membre, reste ${timeLeft(rent.ends_at)}` : ''}</small></span>
            ${asked ? html`<small class="muted">⏳ demande envoyée</small>`
              : !isMe && !r.rental_end && !rent ? html`<button type="button" class="btn btn-sm btn-ghost" onClick=${() => requestRental(r)}>🔑 Louer</button>` : null}
          </li>`;
        })}</ul>` : html`<${Empty}>Aucun vaisseau.<//>`}
        ${goals.length ? html`<h3 class="sub-h">Objectifs perso en cours</h3><ul class="kv-list">${goals.map((g) => html`<li key=${g.id}><span>${g.title}</span><b>${Math.round(goalProgress(g).pct)} %</b></li>`)}</ul>` : null}
      <//>
    </div>
    <${Tasks} p=${p} canEdit=${isMe || isOfficer.value} />`;
}

// ---------------------------------------------------------------- modifier mon profil
function ProfileForm() {
  const p = me.value;
  const [f, setF] = useState(() => ({
    pseudo: p.pseudo || '', discord: p.discord || '', balance: p.balance ? fmt(p.balance) : '', pledge: p.pledge ? fmt(p.pledge) : '',
    specialty: p.specialty || '', secondary: (p.secondary || []).filter((x) => x !== p.specialty),
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.currentTarget.value }));
  const money = (s) => (String(s).trim() ? parseAmount(s) : 0);
  const balance = money(f.balance);
  const pledge = money(f.pledge);
  const bad = Number.isNaN(balance) || Number.isNaN(pledge);
  const summary = bad ? ['err', 'Montant invalide (ex : 1M, 250k, 1500000).']
    : pledge > balance ? ['err', `Tu ne peux pas donner plus que ce que tu as (${fmt(balance)} aUEC).`]
    : ['ok', balance ? `Tu gardes ${fmt(balance - pledge)} aUEC pour toi et mets ${fmt(pledge)} aUEC à disposition des projets (${Math.round((pledge / balance) * 100)} %).` : 'Indique combien d\'aUEC a ton personnage.'];
  const quick = (pct) => {
    if (!balance || Number.isNaN(balance)) { toast('Indique d\'abord l\'argent de ton personnage', true); return; }
    setF((o) => ({ ...o, pledge: pct ? fmt(Math.round((balance * pct) / 100)) : '' }));
  };
  const toggleSec = (id) => setF((o) => ({ ...o, secondary: o.secondary.includes(id) ? o.secondary.filter((x) => x !== id) : [...o.secondary, id] }));
  const submit = async (e) => {
    e.preventDefault();
    const pseudo = f.pseudo.trim().slice(0, 32);
    if (!pseudo) { toast('Le pseudo ne peut pas être vide', true); return; }
    if (bad) { toast('Montant invalide (ex : 1M, 250k)', true); return; }
    if (pledge > balance) { toast('Tu ne peux pas donner plus que ce que tu as', true); return; }
    const specialty = f.specialty || null;
    const row = {
      pseudo, balance, pledge, specialty, secondary: f.secondary.filter((x) => x !== specialty),
      discord: f.discord.trim().slice(0, 40) || null, updated_at: new Date().toISOString(),
    };
    setBusy(true);
    const r = await run({ t: 'update', table: 'profiles', row, match: { id: uid() }, label: 'profil' });
    setBusy(false);
    if (!r.ok) { failed(r); return; }
    toast(`Profil enregistré ✔${kept(r)}`);
    reloadSoon(300);
  };
  const grades = [f.specialty && gradeOf(uid(), f.specialty), ...f.secondary.filter((x) => x !== f.specialty).map((x) => gradeOf(uid(), x))].filter(Boolean);
  return html`<form class="pn pf-form" onSubmit=${submit}>
    <h2 class="pn-h"><span>Mon profil</span><small>visible par l'orga</small></h2>
    <div class="f-row two">
      <label class="f">Pseudo<input type="text" maxlength="32" required value=${f.pseudo} onInput=${set('pseudo')} /></label>
      <label class="f">Pseudo Discord<input type="text" maxlength="40" placeholder="ex : nova#1234 ou nova_sc" value=${f.discord} onInput=${set('discord')} /></label>
    </div>
    <div class="f-row two">
      <label class="f">Argent de mon personnage (aUEC)<input type="text" inputmode="decimal" placeholder="ex : 1M, 850k" value=${f.balance} onInput=${set('balance')} data-focus="balance" /></label>
      <label class="f">Je peux donner aux projets (aUEC)<input type="text" inputmode="decimal" placeholder="ex : 200k" value=${f.pledge} onInput=${set('pledge')} /></label>
    </div>
    <div class="pf-quick"><span class="muted small">Donner :</span>${[[10, '10 %'], [25, '25 %'], [50, '50 %'], [100, 'Tout'], [0, 'Rien']].map(([v, l]) => html`<button key=${v} type="button" class="btn btn-sm btn-ghost" onClick=${() => quick(v)}>${l}</button>`)}</div>
    <p class=${`pf-summary ${summary[0]}`}>${summary[1]}</p>
    <h3 class="sub-h">Ma spécialité</h3>
    <label class="f">Spécialité principale<select value=${f.specialty} onChange=${(e) => { const v = e.currentTarget.value; setF((o) => ({ ...o, specialty: v, secondary: o.secondary.filter((x) => x !== v) })); }}>
      <option value="">— Choisir ma spécialité —</option>${SPECIALTIES.map((s) => html`<option key=${s.id} value=${s.id}>${s.icon} ${s.label}</option>`)}
    </select></label>
    <div class="f"><span>Spécialités secondaires</span><div class="chips-pick">${SPECIALTIES.filter((s) => s.id !== f.specialty).map((s) => html`<label key=${s.id} class=${`pick ${f.secondary.includes(s.id) ? 'on' : ''}`}><input type="checkbox" checked=${f.secondary.includes(s.id)} onChange=${() => toggleSec(s.id)} /> ${s.icon} ${s.label}</label>`)}</div></div>
    ${grades.length ? html`<div class="pf-grades">${grades.map((g, i) => html`<div key=${g.spec.id} class="pr-level" style=${`--gc:${g.spec.color}`}>
      <div class="pr-level-head"><span>${g.spec.icon} <strong>${g.spec.label}</strong>${i === 0 && f.specialty ? html` <small class="muted">(principale)</small>` : null}</span><b>Niv. ${g.n} · ${g.name}</b></div>
      <div class="mb-bar"><span style=${`width:${g.pct}%`}></span></div>
      <small class="muted">${fmt(g.amount)} aUEC gagnés${g.next ? ` · prochain niveau (${g.next.name}) à ${fmt(g.next.min)}` : ' · niveau maximum atteint 🏆'}</small>
    </div>`)}</div>` : html`<p class="muted small">Choisis ta spécialité : tu commences au niveau 1 (Recrue) et tu montes en enregistrant des tâches de ce secteur.</p>`}
    <div class="row-btns"><button type="submit" class="btn btn-primary" disabled=${busy}>${busy ? 'Enregistrement…' : 'Enregistrer mon profil'}</button></div>
  </form>`;
}

/** photo du catalogue qui se charge vraiment (sinon : celle du wiki) */
function imageLoads(url, ms = 4000) {
  return new Promise((resolve) => {
    if (!url) { resolve(false); return; }
    const img = new Image();
    const t = setTimeout(() => resolve(false), ms);
    img.onload = () => { clearTimeout(t); resolve(true); };
    img.onerror = () => { clearTimeout(t); resolve(false); };
    img.referrerPolicy = 'no-referrer';
    img.src = url;
  });
}
export async function addShip(s) {
  if (missing.value.fleet) { toast('Lance le script SQL « base complète » pour activer la flotte.', true); return false; }
  let image = safeUrl(s.photo);
  if (image && !(await imageLoads(imgSrc(image)))) image = '';
  if (!image) image = safeUrl(await wikiImage(s.name));
  const row = {
    owner_id: uid(), ship_id: s.id, ship_name: s.full || s.name, maker: s.maker || null, image_url: image || null,
    roles: (s.roles || []).filter((x) => x !== 'Autre'), scu: s.scu || 0, ...(s.price ? { price: s.price } : {}),
  };
  const r = await run({ t: 'insert', table: 'fleet', row, label: `${s.name} ajouté à ma flotte` });
  if (!r.ok) { failed(r); return false; }
  toast(`${s.name} ajouté à ta flotte 🚀${kept(r)}`);
  reloadSoon(300);
  return true;
}
async function removeShip(r) {
  if (!await ask({ title: `Retirer ${r.ship_name} de ta flotte ?`, text: 'Les tâches déjà notées avec ce vaisseau restent dans l\'historique.', ok: 'Retirer', danger: true })) return;
  const res = await run({ t: 'delete', table: 'fleet', match: { id: r.id }, label: `${r.ship_name} retiré de ma flotte` });
  if (!res.ok) { failed(res); return; }
  toast(`Vaisseau retiré${kept(res)}`);
  reloadSoon(300);
}
export async function setShipPrice(r) {
  const v = await askAmount({ title: `Prix payé pour ${r.ship_name}`, text: 'Ce que le vaisseau t\'a coûté en jeu (laisse vide ou 0 pour un vaisseau offert ou du pledge) : sert à suivre sa rentabilité.', ok: 'Enregistrer', allowZero: true });
  if (v == null) return;
  const res = await run({ t: 'update', table: 'fleet', row: { price: v || null }, match: { id: r.id }, label: `prix de ${r.ship_name}` });
  if (!res.ok) { failed(res); return; }
  toast(`${v ? `Prix de ${r.ship_name} : ${fmt(v)} aUEC` : 'Prix retiré'}${kept(res)}`);
  reloadSoon(300);
}
/** rentabilité d'un de mes vaisseaux : gains notés avec ce vaisseau ÷ prix payé */
export function Roi({ r, mine = false }) {
  const x = roiOf(r);
  if (!x.price) {
    return html`<p class="roi-none muted small">${x.earned ? `${fmt(x.earned)} aUEC gagnés · ` : ''}${mine ? html`<button type="button" class="link" onClick=${() => setShipPrice(r)}>Indiquer le prix payé</button> pour voir la rentabilité` : 'prix payé non indiqué'}</p>`;
  }
  const ok = x.pct >= 100;
  return html`<div class=${`roi ${ok ? 'paid' : ''}`}>
    <div class="roi-head"><span>${ok ? '✅ Rentabilisé' : 'Rentabilité'} <b>${fmtPct(x.pct)}</b></span>
      <span class="muted small">${fmt(x.earned)} / ${fmt(x.price)} aUEC${mine ? html` <button type="button" class="link" title="Modifier le prix payé" onClick=${() => setShipPrice(r)}>modifier</button>` : null}</span></div>
    <div class="roi-bar"><span style=${`width:${Math.min(100, x.pct)}%`}></span></div>
    <div class="small ${ok ? 'good' : 'muted'}">${ok ? `Bénéfice net : +${fmt(x.earned - x.price)} aUEC` : `Encore ${fmt(x.price - x.earned)} aUEC pour le rentabiliser`}</div>
  </div>`;
}
function MyFleet({ focus }) {
  const [q, setQ] = useState('');
  const [ships, setShips] = useState(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(null);
  const input = useRef(null);
  useEffect(() => { if (focus === 'fleet') setTimeout(() => input.current?.focus(), 80); }, [focus]);
  useEffect(() => {
    if (q.trim().length < 2 || ships) return;
    loadShips().then(setShips).catch((e) => setErr(e.message || String(e)));
  }, [q, ships]);
  const mine = data.fleet.value.filter((r) => r.owner_id === uid()).sort((a, b) => a.ship_name.localeCompare(b.ship_name, 'fr'));
  const found = ships && q.trim().length >= 2 ? filterShips(ships, { q: q.trim(), sort: 'name' }).slice(0, 8) : [];
  return html`<${Panel} class="pf-fleet" title="Ma flotte" aside=${mine.length ? `${mine.length} vaisseau${mine.length > 1 ? 'x' : ''}` : 'vide'}>
    <label class="f">Ajouter un vaisseau<input ref=${input} type="search" placeholder="tape son nom (ex : Cutlass, Prospector…)" autocomplete="off" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} /></label>
    ${q.trim().length >= 2 ? html`<ul class="mf-found">
      ${!ships && !err ? html`<li class="muted small">Chargement du catalogue…</li>` : null}
      ${err ? html`<li class="error small">Catalogue indisponible (${err}).</li>` : null}
      ${ships && !found.length ? html`<li class="muted small">Aucun vaisseau trouvé.</li>` : null}
      ${found.map((s) => html`<li key=${s.id}>
        <span class="mf-thumb">${safeUrl(s.photo) ? html`<img src=${imgSrc(s.photo)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${(e) => { e.currentTarget.style.display = 'none'; }} />` : '🚀'}</span>
        <span class="mf-name"><strong>${s.name}</strong><small class="muted">${s.maker}${s.roles[0] && s.roles[0] !== 'Autre' ? ` · ${s.roles.slice(0, 2).join(', ')}` : ''}</small></span>
        <button type="button" class="btn btn-sm btn-ghost" disabled=${adding === s.id} onClick=${async () => { setAdding(s.id); const ok = await addShip(s); setAdding(null); if (ok) setQ(''); }}>${adding === s.id ? '…' : '＋ Ajouter'}</button>
      </li>`)}
    </ul>` : null}
    ${mine.length ? html`<ul class="pr-fleet mine">${mine.map((r) => html`<li key=${r.id}>
      <span class="mf-thumb">${safeUrl(r.image_url) ? html`<img src=${imgSrc(r.image_url)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${(e) => { e.currentTarget.style.display = 'none'; }} />` : '🚀'}</span>
      <span class="mf-name"><strong>${r.ship_name}</strong><small class="muted">${r.maker || ''}${r._pending ? ' · en attente d\'envoi' : ''}</small>
        ${r.rental_end ? html`<small class=${rentalOver(r) ? 'muted' : 'warn-txt'}>${rentalOver(r) ? 'Location en jeu terminée' : `Loué en jeu, reste ${timeLeft(r.rental_end)}`}</small>` : null}
        ${!rentalOver(r) && !r._pending ? html`<${Roi} r=${r} mine />` : null}</span>
      ${r._pending ? null : html`<button type="button" class="ic-btn" title="Retirer de ma flotte" onClick=${() => removeShip(r)}><${Icon} name="close" size=${16} /></button>`}
    </li>`)}</ul>` : html`<${Empty}>Tu n'as encore ajouté aucun vaisseau.<//>`}
  <//>`;
}

function PasswordForm() {
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.currentTarget.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (f.next.length < 6) { toast('Le nouveau mot de passe doit faire au moins 6 caractères', true); return; }
    if (f.next !== f.confirm) { toast('Les deux nouveaux mots de passe ne correspondent pas', true); return; }
    if (f.next === f.current) { toast('Le nouveau mot de passe est identique à l\'actuel', true); return; }
    setBusy(true);
    try {
      await changePassword(f.current, f.next);
      setF({ current: '', next: '', confirm: '' });
      toast('Mot de passe changé ✔ (aussi pour la connexion hors ligne sur ce PC)');
    } catch (err) { toast(err.message, true); }
    setBusy(false);
  };
  return html`<form class="pn pf-pass" onSubmit=${submit} autocomplete="on">
    <h2 class="pn-h"><span>Changer mon mot de passe</span>${!live.value ? html`<small>possible quand la base répond</small>` : null}</h2>
    <input type="text" autocomplete="username" value=${user.value?.email || ''} hidden />
    <label class="f">Mot de passe actuel<input type="password" autocomplete="current-password" required value=${f.current} onInput=${set('current')} /></label>
    <div class="f-row two">
      <label class="f">Nouveau mot de passe<input type="password" autocomplete="new-password" minlength="6" required value=${f.next} onInput=${set('next')} /></label>
      <label class="f">Confirmer<input type="password" autocomplete="new-password" minlength="6" required value=${f.confirm} onInput=${set('confirm')} /></label>
    </div>
    <div class="row-btns"><button type="submit" class="btn btn-ghost" disabled=${busy || !live.value}>${busy ? 'Vérification…' : 'Changer le mot de passe'}</button></div>
  </form>`;
}

function GroupFunds() {
  const list = data.profiles.value.filter((p) => Number(p.pledge) > 0).sort((a, b) => b.pledge - a.pledge);
  const total = list.reduce((s, p) => s + Number(p.pledge), 0);
  return html`<${Panel} title="Fonds disponibles pour les projets" aside="argent que chacun met à disposition">
    ${list.length ? html`<ul class="kv-list">${list.map((p) => html`<li key=${p.id}><span>${p.pseudo}</span><b>${fmt(p.pledge)} aUEC</b></li>`)}<li class="total"><span>Total du groupe</span><b>${fmt(total)} aUEC</b></li></ul>`
      : html`<${Empty}>Personne n'a encore mis d'argent à disposition.<//>`}
  <//>`;
}

function Edit({ focus }) {
  return html`<div class="pf-edit">
    <div class="pf-main"><${ProfileForm} /><${PasswordForm} /></div>
    <div class="pf-side"><${MyFleet} focus=${focus} /><${GroupFunds} /></div>
  </div>`;
}

export function Profile() {
  const v = profileView.value;
  // en quittant la page, on revient à la fiche : le menu « Profils » ne rouvre pas le formulaire
  useEffect(() => () => { profileView.value = { ...profileView.value, edit: false, focus: null }; }, []);
  const profiles = data.profiles.value.slice().sort((a, b) => a.pseudo.localeCompare(b.pseudo, 'fr'));
  const id = v.id && profiles.some((p) => p.id === v.id) ? v.id : uid();
  const p = profiles.find((x) => x.id === id);
  const editing = v.edit && id === uid();
  if (!p) return html`<div class="page"><${Empty}>Profil introuvable.<//></div>`;
  return html`<div class="page profile">
    <div class="home-head">
      <div><h1>${editing ? 'Modifier mon profil' : 'Profils'}</h1><p class="muted">${editing ? 'Ton pseudo, ton argent, tes spécialités et ta flotte. Tout est gardé si la base est injoignable, sauf le mot de passe.' : 'La fiche de chaque membre : grades, activités, flotte et tâches.'}</p></div>
      <div class="pr-tools">
        ${editing ? html`<button type="button" class="btn btn-ghost" onClick=${() => openProfile(null)}>Voir mon profil</button>`
          : html`<select value=${id} aria-label="Membre" onChange=${(e) => openProfile(e.currentTarget.value)}>${profiles.map((x) => html`<option key=${x.id} value=${x.id}>${x.pseudo}${x.id === uid() ? ' (moi)' : ''}</option>`)}</select>`}
      </div>
    </div>
    ${editing ? html`<${Edit} focus=${v.focus} />` : html`<${View} p=${p} />`}
  </div>`;
}
