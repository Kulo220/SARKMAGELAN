// Statistiques : chiffres clés, gains et heures par semaine, rendement et gains par activité,
// gains par joueur, jours les plus actifs, saisons passées (mêmes calculs que la page Stats du site)
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, pseudo } from '../lib/store.js';
import { sum, currentSeason } from '../lib/rules.js';
import { fmt, fmtShort, localDate, minutesBetween, hhmm, specById, store } from '../lib/util.js';
import { Panel, Empty, Seg, Kpi } from '../ui/kit.js';
import { Columns, Bars, actColor } from '../ui/charts.js';

const PERIODS = [
  { id: 'season', label: 'Saison', title: 'Depuis le dernier wipe' },
  { id: '30', label: '30 j' },
  { id: '90', label: '90 j' },
  { id: 'all', label: 'Tout', title: 'Depuis le début' },
];
const DEF = { period: 'season', player: 'all', perso: true };
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const DAY_FULL = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

const hoursOf = (g) => (g.started_at && g.ended_at ? (minutesBetween(hhmm(g.started_at), hhmm(g.ended_at)) || 0) / 60 : 0);
const fmtH = (h) => { const m = Math.round(h * 60); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m} min`; };
const labelAct = (k) => specById(k)?.label || k;
function mondayIso(iso) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDate(d);
}
function startOf(period) {
  if (period === 'season') { const s = currentSeason(); return s ? localDate(new Date(s.started_at)) : '0000-00-00'; }
  if (period === '30' || period === '90') { const d = new Date(); d.setDate(d.getDate() - Number(period) + 1); return localDate(d); }
  return '0000-00-00';
}
const shortDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const longDate = (iso) => new Date(iso).toLocaleDateString('fr-FR');

function Seasons() {
  const cur = currentSeason();
  const done = data.seasons.value.filter((s) => s.ended_at && s.summary).sort((a, b) => b.ended_at.localeCompare(a.ended_at));
  return html`<${Panel} class="st-seasons" title="Saisons passées (wipes)" aside=${cur ? `saison en cours : ${cur.name}, depuis le ${longDate(cur.started_at)}` : null}>
    ${done.length ? done.map((s) => {
      const sm = s.summary || {};
      const pl = (sm.players || []).filter((p) => p.earned > 0 || p.balance > 0).sort((a, b) => b.earned - a.earned);
      return html`<details key=${s.id} class="season">
        <summary><strong>${s.name}</strong><span class="muted">du ${longDate(s.started_at)} au ${longDate(s.ended_at)}</span><span class="season-total">${fmt(sm.total)} aUEC · ${fmt(sm.tasks)} tâches</span></summary>
        <div class="tbl-wrap"><table class="table season-tbl">
          <thead><tr><th>#</th><th>Joueur</th><th class="num">Gagné</th><th class="num">Pour le groupe</th><th class="num">Tâches</th><th class="num">Solde au wipe</th></tr></thead>
          <tbody>${pl.length ? pl.map((p, i) => html`<tr key=${p.pseudo}><td class="rank">${i + 1}</td><td>${p.pseudo}</td><td class="num">${fmt(p.earned)}</td><td class="num">${fmt(p.group_earned)}</td><td class="num">${fmt(p.tasks)}</td><td class="num">${fmt(p.balance)}</td></tr>`) : html`<tr><td colspan="6" class="empty">Aucun gain sur cette saison.</td></tr>`}</tbody>
        </table></div>
        ${(sm.goals || []).length ? html`<p class="muted small">Objectifs : ${(sm.goals || []).map((g) => `${g.completed ? '✓' : '○'} ${g.title}`).join(' · ')}</p>` : null}
      </details>`;
    }) : html`<${Empty}>Aucune saison clôturée. Un officier peut clôturer la saison au prochain wipe (page Admin du site).<//>`}
  <//>`;
}

export function Stats() {
  const [f, setF] = useState(() => ({ ...DEF, ...store.get('stats-filters', {}) }));
  const set = (patch) => setF((o) => { const n = { ...o, ...patch }; store.set('stats-filters', n); return n; });
  const players = data.profiles.value;
  const player = f.player === 'all' || players.some((p) => p.id === f.player) ? f.player : 'all';

  const start = startOf(f.period);
  const rows = data.gains.value.filter((g) => g.earned_on >= start && (player === 'all' || g.player_id === player) && (f.perso || !g.personal));
  const total = sum(rows);
  const timed = rows.filter((g) => hoursOf(g) > 0);
  const hours = timed.reduce((t, g) => t + hoursOf(g), 0);
  const rate = hours ? sum(timed) / hours : 0;

  // par activité : total, et rendement sur les tâches avec horaires (au moins 15 min notées)
  const byAct = new Map();
  for (const g of rows) {
    const k = g.activity || 'Autre';
    const o = byAct.get(k) || { total: 0, tasks: 0, timedTotal: 0, hours: 0 };
    o.total += Number(g.amount); o.tasks++;
    const h = hoursOf(g);
    if (h) { o.timedTotal += Number(g.amount); o.hours += h; }
    byAct.set(k, o);
  }
  const rates = [...byAct.entries()].filter(([, o]) => o.hours >= 0.25)
    .map(([k, o]) => ({ label: labelAct(k), value: o.timedTotal / o.hours, color: actColor(k) || actColor('Autre'), tip: `${labelAct(k)} : ${fmt(o.timedTotal / o.hours)} aUEC/h, ${fmtH(o.hours)} sur ${o.tasks} tâche${o.tasks > 1 ? 's' : ''}` }))
    .sort((a, b) => b.value - a.value);
  const acts = [...byAct.entries()]
    .map(([k, o]) => ({ label: labelAct(k), value: o.total, color: actColor(k) || actColor('Autre'), tip: `${labelAct(k)} : ${fmt(o.total)} aUEC sur ${o.tasks} tâche${o.tasks > 1 ? 's' : ''}` }))
    .sort((a, b) => b.value - a.value);
  const byPlayer = new Map();
  rows.forEach((g) => byPlayer.set(g.player_id, (byPlayer.get(g.player_id) || 0) + Number(g.amount)));
  const ranking = [...byPlayer.entries()].map(([id, v]) => ({ label: pseudo(id), value: v, tip: `${pseudo(id)} : ${fmt(v)} aUEC` })).sort((a, b) => b.value - a.value);

  // semaines : jusqu'à 16, à partir de la première avec des données
  const weeks = new Map();
  const weekHours = new Map();
  rows.forEach((g) => {
    const w = mondayIso(g.earned_on);
    weeks.set(w, (weeks.get(w) || 0) + Number(g.amount));
    const h = hoursOf(g);
    if (h) weekHours.set(w, (weekHours.get(w) || 0) + h);
  });
  const keys = [];
  { const d = new Date(`${mondayIso(localDate())}T12:00:00`); for (let i = 0; i < 16; i++) { keys.unshift(localDate(d)); d.setDate(d.getDate() - 7); } }
  const first = [...weeks.keys()].sort()[0];
  const shown = first ? keys.filter((k) => k >= mondayIso(first)) : keys.slice(-8);
  const wk = shown.length >= 2 ? shown : keys.slice(-4);

  const byDay = [0, 0, 0, 0, 0, 0, 0];
  rows.forEach((g) => { byDay[(new Date(`${g.earned_on}T12:00:00`).getDay() + 6) % 7] += Number(g.amount); });

  const best = rates[0];
  const who = player === 'all' ? 'l\'orga' : player === user.value?.id ? 'toi' : pseudo(player);
  return html`<div class="page stats">
    <div class="home-head">
      <div><h1>Statistiques</h1><p class="muted">Ce que gagne ${who}, dans quelles activités et à quel rythme. Survole un graphique pour le détail.</p></div>
      <div class="st-tools">
        <${Seg} value=${f.period} options=${PERIODS} onChange=${(p) => set({ period: p })} label="Période" />
        <select value=${player} onChange=${(e) => set({ player: e.currentTarget.value })} aria-label="Joueur">
          <option value="all">Tout le groupe</option>
          ${user.value ? html`<option value=${user.value.id}>Moi (${me.value.pseudo || ''})</option>` : null}
          ${players.filter((p) => p.id !== user.value?.id).map((p) => html`<option key=${p.id} value=${p.id}>${p.pseudo}</option>`)}
        </select>
        <label class="check"><input type="checkbox" checked=${f.perso} onChange=${(e) => set({ perso: e.currentTarget.checked })} /> Gains perso inclus</label>
      </div>
    </div>
    <div class="kpis st-kpis">
      <${Kpi} tone="1" label="Argent gagné" value=${fmtShort(total)} sub=${`${fmt(total)} aUEC`} />
      <${Kpi} tone="2" label="Tâches" value=${fmt(rows.length)} sub=${rows.length ? `${fmtShort(total / rows.length)} aUEC en moyenne` : 'aucune sur cette période'} />
      <${Kpi} tone="8" label="Heures notées" value=${hours ? fmtH(hours) : '—'} sub=${hours ? `sur ${timed.length} tâche${timed.length > 1 ? 's' : ''} avec horaires` : 'ajoute des horaires aux tâches'} />
      <${Kpi} tone="4" label="Rendement moyen" value=${rate ? fmtShort(rate) : '—'} sub=${rate ? 'aUEC par heure' : 'ajoute des horaires aux tâches'} />
      <${Kpi} tone="3" label="Activité la plus rentable" value=${best ? best.label : '—'} sub=${best ? `${fmtShort(best.value)} aUEC/h` : 'pas encore assez d\'horaires'} />
      <${Kpi} tone="7" label="Meilleur contributeur" value=${ranking[0] ? ranking[0].label : '—'} sub=${ranking[0] ? `${fmtShort(ranking[0].value)} aUEC` : ''} />
    </div>
    <div class="st-grid">
      <${Panel} title="Gains par semaine" aside="aUEC">
        <${Columns} label="Gains par semaine" unit="aUEC" fmtVal=${fmtShort}
          data=${wk.map((k) => ({ label: shortDate(k), title: `Semaine du ${shortDate(k)}`, value: weeks.get(k) || 0, tip: `${fmt(weeks.get(k) || 0)} aUEC` }))} />
      <//>
      <${Panel} title="Rendement par activité" aside="aUEC par heure">
        <${Bars} label="Rendement par activité" data=${rates} empty="Ajoute l'heure de début et de fin à tes tâches pour voir le rendement." />
      <//>
      <${Panel} title="Gains par activité" aside="aUEC"><${Bars} label="Gains par activité" data=${acts} /><//>
      <${Panel} title="Gains par joueur" aside=${ranking.length > 12 ? '12 premiers, aUEC' : 'aUEC'}><${Bars} label="Gains par joueur" data=${ranking.slice(0, 12)} /><//>
      <${Panel} title="Heures de jeu notées par semaine" aside="heures">
        <${Columns} label="Heures de jeu par semaine" unit="" fmtVal=${fmtH} empty="Aucune tâche avec horaires sur cette période."
          data=${wk.map((k) => ({ label: shortDate(k), title: `Semaine du ${shortDate(k)}`, value: Math.round((weekHours.get(k) || 0) * 10) / 10, tip: `${fmtH(weekHours.get(k) || 0)} de jeu notées` }))} />
      <//>
      <${Panel} title="Jours les plus actifs" aside="aUEC gagnés selon le jour">
        <${Columns} label="Gains selon le jour de la semaine" unit="aUEC" fmtVal=${fmtShort}
          data=${DAYS.map((d, i) => ({ label: d, title: DAY_FULL[i], value: byDay[i], tip: `${fmt(byDay[i])} aUEC gagnés` }))} />
      <//>
    </div>
    <${Seasons} />
  </div>`;
}
