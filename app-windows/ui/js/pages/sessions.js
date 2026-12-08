// Sessions planifiées : proposer une sortie, présent / peut-être / absent, annulation
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, toast, ask, isOfficer, missing } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import { rsvpsOf, myRsvp, eventEnd, eventsNotOver, eventsPast } from '../lib/rules.js';
import { prefs } from '../lib/desk.js';
import { bridge } from '../lib/bridge.js';
import { SPECIALTIES, specById, localDate } from '../lib/util.js';
import { Panel, Empty, Who } from '../ui/kit.js';

const RSVP = { yes: { label: 'Présent', icon: '✅' }, maybe: { label: 'Peut-être', icon: '🤔' }, no: { label: 'Absent', icon: '❌' } };
const uid = () => user.value?.id;
const kept = (r) => (r.offline ? ' (gardé : envoyé dès que la base répond)' : '');

function Countdown({ e }) {
  const now = Date.now();
  const start = new Date(e.starts_at).getTime();
  const end = eventEnd(e).getTime();
  if (e.canceled) return html`<span class="tag bad">Annulée</span>`;
  if (now >= start && now < end) return html`<span class="tag ok">En cours</span>`;
  if (now >= end) return html`<span class="tag">Terminée</span>`;
  const min = Math.round((start - now) / 60000);
  if (min < 60) return html`<span class="tag warn">dans ${min} min</span>`;
  if (min < 24 * 60) return html`<span class="tag warn">dans ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}</span>`;
  const d = Math.round(min / 1440);
  return html`<span class="tag">dans ${d} jour${d > 1 ? 's' : ''}</span>`;
}

async function answer(e, status) {
  const r = myRsvp(e.id) === status
    ? await run({ t: 'delete', table: 'event_rsvps', match: { event_id: e.id, player_id: uid() }, label: `réponse à « ${e.title} »` })
    : await run({ t: 'upsert', table: 'event_rsvps', onConflict: 'event_id,player_id', row: { event_id: e.id, player_id: uid(), status, updated_at: new Date().toISOString() }, label: `réponse à « ${e.title} »` });
  if (!r.ok) { toast(r.error?.message || 'Erreur', true); return; }
  if (r.offline) toast('Réponse gardée : envoyée dès que la base répond');
  reloadSoon(300);
}
async function cancelEvent(e) {
  if (!await ask({ title: 'Annuler cette session ?', text: 'Les participants la verront comme annulée.', ok: 'Annuler la session', danger: true })) return;
  const r = await run({ t: 'update', table: 'events', row: { canceled: true }, match: { id: e.id }, label: `session « ${e.title} » annulée` });
  if (!r.ok) toast(r.error?.message || 'Erreur', true); else toast(`Session annulée${kept(r)}`);
}
async function deleteEvent(e) {
  if (!await ask({ title: 'Supprimer cette session ?', text: 'Elle disparaît définitivement.', ok: 'Supprimer', danger: true })) return;
  const r = await run({ t: 'delete', table: 'events', match: { id: e.id }, label: `session « ${e.title} » supprimée` });
  if (!r.ok) toast(r.error?.message || 'Erreur', true);
}

function EventCard({ e }) {
  const d = new Date(e.starts_at);
  const sp = specById(e.activity);
  const rs = rsvpsOf(e.id);
  const yes = rs.filter((r) => r.status === 'yes');
  const maybe = rs.filter((r) => r.status === 'maybe');
  const no = rs.filter((r) => r.status === 'no');
  const mine = myRsvp(e.id);
  const full = e.max_players && yes.length >= e.max_players;
  const canEdit = e.created_by === uid() || isOfficer.value;
  const past = eventEnd(e) < new Date();
  const temp = String(e.id).startsWith('tmp');
  return html`<article class=${`ev ${e.canceled ? 'canceled' : ''} ${past ? 'past' : ''}`} style=${`--gc:${sp?.color || 'var(--amber)'}`}>
    <div class="ev-date">
      <span class="ev-day">${d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')}</span>
      <span class="ev-num">${d.getDate()}</span>
      <span class="ev-month">${d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}</span>
      <span class="ev-hour">${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
    </div>
    <div class="ev-body">
      <div class="ev-head"><h3>${sp ? `${sp.icon} ` : ''}${e.title}</h3><${Countdown} e=${e} /></div>
      <p class="muted small">Par <${Who} id=${e.created_by} strong=${false} /> · ${Math.round(((e.duration_min || 120) / 60) * 10) / 10} h${e.location ? ` · 📍 ${e.location}` : ''}${e.max_players ? ` · ${yes.length}/${e.max_players} places` : ''}</p>
      ${e.description ? html`<p class="ev-desc">${e.description}</p>` : null}
      <div class="ev-people">
        ${yes.length ? html`<span>✅ ${yes.map((r) => html`<${Who} key=${r.player_id} id=${r.player_id} strong=${false} />`)}</span>` : html`<span class="muted small">Personne n'a encore répondu « présent ».</span>`}
        ${maybe.length ? html`<span>🤔 ${maybe.map((r) => html`<${Who} key=${r.player_id} id=${r.player_id} strong=${false} />`)}</span>` : null}
        ${no.length ? html`<span class="muted">❌ ${no.length}</span>` : null}
      </div>
      ${temp ? html`<p class="muted small">⏳ Pas encore envoyée à la base.</p>`
        : e.canceled || past ? (canEdit ? html`<div class="row-btns"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => deleteEvent(e)}>Supprimer</button></div>` : null)
        : html`<div class="row-btns">
          ${Object.entries(RSVP).map(([k, v]) => html`<button type="button" key=${k} class=${`btn btn-sm ${mine === k ? 'btn-primary' : 'btn-ghost'}`} aria-pressed=${mine === k}
            disabled=${k === 'yes' && full && mine !== 'yes'} title=${k === 'yes' && full && mine !== 'yes' ? 'Complet' : null} onClick=${() => answer(e, k)}>${v.icon} ${v.label}</button>`)}
          ${canEdit ? html`<button type="button" class="btn btn-sm btn-ghost" onClick=${() => cancelEvent(e)}>Annuler</button>` : null}
        </div>`}
    </div>
  </article>`;
}

function NewEvent() {
  const blank = () => ({ title: '', activity: SPECIALTIES[0].id, date: localDate(), time: '21:00', duration: '120', location: '', description: '', max: '' });
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.currentTarget.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!f.date || !f.time) { toast('Indique la date et l\'heure', true); return; }
    const starts = new Date(`${f.date}T${f.time}`);
    if (starts < new Date(Date.now() - 3600000)) { toast('Cette date est déjà passée', true); return; }
    if (!f.title.trim()) { toast('Donne un titre à la session', true); return; }
    const row = {
      title: f.title.trim(), activity: f.activity, starts_at: starts.toISOString(), duration_min: Number(f.duration),
      location: f.location.trim() || null, description: f.description.trim() || null, max_players: Number(f.max) || null, created_by: uid(),
    };
    setBusy(true);
    // l'organisateur est présent d'office (action liée à la session créée)
    const r = await run({
      t: 'insert', table: 'events', row, label: `session « ${row.title} »`,
      follow: { t: 'upsert', table: 'event_rsvps', onConflict: 'event_id,player_id', ref: 'event_id', row: { player_id: uid(), status: 'yes', updated_at: new Date().toISOString() } },
    });
    setBusy(false);
    if (!r.ok) { toast(/events|relation|schema cache/i.test(String(r.error?.message)) ? 'Lance le script SQL « base complète » pour activer les sessions.' : r.error?.message || 'Erreur', true); return; }
    setF((o) => ({ ...blank(), activity: o.activity, date: o.date, time: o.time }));
    toast(`Session proposée 📅${kept(r)}`);
    reloadSoon(300);
  };
  return html`<form class="pn ev-form" onSubmit=${submit}>
    <h2 class="pn-h"><span>Proposer une session</span></h2>
    <label class="f">Titre<input type="text" maxlength="80" required placeholder="ex : Run salvage à Yela" value=${f.title} onInput=${set('title')} /></label>
    <label class="f">Activité<select value=${f.activity} onChange=${set('activity')}>${SPECIALTIES.map((s) => html`<option key=${s.id} value=${s.id}>${s.icon} ${s.label}</option>`)}<option value="Autre">🎲 Autre</option></select></label>
    <div class="f-row two">
      <label class="f">Date<input type="date" required value=${f.date} onInput=${set('date')} /></label>
      <label class="f">Heure<input type="time" required value=${f.time} onInput=${set('time')} /></label>
    </div>
    <div class="f-row two">
      <label class="f">Durée<select value=${f.duration} onChange=${set('duration')}>${[[60, '1 h'], [120, '2 h'], [180, '3 h'], [240, '4 h'], [360, '6 h']].map(([v, l]) => html`<option key=${v} value=${String(v)}>${l}</option>`)}</select></label>
      <label class="f">Places<input type="number" min="1" max="99" placeholder="illimité" value=${f.max} onInput=${set('max')} /></label>
    </div>
    <label class="f">Point de rendez-vous<input type="text" maxlength="80" placeholder="ex : Port Tressler, hangar 04" value=${f.location} onInput=${set('location')} /></label>
    <label class="f">Description<textarea rows="3" maxlength="600" placeholder="optionnel" value=${f.description} onInput=${set('description')}></textarea></label>
    <button type="submit" class="btn btn-primary" disabled=${busy}>${busy ? 'Envoi…' : 'Proposer la session'}</button>
    <p class="muted small">${bridge ? (prefs.value.reminders === false ? 'Rappels coupés dans « Mon appli ».' : 'L\'appli te rappelle tes sessions 15 min avant (notification Windows avec un bouton pour lancer le jeu).') : ''}</p>
  </form>`;
}

export function Sessions() {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 60000); return () => clearInterval(t); }, []); // comptes à rebours à jour
  if (missing.value.events) return html`<div class="page"><${Empty}>Lance le script SQL « base complète » pour activer les sessions.<//></div>`;
  const up = eventsNotOver();
  const past = eventsPast().slice(0, 15);
  return html`<div class="page sessions">
    <div class="home-head"><div><h1>Sessions</h1><p class="muted">Les sorties prévues par l'orga. Réponds pour que l'organisateur sache sur qui compter.</p></div></div>
    <div class="goals-layout">
      <div class="goals-main">
        ${up.length ? html`<div class="ev-list">${up.map((e) => html`<${EventCard} key=${e.id} e=${e} />`)}</div>` : html`<${Panel} title="À venir"><${Empty}>Aucune session prévue. Propose la première !<//><//>`}
        ${past.length ? html`<details class="goals-done"><summary>Sessions passées (${past.length})</summary><div class="ev-list">${past.map((e) => html`<${EventCard} key=${e.id} e=${e} />`)}</div></details>` : null}
      </div>
      <aside class="goals-side"><${NewEvent} /></aside>
    </div>
  </div>`;
}
