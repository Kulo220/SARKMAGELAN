// Bons plans : les méthodes des membres pour gagner de l'argent vite (gain par heure, mise, vaisseau, risque…)
// et les votes « ça marche » / « ne marche plus » après chaque patch, comme sur le site
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, isOfficer, toast, ask, pseudo, missing } from '../lib/store.js';
import { run } from '../lib/outbox.js';
import { reloadSoon } from '../lib/db.js';
import { fmt, fmtShort, parseAmount, store, timeAgo, SPECIALTIES, specById } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';

const RISK = { low: { label: 'Risque faible', cls: 'ok' }, medium: { label: 'Risque moyen', cls: 'warn' }, high: { label: 'Risque élevé', cls: 'bad' } };
const SORTS = [['top', 'Les mieux notés'], ['hour', 'Les plus rentables'], ['budget', 'Petit budget d\'abord'], ['new', 'Les plus récents']];
const kept = (r) => (r.offline ? ' (gardé : envoyé dès que la base répond)' : '');
const EMPTY = { title: '', activity: '', per_hour: '', budget: '', ship: '', location: '', risk: 'low', patch: '', body: '' };

function score(t, votes, uid) {
  const v = votes.filter((x) => x.tip_id === t.id);
  const up = v.filter((x) => x.value > 0).length;
  const down = v.filter((x) => x.value < 0).length;
  return { up, down, total: up - down, mine: v.find((x) => x.user_id === uid)?.value || 0 };
}

function TipForm({ tip, onDone }) {
  const [f, setF] = useState(() => (tip ? {
    ...EMPTY, ...Object.fromEntries(Object.entries(tip).filter(([k]) => k in EMPTY).map(([k, v]) => [k, v ?? ''])),
    per_hour: tip.per_hour ? fmt(tip.per_hour) : '', budget: tip.budget != null ? fmt(tip.budget) : '',
  } : EMPTY));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.currentTarget.value }));
  const amount = (raw) => { const t = String(raw || '').trim(); if (!t) return null; const n = parseAmount(t); return Number.isFinite(n) && n >= 0 ? Math.round(n) : NaN; };
  const submit = async (e) => {
    e.preventDefault();
    const row = {
      title: f.title.trim(), activity: f.activity || null, per_hour: amount(f.per_hour), budget: amount(f.budget),
      ship: f.ship.trim() || null, location: f.location.trim() || null, risk: f.risk || 'low', patch: f.patch.trim() || null, body: f.body.trim(),
    };
    if (row.title.length < 3) { setErr('Donne un titre d\'au moins 3 caractères.'); return; }
    if (row.body.length < 10) { setErr('Explique un peu plus comment faire (10 caractères minimum).'); return; }
    if (Number.isNaN(row.per_hour) || Number.isNaN(row.budget)) { setErr('Montant invalide : écris par exemple 250000, 250k ou 1,5M.'); return; }
    setBusy(true);
    const r = tip
      ? await run({ t: 'update', table: 'money_tips', row: { ...row, updated_at: new Date().toISOString() }, match: { id: tip.id }, label: `bon plan « ${row.title} »` })
      : await run({ t: 'insert', table: 'money_tips', row: { ...row, author_id: user.value.id }, label: `bon plan « ${row.title} »` });
    setBusy(false);
    if (!r.ok) { setErr(r.error?.message || 'Enregistrement impossible'); return; }
    toast(`${tip ? 'Bon plan modifié' : '💡 Bon plan publié, merci !'}${kept(r)}`);
    reloadSoon(300);
    onDone(!tip);
  };
  return html`<form class="pn tip-form" onSubmit=${submit}>
    <h2 class="pn-h"><span>${tip ? '✏ Modifier mon bon plan' : '💡 Partager un bon plan'}</span></h2>
    <div class="tip-grid">
      <label class="f tip-wide">Titre<input type="text" maxlength="100" required placeholder="ex : Missions de boîtes à Area18 en Cutlass" value=${f.title} onInput=${set('title')} /></label>
      <label class="f">Activité<select value=${f.activity} onChange=${set('activity')}><option value="">— Autre —</option>${SPECIALTIES.map((s) => html`<option key=${s.id} value=${s.id}>${s.icon} ${s.label}</option>`)}</select></label>
      <label class="f">Gain estimé par heure<input type="text" inputmode="decimal" placeholder="ex : 250k" value=${f.per_hour} onInput=${set('per_hour')} /></label>
      <label class="f">Mise de départ<input type="text" inputmode="decimal" placeholder="ex : 0 ou 1,5M" value=${f.budget} onInput=${set('budget')} /></label>
      <label class="f">Vaisseau conseillé<input type="text" maxlength="60" placeholder="ex : Drake Cutlass Black" value=${f.ship} onInput=${set('ship')} /></label>
      <label class="f">Où<input type="text" maxlength="80" placeholder="ex : Area18, ArcCorp" value=${f.location} onInput=${set('location')} /></label>
      <label class="f">Risque<select value=${f.risk} onChange=${set('risk')}>${Object.entries(RISK).map(([k, r]) => html`<option key=${k} value=${k}>${r.label}</option>`)}</select></label>
      <label class="f">Version du jeu<input type="text" maxlength="20" placeholder="ex : 4.4" value=${f.patch} onInput=${set('patch')} /></label>
      <label class="f tip-wide">Comment faire<textarea rows="7" maxlength="4000" required placeholder="Les étapes, les pièges à éviter, où vendre, combien de temps ça prend…" value=${f.body} onInput=${set('body')}></textarea></label>
    </div>
    ${err ? html`<p class="error">${err}</p>` : null}
    <div class="row-btns">
      <button type="submit" class="btn btn-primary" disabled=${busy}>${tip ? 'Enregistrer' : 'Publier'}</button>
      <button type="button" class="btn btn-ghost" onClick=${() => onDone(false)}>Annuler</button>
    </div>
  </form>`;
}

function Tip({ t, votes, uid, onEdit }) {
  const [open, setOpen] = useState(false);
  const s = score(t, votes, uid);
  const sp = specById(t.activity);
  const own = t.author_id === uid;
  const long = t.body.length > 420 || t.body.split('\n').length > 7;
  const risk = RISK[t.risk] || RISK.low;
  const outdated = s.down > s.up && s.down >= 2;
  const canEdit = own || isOfficer.value;
  const vote = async (value) => {
    if (own || t._pending) return;
    const cur = votes.find((x) => x.tip_id === t.id && x.user_id === uid);
    const r = cur && cur.value === value ? await run({ t: 'delete', table: 'tip_votes', match: { tip_id: t.id, user_id: uid }, label: 'vote' })
      : cur ? await run({ t: 'update', table: 'tip_votes', row: { value }, match: { tip_id: t.id, user_id: uid }, label: 'vote' })
      : await run({ t: 'insert', table: 'tip_votes', row: { tip_id: t.id, user_id: uid, value }, label: 'vote' });
    if (!r.ok) toast(r.error?.message || 'Vote impossible', true);
  };
  const del = async () => {
    if (!await ask({ title: `Supprimer le bon plan « ${t.title} » ?`, ok: 'Supprimer', danger: true })) return;
    const r = await run({ t: 'delete', table: 'money_tips', match: { id: t.id }, label: 'bon plan supprimé' });
    if (!r.ok) { toast(r.error?.message || 'Suppression impossible', true); return; }
    toast(`Bon plan supprimé${kept(r)}`);
  };
  return html`<article class=${`tip ${outdated ? 'outdated' : ''} ${t._pending ? 'pending' : ''}`}>
    <div class="tip-head">
      <h3>${t.title}</h3>
      ${t.per_hour ? html`<span class="tip-rate" title=${`${fmt(t.per_hour)} aUEC par heure (estimation de l'auteur)`}>~${fmtShort(t.per_hour)}<small>/h</small></span>` : null}
    </div>
    <div class="fl-roles">
      ${sp ? html`<span class="chip">${sp.icon} ${sp.label}</span>` : null}
      <span class="chip">💼 ${t.budget ? `Mise : ${fmtShort(t.budget)}` : t.budget === 0 ? 'Sans mise de départ' : 'Mise non précisée'}</span>
      ${t.ship ? html`<span class="chip">🚀 ${t.ship}</span>` : null}
      ${t.location ? html`<span class="chip">📍 ${t.location}</span>` : null}
      <span class=${`chip risk-${risk.cls}`}>${risk.label}</span>
      ${t.patch ? html`<span class="chip">🛠 Testé en ${t.patch}</span>` : null}
    </div>
    ${outdated ? html`<p class="tip-warn">⚠ Plusieurs joueurs disent que ça ne marche plus (patch ?)</p>` : null}
    <div class=${`tip-body ${long && !open ? 'clamp' : ''}`}>${t.body}</div>
    ${long ? html`<button type="button" class="link tip-more" onClick=${() => setOpen(!open)}>${open ? 'Réduire' : 'Lire la suite'}</button>` : null}
    <div class="tip-foot">
      <span class="muted small">par <strong>${pseudo(t.author_id) === '???' ? 'ancien membre' : pseudo(t.author_id)}</strong> · ${t._pending ? 'pas encore envoyé' : timeAgo(t.created_at)}${t.updated_at && t.created_at && t.updated_at.slice(0, 16) !== t.created_at.slice(0, 16) ? ` · modifié ${timeAgo(t.updated_at)}` : ''}</span>
      <span class="tip-votes">
        <button type="button" class=${`vote ${s.mine > 0 ? 'on up' : ''}`} disabled=${own} title=${own ? 'Tu ne peux pas voter pour ton propre bon plan' : 'J\'ai testé : ça marche'} onClick=${() => vote(1)}>👍 Ça marche <b>${s.up}</b></button>
        <button type="button" class=${`vote ${s.mine < 0 ? 'on down' : ''}`} disabled=${own} title=${own ? 'Tu ne peux pas voter pour ton propre bon plan' : 'Ne marche plus (patch, nerf…)'} onClick=${() => vote(-1)}>👎 Ne marche plus <b>${s.down}</b></button>
        ${canEdit && !t._pending ? html`<button type="button" class="ic-btn plain" title="Modifier" aria-label="Modifier" onClick=${() => onEdit(t.id)}><${Icon} name="pencil" size=${15} /></button>
          <button type="button" class="ic-btn" title="Supprimer" aria-label="Supprimer" onClick=${del}><${Icon} name="close" size=${15} /></button>` : null}
      </span>
    </div>
  </article>`;
}

export function Tips() {
  const uid = user.value?.id;
  const [ui, setUi] = useState(() => ({ q: '', activity: '', sort: 'top', mine: false, ...store.get('tips-ui', {}), q: '' }));
  const [form, setForm] = useState(null); // null, 'new' ou l'id du bon plan modifié
  const set = (p) => setUi((o) => { const n = { ...o, ...p }; const { q, ...keep } = n; store.set('tips-ui', keep); return n; });
  const tips = data.tips.value;
  const votes = data.tipVotes.value;
  const needle = ui.q.trim().toLowerCase();
  const by = {
    top: (a, b) => score(b, votes, uid).total - score(a, votes, uid).total || (b.per_hour || 0) - (a.per_hour || 0),
    hour: (a, b) => (b.per_hour || 0) - (a.per_hour || 0),
    budget: (a, b) => (a.budget ?? Infinity) - (b.budget ?? Infinity) || (b.per_hour || 0) - (a.per_hour || 0),
    new: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
  }[ui.sort] || (() => 0);
  const list = tips.filter((t) => (!ui.activity || t.activity === ui.activity) && (!ui.mine || t.author_id === uid)
    && (!needle || [t.title, t.body, t.ship, t.location, pseudo(t.author_id)].some((x) => String(x || '').toLowerCase().includes(needle)))).sort(by);
  const editing = typeof form === 'number' ? tips.find((t) => t.id === form) : null;
  return html`<div class="page tips">
    <div class="home-head">
      <div><h1>Bons plans</h1><p class="muted">Les méthodes des membres pour se faire de l'argent rapidement. Teste-les et vote : 👍 si ça marche, 👎 si ça ne marche plus après un patch.</p></div>
      ${form ? null : html`<button type="button" class="btn btn-primary" disabled=${missing.value.money_tips} onClick=${() => setForm('new')}><${Icon} name="plus" size=${16} /> Partager un bon plan</button>`}
    </div>
    ${missing.value.money_tips ? html`<p class="error">La base n'a pas encore les bons plans : un admin doit relancer le script SQL « base complète ».</p>` : null}
    ${form ? html`<${TipForm} key=${String(form)} tip=${editing} onDone=${(created) => { setForm(null); if (created) set({ sort: 'new' }); }} />` : null}
    <${Panel} title="Tous les bons plans" aside=${tips.length ? `${list.length} bon${list.length > 1 ? 's' : ''} plan${list.length > 1 ? 's' : ''}${list.length !== tips.length ? ` sur ${tips.length}` : ''}` : null}>
      <div class="tip-filters">
        <input type="search" placeholder="Chercher (ex : cargo, Cutlass, Area18)" value=${ui.q} onInput=${(e) => set({ q: e.currentTarget.value })} aria-label="Chercher un bon plan" />
        <select value=${ui.activity} onChange=${(e) => set({ activity: e.currentTarget.value })} aria-label="Activité"><option value="">Toutes les activités</option>${SPECIALTIES.map((s) => html`<option key=${s.id} value=${s.id}>${s.icon} ${s.label}</option>`)}</select>
        <select value=${ui.sort} onChange=${(e) => set({ sort: e.currentTarget.value })} aria-label="Trier">${SORTS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select>
        <label class="check"><input type="checkbox" checked=${ui.mine} onChange=${(e) => set({ mine: e.currentTarget.checked })} /> <span>Mes bons plans</span></label>
      </div>
      ${list.length ? html`<div class="tip-list">${list.map((t) => html`<${Tip} key=${t.id} t=${t} votes=${votes} uid=${uid} onEdit=${(id) => { setForm(id); setTimeout(() => document.querySelector('.tip-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); }} />`)}</div>`
        : html`<${Empty}>${tips.length ? 'Aucun bon plan ne correspond à ta recherche.' : 'Aucun bon plan pour l\'instant. Sois le premier à partager ta méthode !'}<//>`}
    <//>
  </div>`;
}
