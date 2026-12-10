// Accueil : chiffres du jour, formulaire « Tâche effectuée », classement, dons à confirmer, nouvelles de l'orga
import { useState, useEffect, useRef } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, pseudo, gainDraft, toast, ask, missing, homeTab } from '../lib/store.js';
import { openQuick } from '../lib/desk.js';
import { bridge } from '../lib/bridge.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import {
  sum, totalsByPlayer, gainsForPeriod, PERIODS, goalById, currentSeasonStart, isCount, forcedActivity, gainTargets,
  gainShipOptions, roiOf, myPendingDonations, taskSuggestions, roiText } from '../lib/rules.js';
import { submitGain, lastTarget } from '../lib/gains.js';
import {
  fmt, fmtShort, fmtPct, localDate, daysAgo, nowHHMM, hhmm, minutesBetween, fmtDuration, parseAmount, ACTIVITIES, SPECIALTIES, timeAgo, store, cap,
} from '../lib/util.js';
import { Panel, Empty, Seg, Who, Icon, Kpi } from '../ui/kit.js';
import { LineChart, Donut, actColor, chartColors } from '../ui/charts.js';

// ---------------------------------------------------------------- tableau de bord (vue d'ensemble)
const DEST = [
  { id: 'projet', label: 'Projets du groupe', tone: 'group' },
  { id: 'cagnotte', label: 'Cagnotte', tone: 'pot' },
  { id: 'perso', label: 'Gains perso', tone: 'perso' },
];
const destOf = (g) => (g.personal ? 'perso' : g.goal_id ? 'projet' : 'cagnotte');
const PRESETS = [
  { id: '7', label: '7 j' }, { id: '30', label: '30 j' }, { id: 'season', label: 'Saison', title: 'Depuis le dernier wipe' }, { id: '365', label: '12 mois' },
];
const DEF = { preset: '30', from: daysAgo(29), to: localDate(), player: 'all', act: 'all', dest: 'all' };
function rangeOf(f) {
  if (f.preset === 'custom') return { from: f.from || '0000-00-00', to: f.to || localDate() };
  const to = localDate();
  if (f.preset === 'season') return { from: currentSeasonStart(), to };
  return { from: daysAgo(Number(f.preset) - 1), to };
}
const timed = (g) => (g.started_at && g.ended_at ? minutesBetween(hhmm(g.started_at), hhmm(g.ended_at)) || 0 : 0);
const monthKey = (d) => d.slice(0, 7);

function Filters({ f, set }) {
  const r = rangeOf(f);
  const sel = (k, opts) => html`<select value=${f[k]} onChange=${(e) => set({ [k]: e.currentTarget.value })}>${opts}</select>`;
  return html`<${Panel} class="filters" title="Filtres">
    <div class="f"><span>Période</span><${Seg} value=${f.preset} options=${PRESETS} onChange=${(p) => set({ preset: p })} label="Période" /></div>
    <div class="f-row two">
      <label class="f">Du<input type="date" value=${r.from === '0000-00-00' ? '' : r.from} onInput=${(e) => set({ preset: 'custom', from: e.currentTarget.value, to: r.to })} /></label>
      <label class="f">Au<input type="date" value=${r.to} onInput=${(e) => set({ preset: 'custom', to: e.currentTarget.value, from: r.from })} /></label>
    </div>
    <label class="f">Joueur ${sel('player', html`<option value="all">Toute l'orga</option><option value=${user.value.id}>Moi (${me.value.pseudo || ''})</option>${data.profiles.value.filter((p) => p.id !== user.value.id).map((p) => html`<option key=${p.id} value=${p.id}>${p.pseudo}</option>`)}`)}</label>
    <label class="f">Activité ${sel('act', html`<option value="all">Toutes</option>${ACTIVITIES.map((a) => html`<option key=${a} value=${a}>${a}</option>`)}`)}</label>
    <label class="f">Destination ${sel('dest', html`<option value="all">Toutes</option>${DEST.map((d) => html`<option key=${d.id} value=${d.id}>${d.label}</option>`)}`)}</label>
    <button type="button" class="link" onClick=${() => set({ ...DEF, from: daysAgo(29), to: localDate() })}>Remettre à zéro</button>
  <//>`;
}

function Overview() {
  const [f, setF] = useState(() => ({ ...DEF, ...store.get('dash-filters', {}) }));
  const set = (patch) => setF((o) => { const n = { ...o, ...patch }; store.set('dash-filters', n); return n; });
  const r = rangeOf(f);
  const keep = (g) => (f.player === 'all' || g.player_id === f.player) && (f.act === 'all' || g.activity === f.act) && (f.dest === 'all' || destOf(g) === f.dest);
  const base = data.gains.value.filter(keep);
  const list = base.filter((g) => g.earned_on >= r.from && g.earned_on <= r.to);
  const total = sum(list);
  const mins = list.reduce((t, g) => t + timed(g), 0);
  const timedSum = sum(list.filter((g) => timed(g) > 0));
  const players = new Set(list.map((g) => g.player_id)).size;
  const group = sum(list.filter((g) => !g.personal));
  const ranking = totalsByPlayer(list);

  // 12 derniers mois
  const months = [];
  const d0 = new Date(); d0.setDate(1);
  for (let i = 11; i >= 0; i--) { const d = new Date(d0.getFullYear(), d0.getMonth() - i, 1); months.push(localDate(d).slice(0, 7)); }
  const byMonth = (perso) => months.map((m) => sum(base.filter((g) => monthKey(g.earned_on) === m && !!g.personal === perso)));
  const mLabel = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');

  // mois en cours : cumul jour par jour + projection au rythme actuel
  const now = new Date();
  const ym = localDate(now).slice(0, 7);
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const today = now.getDate();
  const perDay = Array.from({ length: days }, (_, i) => sum(base.filter((g) => g.earned_on === `${ym}-${String(i + 1).padStart(2, '0')}`)));
  let acc = 0;
  const cumul = perDay.map((v, i) => { acc += v; return i < today ? acc : null; });
  const sofar = cumul[today - 1] || 0;
  const rate = sofar / today;
  const proj = perDay.map((_, i) => (i >= today - 1 ? Math.round(sofar + rate * (i - today + 1)) : null));
  const monthName = now.toLocaleDateString('fr-FR', { month: 'long' });

  const acts = [...SPECIALTIES.map((s) => s.id), 'Autre'].map((a) => ({ name: a, value: sum(list.filter((g) => (ACTIVITIES.includes(g.activity) ? g.activity : 'Autre') === a)), color: actColor(a) }));
  const C = chartColors();
  const dests = DEST.map((d) => ({ name: d.label, value: sum(list.filter((g) => destOf(g) === d.id)), color: C[d.tone] }));
  const periodTxt = f.preset === 'season' ? 'depuis le début de la saison' : f.preset === 'custom' ? `du ${new Date(`${r.from}T12:00`).toLocaleDateString('fr-FR')} au ${new Date(`${r.to}T12:00`).toLocaleDateString('fr-FR')}` : `sur ${PRESETS.find((x) => x.id === f.preset)?.label.replace(' j', ' jours')}`;

  return html`<div class="dash">
    <div class="dash-main">
      <div class="kpis">
        <${Kpi} tone="1" label="Total gagné" value=${fmtShort(total)} sub=${`aUEC ${periodTxt}`} />
        <${Kpi} tone="2" label="Tâches notées" value=${fmt(list.length)} sub=${list.length ? `${fmt(list.length / Math.max(1, players))} par joueur actif` : 'aucune'} />
        <${Kpi} tone="3" label="Moyenne par tâche" value=${fmtShort(list.length ? total / list.length : 0)} sub="aUEC" />
        <${Kpi} tone="4" label="Rendement" value=${mins ? fmtShort(timedSum / (mins / 60)) : '—'} sub=${mins ? 'aUEC / h sur les tâches avec horaires' : 'aucune tâche avec horaires'} />
        <${Kpi} tone="5" label="Pour le groupe" value=${fmtShort(group)} sub=${total ? `${Math.round((group / total) * 100)} % du total` : 'aUEC'} />
        <${Kpi} tone="6" label="Gains perso" value=${fmtShort(total - group)} sub=${total ? `${Math.round(((total - group) / total) * 100)} % du total` : 'aUEC'} />
        <${Kpi} tone="7" label="Meilleur joueur" value=${ranking[0] ? pseudo(ranking[0].id) : '—'} sub=${ranking[0] ? `${fmtShort(ranking[0].total)} aUEC · ${players} joueur${players > 1 ? 's' : ''} actif${players > 1 ? 's' : ''}` : ''} />
        <${Kpi} tone="8" label="Temps de jeu noté" value=${mins >= 60 ? `${fmt(Math.floor(mins / 60))} h` : `${mins} min`} sub=${mins >= 60 ? `et ${mins % 60} min` : 'sur les tâches avec horaires'} />
      </div>
      <${Panel} title="Gains des 12 derniers mois" aside="selon les filtres joueur, activité et destination">
        <${LineChart} label="Gains par mois, groupe et perso" labels=${months.map(mLabel)}
          tip=${(i) => cap(new Date(`${months[i]}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }))}
          series=${[{ name: 'Pour le groupe', color: C.group, values: byMonth(false) }, { name: 'Perso', color: C.perso, values: byMonth(true) }]} />
      <//>
      <${Panel} title=${`${cap(monthName)} : cumul et projection`} aside=${sofar ? `fin du mois à ce rythme : ${fmtShort(proj[days - 1])} aUEC` : 'rien de noté ce mois-ci'}>
        <${LineChart} label="Cumul du mois et projection" height=${200} labels=${perDay.map((_, i) => String(i + 1))}
          tip=${(i) => `${i + 1} ${monthName}`}
          series=${[{ name: 'Cumul du mois', color: C.perso, values: cumul }, { name: 'Projection', color: C.perso, values: proj, dash: true }]} />
      <//>
    </div>
    <div class="dash-mid">
      <${Panel} title="Par activité" aside=${periodTxt}><${Donut} label="Gains par activité" items=${acts} /><//>
      <${Panel} title="Destination des gains" aside=${periodTxt}><${Donut} label="Destination des gains" items=${dests} /><//>
    </div>
    <aside class="dash-side">
      <${Filters} f=${f} set=${set} />
      <${Panel} class="shortcuts" title="Raccourcis">
        <ul>
          ${bridge ? html`<li><button type="button" class="link" onClick=${openQuick}><${Icon} name="pencil" size=${16} />Noter un gain (saisie rapide)</button></li>` : null}
          <li><button type="button" class="link" onClick=${() => { homeTab.value = 'form'; }}><${Icon} name="plus" size=${16} />Formulaire « Tâche effectuée »</button></li>
          <li><button type="button" class="link" onClick=${() => { homeTab.value = 'ranking'; }}><${Icon} name="bars" size=${16} />Classement de l'orga</button></li>
        </ul>
      <//>
    </aside>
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
        ${ships.own.map((o) => { const x = roiOf(o.row); return html`<option key=${o.value} value=${o.value}>${o.label}${x.price ? ` · ${roiText(x.earned, x.price)}` : ''}</option>`; })}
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
    const r = await run({ t: 'update', table: 'goal_contributions', row: { status: ok ? 'confirmed' : 'rejected' }, match: { id: c.id }, label: ok ? 'don confirmé' : 'don refusé' });
    if (!r.ok) { toast(r.error?.message || 'Erreur', true); return; }
    toast(`${ok ? 'Don confirmé, merci ! 🎉' : 'Don refusé'}${r.offline ? ' (envoyé dès que la base répond)' : ''}`);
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
    // actions des officiers (page Admin)
    case 'admin_role': return ['🛡', a.title === 'member' ? html`${W} a remis ${by(a.by_id)} simple membre` : html`${W} a nommé ${by(a.by_id)} ${a.title === 'admin' ? 'admin' : 'officier'}`];
    case 'admin_balance': return ['⚖', html`${W} a corrigé le solde de ${by(a.by_id)} : ${d.old != null ? `${fmt(d.old)} → ` : ''}${html`<strong class="money">${fmt(a.amount || 0)} aUEC</strong>`}${d.reason ? html` ${m(`(${d.reason})`)}` : ''}`];
    case 'admin_banned': return ['⛔', html`${W} a bloqué le compte de ${by(a.by_id)}`];
    case 'admin_unbanned': return ['✅', html`${W} a débloqué le compte de ${by(a.by_id)}`];
    case 'admin_member_created': return ['👋', html`${W} a créé le compte de ${a.title ? html`<strong>${a.title}</strong>` : by(a.by_id)}`];
    case 'admin_password_reset': return ['🔑', html`${W} a réinitialisé le mot de passe de ${by(a.by_id)}`];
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

const TABS = [{ id: 'overview', label: 'Vue d\'ensemble' }, { id: 'ranking', label: 'Classement' }, { id: 'form', label: 'Noter une tâche' }];
export function Home() {
  const tab = TABS.some((t) => t.id === homeTab.value) ? homeTab.value : 'overview';
  const pick = (t) => { homeTab.value = t; store.setRaw('home-tab', t); };
  return html`<div class="home">
    <div class="home-head">
      <div><h1>Tableau de bord de l'orga</h1><p class="muted">Tout ce que SARK MAGELAN a gagné, filtrable par période, joueur et activité.</p></div>
      <div class="tabs" role="tablist">${TABS.map((t) => html`<button key=${t.id} type="button" role="tab" aria-selected=${tab === t.id} class=${tab === t.id ? 'on' : ''} onClick=${() => pick(t.id)}>${t.label}</button>`)}</div>
    </div>
    <${Donations} />
    ${tab === 'overview' ? html`<${Overview} />`
      : tab === 'ranking' ? html`<div class="home-grid"><${Leaderboard} /><${News} /></div>`
      : html`<div class="home-grid"><${GainForm} /><div class="home-side"><${Leaderboard} /></div></div>`}
  </div>`;
}
