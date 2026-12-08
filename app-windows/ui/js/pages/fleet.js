// Flotte de l'orga : tous les vaisseaux des membres regroupés par modèle, filtres, rentabilité de ma flotte
// et demandes de location entre membres (prix fixe ou part des gains, quand les deux sont en jeu)
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, toast, live, missing, openModal, closeModal, openProfile, pseudo } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import {
  activeFleet, fleetModels, fleetKey, activeRentalOf, timeLeft, inGame, roiOf, safeUrl, imgSrc, RENT_HOURS, hLabel,
} from '../lib/rules.js';
import { fmt, parseAmount, store, dateTime } from '../lib/util.js';
import { Panel, Empty, Kpi, Who, Icon } from '../ui/kit.js';
import { Roi } from './profile.js';

const uid = () => user.value?.id;

// ---------------------------------------------------------------- demande de location
function RentForm({ row, owner }) {
  const [mode, setMode] = useState('fixed');
  const [amount, setAmount] = useState('');
  const [share, setShare] = useState('20');
  const [hours, setHours] = useState('3');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const n = parseAmount(amount);
    const pct = parseInt(share, 10);
    if (mode === 'fixed' && !(n > 0)) { toast('Indique le prix de la location (ex : 150k)', true); return; }
    if (mode === 'share' && !(pct >= 1 && pct <= 90)) { toast('La part doit être entre 1 et 90 %', true); return; }
    if (mode === 'fixed' && n > (Number(me.value.balance) || 0)) { toast(`Tu n'as que ${fmt(me.value.balance || 0)} aUEC sur ton compte`, true); return; }
    setBusy(true);
    const r = await run({
      t: 'rpc', fn: 'request_ship_rental', label: `demande de location du ${row.ship_name}`,
      args: { p_fleet: row.id, p_mode: mode, p_amount: mode === 'fixed' ? Math.round(n) : null, p_share: mode === 'share' ? pct : null, p_hours: Number(hours), p_message: msg.trim() || null },
    });
    setBusy(false);
    if (!r.ok) { toast(/request_ship_rental/i.test(String(r.error?.message)) ? 'Lance le script SQL « base complète » pour activer les locations.' : r.error?.message || 'Demande impossible', true); return; }
    closeModal();
    toast(`Demande envoyée à ${owner.pseudo} 🔑`);
    reloadSoon(300);
  };
  return html`<form class="rent-form" onSubmit=${submit}>
    <div class="seg" role="group" aria-label="Paiement">
      <button type="button" class=${mode === 'fixed' ? 'on' : ''} aria-pressed=${mode === 'fixed'} onClick=${() => setMode('fixed')}>💰 Prix fixe</button>
      <button type="button" class=${mode === 'share' ? 'on' : ''} aria-pressed=${mode === 'share'} onClick=${() => setMode('share')}>📈 Part de mes gains</button>
    </div>
    ${mode === 'fixed'
      ? html`<label class="f">Prix de la location (aUEC)<input type="text" inputmode="decimal" placeholder="ex : 150k" data-autofocus value=${amount} onInput=${(e) => setAmount(e.currentTarget.value)} /></label>`
      : html`<label class="f">Part de mes gains pour ${owner.pseudo} (%)<input type="number" min="1" max="90" value=${share} onInput=${(e) => setShare(e.currentTarget.value)} /></label>`}
    <label class="f">Durée<select value=${hours} onChange=${(e) => setHours(e.currentTarget.value)}>${RENT_HOURS.map((h) => html`<option key=${h} value=${String(h)}>${hLabel(h)}</option>`)}</select></label>
    <label class="f">Message <small class="muted">(optionnel)</small><input type="text" maxlength="150" placeholder="ex : pour un run de cargo vers Area 18" value=${msg} onInput=${(e) => setMsg(e.currentTarget.value)} /></label>
    <p class="modal-text">${mode === 'fixed'
      ? `Prix fixe : retiré de ton solde (${fmt(me.value.balance || 0)} aUEC) et ajouté à celui de ${owner.pseudo} quand il accepte.`
      : `Part des gains : pendant la location, choisis ce vaisseau dans « Vaisseau utilisé » en notant tes tâches ; ${owner.pseudo} reçoit automatiquement sa part.`}</p>
    <div class="modal-actions"><button type="button" class="btn btn-ghost" onClick=${closeModal}>Annuler</button><button type="submit" class="btn btn-primary" disabled=${busy}>${busy ? 'Envoi…' : 'Envoyer la demande'}</button></div>
  </form>`;
}
/** demander à louer un vaisseau d'un membre (les deux doivent être en jeu, comme sur le site) */
export function requestRental(row) {
  const owner = data.profiles.value.find((p) => p.id === row.owner_id);
  if (!owner) return;
  if (!live.value) { toast('La demande de location part tout de suite chez le propriétaire : il faut que la base réponde.', true); return; }
  if (!inGame(me.value)) { toast('La location n\'est possible que si vous êtes en jeu tous les deux : lance Star Citizen (l\'appli le détecte toute seule).', true); return; }
  if (!inGame(owner)) { toast(`${owner.pseudo} n'est pas en jeu en ce moment : la location n'est possible que si vous êtes connectés tous les deux.`, true); return; }
  openModal({ title: `Louer le ${row.ship_name} de ${owner.pseudo}`, body: () => html`<${RentForm} row=${row} owner=${owner} />` });
}

/** sur une carte : locations en cours entre membres, ou boutons pour demander à louer */
function RentLines({ m }) {
  const rows = activeFleet().filter((r) => fleetKey(r) === m.key && !r.rental_end);
  const out = [];
  const asked = new Set();
  const meInGame = inGame(me.value);
  for (const r of rows) {
    const act = activeRentalOf(r.id);
    if (act) {
      // propriétaire déjà affiché juste au-dessus : on ne le répète que si plusieurs membres ont ce modèle
      const whose = m.owners.size > 1 ? `Celui de ${pseudo(r.owner_id)} est loué` : 'Loué';
      out.push(html`<div key=${`a${r.id}`} class="rent-chip">🔑 ${whose} à <strong>${act.renter_id === uid() ? 'toi' : pseudo(act.renter_id)}</strong> · encore <b>${timeLeft(act.ends_at)}</b></div>`);
      continue;
    }
    if (r.owner_id === uid() || asked.has(r.owner_id)) continue;
    asked.add(r.owner_id);
    // demande déjà envoyée (la base refuse d'en faire une deuxième) : on attend la réponse du propriétaire
    if (data.rentals.value.some((x) => x.fleet_id === r.id && x.status === 'pending' && x.renter_id === uid())) {
      out.push(html`<div key=${`w${r.id}`} class="rent-chip wait">⏳ Demande envoyée à ${pseudo(r.owner_id)}, en attente de sa réponse</div>`);
      continue;
    }
    const owner = data.profiles.value.find((p) => p.id === r.owner_id);
    const both = meInGame && inGame(owner);
    out.push(html`<button key=${`b${r.id}`} type="button" class=${`btn btn-sm btn-ghost rent-ask ${both ? '' : 'off'}`} onClick=${() => requestRental(r)}
      title=${both ? 'Demander à louer ce vaisseau' : 'Possible seulement quand vous êtes tous les deux en jeu'}>🔑 Louer à ${owner?.pseudo || '???'}</button>`);
  }
  return out.length ? html`<div class="fl-rent">${out}</div>` : null;
}

function ShipImg({ url }) {
  const [broken, setBroken] = useState(false);
  const u = safeUrl(url);
  return u && !broken ? html`<img src=${imgSrc(u)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${() => setBroken(true)} />` : html`<span class="fl-noimg">🚀</span>`;
}

function FleetCard({ m }) {
  return html`<article class="fl-card">
    <div class="fl-img"><${ShipImg} url=${m.image} />${m.count > 1 ? html`<span class="fl-count">×${m.count}</span>` : null}</div>
    <div class="fl-body">
      <div class="fl-maker">${m.maker}</div>
      <div class="fl-name">${m.name}</div>
      ${m.roles.length ? html`<div class="fl-roles">${m.roles.slice(0, 3).map((r) => html`<span key=${r} class="chip">${r}</span>`)}</div>` : null}
      ${m.scu ? html`<div class="muted small">📦 ${fmt(m.scu)} SCU</div>` : null}
      ${m.rentals.map((r) => html`<div key=${r.id} class="rent-chip">🔑 ${m.count > 1 ? html`<${Who} id=${r.owner_id} strong=${false} /> : ` : ''}loué en jeu, reste <b>${timeLeft(r.rental_end)}</b> <span class="muted">(jusqu'au ${dateTime(r.rental_end)})</span></div>`)}
      <div class="fl-owners">${[...m.owners.entries()].map(([id, n]) => {
        const p = data.profiles.value.find((x) => x.id === id);
        return html`<button key=${id} type="button" class=${`owner ${id === uid() ? 'me' : ''}`} title="Voir le profil" onClick=${() => openProfile(id)}>${inGame(p) ? html`<i class="dot on" title="En jeu"></i>` : null}<${Who} id=${id} strong=${false} />${n > 1 ? ` ×${n}` : ''}</button>`;
      })}</div>
      <${RentLines} m=${m} />
    </div>
  </article>`;
}

function MyRoi() {
  const rows = data.fleet.value.filter((r) => r.owner_id === uid() && !r._pending).slice().sort((a, b) => (roiOf(b).pct ?? -1) - (roiOf(a).pct ?? -1));
  if (!rows.length) return null;
  return html`<${Panel} class="fl-roi" title="Rentabilité de ma flotte" aside="gains des tâches notées avec chaque vaisseau ÷ prix payé">
    <ul class="pr-fleet mine">${rows.map((r) => html`<li key=${r.id}>
      <span class="mf-thumb"><${ShipImg} url=${r.image_url} /></span>
      <span class="mf-name"><strong>${r.ship_name}</strong><small class="muted">${roiOf(r).tasks} tâche${roiOf(r).tasks > 1 ? 's' : ''}</small><${Roi} r=${r} mine /></span>
    </li>`)}</ul>
  <//>`;
}

const DEF = { q: '', owner: '', role: '', sort: 'count' };
export function Fleet() {
  const [f, setF] = useState(() => ({ ...DEF, ...store.get('fleet-filters', {}), q: '' }));
  const set = (patch) => setF((o) => { const n = { ...o, ...patch }; store.set('fleet-filters', { owner: n.owner, sort: n.sort }); return n; });
  if (missing.value.fleet) return html`<div class="page"><${Empty}>Lance le script SQL « base complète » pour activer la flotte.<//></div>`;
  const all = activeFleet();
  const models = fleetModels(all);
  const owners = new Set(all.map((r) => r.owner_id));
  const scu = all.reduce((t, r) => t + (Number(r.scu) || 0), 0);
  const roleCount = new Map();
  all.forEach((r) => (r.roles || []).forEach((x) => roleCount.set(x, (roleCount.get(x) || 0) + 1)));
  const owner = owners.has(f.owner) ? f.owner : '';
  const q = f.q.trim().toLowerCase();
  const rows = all.filter((r) => (!owner || r.owner_id === owner) && (!f.role || (r.roles || []).includes(f.role)) && (!q || `${r.ship_name} ${r.maker || ''}`.toLowerCase().includes(q)));
  const list = fleetModels(rows);
  if (f.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  else if (f.sort === 'scu') list.sort((a, b) => b.scu - a.scu || a.name.localeCompare(b.name, 'fr'));
  else list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr'));
  const meId = uid();
  return html`<div class="page fleet">
    <div class="home-head">
      <div><h1>Flotte de l'orga</h1><p class="muted">Tous les vaisseaux des membres. Clique sur un propriétaire pour voir son profil ; quand vous êtes tous les deux en jeu, tu peux lui demander à louer son vaisseau.</p></div>
      <button type="button" class="btn btn-primary" onClick=${() => openProfile(null, { edit: true, focus: 'fleet' })}><${Icon} name="plus" size=${16} /> Ajouter mes vaisseaux</button>
    </div>
    <div class="kpis fl-kpis">
      <${Kpi} tone="1" label="Vaisseaux" value=${fmt(all.length)} sub=${`${models.length} modèle${models.length > 1 ? 's' : ''} différent${models.length > 1 ? 's' : ''}`} />
      <${Kpi} tone="5" label="Capacité cargo totale" value=${`${fmt(scu)} SCU`} sub="tous vaisseaux confondus" />
      <${Kpi} tone="7" label="Membres équipés" value=${fmt(owners.size)} sub=${`sur ${data.profiles.value.length} membre${data.profiles.value.length > 1 ? 's' : ''}`} />
      <${Kpi} tone="4" label="Locations en cours" value=${fmt(data.rentals.value.filter((r) => r.status === 'active' && new Date(r.ends_at) > new Date()).length)} sub="entre membres" />
    </div>
    <${Panel} class="fl-panel" title="Vaisseaux" aside=${list.length !== models.length ? `${list.length} modèle${list.length > 1 ? 's' : ''} affiché${list.length > 1 ? 's' : ''}` : null}>
      <div class="fl-tools">
        <input type="search" placeholder="Chercher un vaisseau…" value=${f.q} onInput=${(e) => set({ q: e.currentTarget.value })} aria-label="Chercher un vaisseau" />
        <select value=${owner} onChange=${(e) => set({ owner: e.currentTarget.value })} aria-label="Propriétaire">
          <option value="">Tous les membres</option>
          ${owners.has(meId) ? html`<option value=${meId}>Ma flotte</option>` : null}
          ${data.profiles.value.filter((p) => owners.has(p.id) && p.id !== meId).map((p) => html`<option key=${p.id} value=${p.id}>${p.pseudo}</option>`)}
        </select>
        <select value=${f.sort} onChange=${(e) => set({ sort: e.currentTarget.value })} aria-label="Tri">
          <option value="count">Les plus nombreux</option><option value="name">Nom (A → Z)</option><option value="scu">Plus grande soute</option>
        </select>
      </div>
      ${roleCount.size ? html`<div class="fl-chips" role="group" aria-label="Rôles">${[...roleCount.entries()].sort((a, b) => b[1] - a[1]).map(([r, n]) => html`<button key=${r} type="button" class=${`pick ${f.role === r ? 'on' : ''}`} aria-pressed=${f.role === r} onClick=${() => set({ role: f.role === r ? '' : r })}>${r} <b>${n}</b></button>`)}</div>` : null}
      ${list.length ? html`<div class="fl-grid">${list.map((m) => html`<${FleetCard} key=${m.key} m=${m} />`)}</div>`
        : html`<${Empty}>${all.length ? 'Aucun vaisseau ne correspond à ces filtres.' : 'La flotte est vide. Ajoute tes vaisseaux avec le bouton « Ajouter mes vaisseaux ».'}<//>`}
    <//>
    ${owner === meId ? html`<${MyRoi} />` : null}
  </div>`;
}
