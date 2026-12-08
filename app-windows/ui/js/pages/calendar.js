// Calendrier de la semaine : les tâches d'un joueur jour par jour, les sessions de l'orga,
// et le glisser-déposer pour changer la date d'une tâche (gardé si la base est injoignable)
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, isOfficer, toast } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import { sum, goalById, rsvpsOf } from '../lib/rules.js';
import { fmt, fmtShort, localDate, minutesBetween, hhmm, fmtDuration, specById } from '../lib/util.js';
import { Kpi, Icon } from '../ui/kit.js';

const DAY_NAMES = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const uid = () => user.value?.id;
function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // lundi = 0
  return x;
}
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const minutesOf = (g) => (g.started_at && g.ended_at ? minutesBetween(hhmm(g.started_at), hhmm(g.ended_at)) || 0 : 0);
const dayLong = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
// une tâche se déplace si c'est la sienne (ou si on est officier) et qu'elle est déjà dans la base
const movable = (g) => (g.player_id === uid() || isOfficer.value) && !g._pending && typeof g.id === 'number';

async function moveGain(g, day) {
  if (!g || g.earned_on === day) return;
  if (!movable(g)) { toast(g._pending ? 'Cette tâche attend encore d\'être envoyée : tu pourras la déplacer ensuite.' : 'Seul le joueur (ou un officier) peut déplacer cette tâche.', true); return; }
  const r = await run({ t: 'update', table: 'gains', row: { earned_on: day }, match: { id: g.id }, label: `tâche « ${g.task || g.activity || 'gain'} » déplacée` });
  if (!r.ok) { toast(r.error?.message || 'Déplacement impossible', true); return; }
  toast(`Tâche déplacée au ${dayLong(day)}${r.offline ? ' (gardé : envoyé dès que la base répond)' : ''}`);
  reloadSoon(300);
}

function SessionCard({ e, player }) {
  const rs = rsvpsOf(e.id);
  const mine = rs.find((r) => r.player_id === player)?.status;
  const yes = rs.filter((r) => r.status === 'yes').length;
  const t = new Date(e.starts_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return html`<div class=${`kb-event ${mine === 'yes' ? 'going' : ''}`} title=${e.location ? `Rendez-vous : ${e.location}` : 'Session de l\'orga'}>
    <div class="kb-time"><${Icon} name="calendar" size=${14} /> ${t} · session</div>
    <div class="kb-name">${e.title}</div>
    <div class="kb-sub">${mine === 'yes' ? '✅ présent' : mine === 'maybe' ? '🤔 peut-être' : mine === 'no' ? '❌ absent' : `${yes} présent${yes > 1 ? 's' : ''}`}</div>
  </div>`;
}

function TaskCard({ g, drag, setDrag, iso }) {
  const min = minutesOf(g);
  const goal = goalById(g.goal_id);
  const ship = g.fleet_id ? data.fleet.value.find((r) => r.id === g.fleet_id)?.ship_name : null;
  const can = movable(g);
  // clavier : flèches gauche / droite pour changer de jour
  const onKey = (e) => {
    if (!can || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    moveGain(g, localDate(addDays(new Date(`${iso}T12:00:00`), e.key === 'ArrowLeft' ? -1 : 1)));
  };
  return html`<article class=${`kb-card ${g.personal ? 'personal' : ''} ${drag === g.id ? 'dragging' : ''} ${can ? 'can' : ''} ${g._pending ? 'pending' : ''}`}
    draggable=${can} tabindex="0" onKeyDown=${onKey}
    title=${[g.note, can ? 'Glisse la tâche sur un autre jour (ou flèches ← → au clavier) pour changer sa date' : null].filter(Boolean).join('\n')}
    onDragStart=${(e) => { if (!can) { e.preventDefault(); return; } setDrag(g.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(g.id)); }}
    onDragEnd=${() => setDrag(null)}>
    ${g.started_at ? html`<div class="kb-time"><${Icon} name="clock" size=${14} /> ${hhmm(g.started_at)} → ${hhmm(g.ended_at)} <span>${fmtDuration(min)}</span></div>` : null}
    <div class="kb-name">${g.task || g.activity || 'Gain'}</div>
    <div class="kb-amount">+${fmt(g.amount)} <small>aUEC</small>${min ? html` <span class="kb-sub">· ${fmtShort(g.amount / (min / 60))}/h</span>` : null}</div>
    <div class="kb-tags">
      ${g.activity ? html`<span class="chip">${specById(g.activity)?.icon || '🎲'} ${specById(g.activity)?.label || g.activity}</span>` : null}
      ${goal ? html`<span class="chip goal">🎯 ${goal.title}</span>` : null}
      ${g.personal ? html`<span class="chip perso">👤 Perso</span>` : null}
      ${ship ? html`<span class="chip">🚀 ${ship}</span>` : null}
      ${g._pending ? html`<span class="chip warn">en attente d'envoi</span>` : null}
    </div>
  </article>`;
}

export function Calendar() {
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const [sel, setSel] = useState(null);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const players = data.profiles.value;
  const player = sel && players.some((p) => p.id === sel) ? sel : uid();

  const days = [...Array(7)].map((_, i) => addDays(week, i));
  const iso = days.map((d) => localDate(d));
  const today = localDate();
  const rows = data.gains.value.filter((g) => g.player_id === player && g.earned_on >= iso[0] && g.earned_on <= iso[6]);
  const total = sum(rows);
  const timed = rows.filter((g) => minutesOf(g) > 0);
  const minutes = timed.reduce((t, g) => t + minutesOf(g), 0);
  const timedTotal = sum(timed);
  const events = data.events.value.filter((e) => !e.canceled);
  const thisWeek = iso[0] === localDate(mondayOf(new Date()));
  const who = player === uid() ? 'tes tâches' : `les tâches de ${players.find((p) => p.id === player)?.pseudo || '???'}`;

  const drop = (e, day) => {
    e.preventDefault();
    setOver(null);
    const id = Number(e.dataTransfer.getData('text/plain')) || drag;
    setDrag(null);
    moveGain(data.gains.value.find((g) => g.id === id), day);
  };

  return html`<div class="page calendar">
    <div class="home-head">
      <div><h1>Calendrier</h1><p class="muted">La semaine jour par jour : ${who} et les sessions de l'orga. Glisse une tâche sur un autre jour pour changer sa date.</p></div>
      <div class="cal-tools">
        <select value=${player} onChange=${(e) => setSel(e.currentTarget.value)} aria-label="Joueur">
          ${players.map((p) => html`<option key=${p.id} value=${p.id}>${p.id === uid() ? `Moi (${me.value.pseudo || p.pseudo})` : p.pseudo}</option>`)}
        </select>
        <div class="seg cal-nav" role="group" aria-label="Semaine">
          <button type="button" title="Semaine précédente" aria-label="Semaine précédente" onClick=${() => setWeek(addDays(week, -7))}><${Icon} name="chevron" size=${16} class="flip" /></button>
          <button type="button" class=${thisWeek ? 'on' : ''} onClick=${() => setWeek(mondayOf(new Date()))}>Cette semaine</button>
          <button type="button" title="Semaine suivante" aria-label="Semaine suivante" onClick=${() => setWeek(addDays(week, 7))}><${Icon} name="chevron" size=${16} /></button>
        </div>
      </div>
    </div>
    <p class="cal-week">Semaine du ${days[0].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} au ${days[6].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
    <div class="kpis cal-kpis">
      <${Kpi} tone="1" label="Gagné cette semaine" value=${fmtShort(total)} sub=${`${fmt(total)} aUEC`} />
      <${Kpi} tone="2" label="Tâches" value=${fmt(rows.length)} sub=${rows.length ? `${fmtShort(total / rows.length)} aUEC en moyenne` : 'aucune cette semaine'} />
      <${Kpi} tone="8" label="Temps de jeu noté" value=${minutes ? fmtDuration(minutes) : '—'} sub=${minutes ? `sur ${timed.length} tâche${timed.length > 1 ? 's' : ''} avec horaires` : 'ajoute des horaires aux tâches'} />
      <${Kpi} tone="4" label="Rendement" value=${minutes ? fmtShort(timedTotal / (minutes / 60)) : '—'} sub=${minutes ? 'aUEC par heure' : ''} />
    </div>
    <div class="kanban">
      ${days.map((d, i) => {
        const list = rows.filter((g) => g.earned_on === iso[i])
          .sort((a, b) => (hhmm(a.started_at) || '99').localeCompare(hhmm(b.started_at) || '99') || String(a.created_at).localeCompare(String(b.created_at)));
        const evs = events.filter((e) => localDate(new Date(e.starts_at)) === iso[i]).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
        const dayTotal = sum(list);
        return html`<section key=${iso[i]} class=${`kb-col ${iso[i] === today ? 'today' : ''} ${over === iso[i] ? 'over' : ''}`} aria-label=${dayLong(iso[i])}
          onDragOver=${(e) => { if (drag == null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== iso[i]) setOver(iso[i]); }}
          onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver((o) => (o === iso[i] ? null : o)); }}
          onDrop=${(e) => drop(e, iso[i])}>
          <header class="kb-head">
            <div><strong>${DAY_NAMES[i]}</strong> <span>${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span></div>
            ${dayTotal ? html`<span class="kb-total">${fmtShort(dayTotal)}</span>` : null}
          </header>
          <div class="kb-list">
            ${evs.map((e) => html`<${SessionCard} key=${`e${e.id}`} e=${e} player=${player} />`)}
            ${list.map((g) => html`<${TaskCard} key=${g.id} g=${g} drag=${drag} setDrag=${setDrag} iso=${iso[i]} />`)}
            ${!evs.length && !list.length ? html`<div class="kb-empty">—</div>` : null}
          </div>
        </section>`;
      })}
    </div>
    <p class="muted small">Astuce : glisse une tâche vers un autre jour pour changer sa date (ou sélectionne-la et utilise les flèches ← →). Tu peux déplacer tes tâches ; les officiers peuvent déplacer celles de tout le monde.</p>
  </div>`;
}
