// Historique : le journal d'activité de l'orga et tous les gains notés (filtre par joueur, suppression)
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, toast, ask, missing } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import { goalById } from '../lib/rules.js';
import { fmt, prettyDate, hhmm, timeAgo, specById, store } from '../lib/util.js';
import { Panel, Empty, Who, Icon } from '../ui/kit.js';
import { activityLine } from './home.js';

const uid = () => user.value?.id;
async function deleteGain(g) {
  if (!await ask({
    title: 'Supprimer ce gain ?',
    text: `${fmt(g.amount)} aUEC (« ${g.task || g.activity || 'gain'} », ${prettyDate(g.earned_on)}) sont retirés du solde de son joueur, de son expérience et de l'objectif éventuel.`,
    ok: 'Supprimer', danger: true,
  })) return;
  const r = await run({ t: 'delete', table: 'gains', match: { id: g.id }, label: 'gain supprimé' });
  if (!r.ok) { toast(r.error?.message || 'Suppression impossible', true); return; }
  toast(`Gain supprimé${r.offline ? ' (gardé : envoyé dès que la base répond)' : ''}`);
  reloadSoon(300);
}

function Feed({ player }) {
  const [n, setN] = useState(30);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 60000); return () => clearInterval(t); }, []); // « il y a … » à jour
  if (missing.value.activity) return html`<${Panel} class="hist-feed" title="Activité de l'orga"><${Empty}>Lance le script SQL « base complète » pour activer le journal d'activité.<//><//>`;
  const rows = data.activity.value.filter((a) => player === 'all' || a.actor_id === player || a.by_id === player);
  return html`<${Panel} class="news hist-feed" title="Activité de l'orga" aside="les 300 dernières actions">
    ${rows.length ? html`<ul class="act-list">${rows.slice(0, n).map((a) => {
      const [icon, text] = activityLine(a);
      return html`<li key=${a.id}><span class="act-ic">${icon}</span><span class="act-text">${text}</span><time title=${new Date(a.created_at).toLocaleString('fr-FR')}>${timeAgo(a.created_at)}</time></li>`;
    })}</ul>
    ${rows.length > n ? html`<p class="more"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => setN(n + 40)}>Voir plus</button></p>` : null}`
    : html`<${Empty}>Rien pour l'instant : les ajouts de projets, contributions et vaisseaux apparaîtront ici.<//>`}
  <//>`;
}

function Gains({ player }) {
  const [n, setN] = useState(100);
  const rows = data.gains.value.filter((g) => player === 'all' || g.player_id === player);
  const shown = rows.slice(0, n);
  return html`<${Panel} class="hist" title="Historique des gains" aside=${`${fmt(shown.length)} affiché${shown.length > 1 ? 's' : ''} sur ${fmt(rows.length)}`}>
    ${rows.length ? html`<div class="tbl-wrap"><table class="table hist-tbl">
      <thead><tr><th>Date</th><th>Joueur</th><th class="num">Montant</th><th>Tâche</th><th>Pour</th><th>Note</th><th aria-label="Actions"></th></tr></thead>
      <tbody>${shown.map((g) => html`<tr key=${g.id} class=${g._pending ? 'pending' : ''}>
        <td class="nowrap">${prettyDate(g.earned_on)}</td>
        <td><${Who} id=${g.player_id} strong=${false} /></td>
        <td class="num">${fmt(g.amount)}</td>
        <td>${g.task ? html`<strong>${g.task}</strong>${g.started_at ? html` <small class="muted">${hhmm(g.started_at)}–${hhmm(g.ended_at)}</small>` : null}<br />` : null}<small class="muted">${specById(g.activity)?.label || g.activity || ''}</small></td>
        <td>${g.personal ? html`<span class="chip perso">👤 Perso</span>` : goalById(g.goal_id)?.title || 'Cagnotte'}</td>
        <td class="g-note">${g.note || ''}${g._pending ? html`<small class="muted"> en attente d'envoi</small>` : null}</td>
        <td class="act-col">${g._pending ? null : html`<button type="button" class="ic-btn" title="Supprimer ce gain" onClick=${() => deleteGain(g)}><${Icon} name="close" size=${16} /></button>`}</td>
      </tr>`)}</tbody>
    </table></div>
    ${rows.length > n ? html`<p class="more"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => setN(n + 100)}>Afficher 100 de plus</button></p>` : null}`
    : html`<${Empty}>Aucun gain enregistré.<//>`}
  <//>`;
}

export function History() {
  const [player, setPlayer] = useState(() => store.raw('history-player', 'all') || 'all');
  const pick = (v) => { setPlayer(v); store.setRaw('history-player', v); };
  const profiles = data.profiles.value;
  const sel = player === 'all' || profiles.some((p) => p.id === player) ? player : 'all';
  return html`<div class="page history">
    <div class="home-head">
      <div><h1>Historique</h1><p class="muted">Tout ce qui s'est passé dans l'orga et chaque gain noté. Tout le monde peut supprimer un gain enregistré par erreur.</p></div>
      <select value=${sel} onChange=${(e) => pick(e.currentTarget.value)} aria-label="Joueur">
        <option value="all">Tous les joueurs</option>
        ${uid() ? html`<option value=${uid()}>Moi (${me.value.pseudo || ''})</option>` : null}
        ${profiles.filter((p) => p.id !== uid()).map((p) => html`<option key=${p.id} value=${p.id}>${p.pseudo}</option>`)}
      </select>
    </div>
    <div class="hist-layout">
      <${Gains} player=${sel} />
      <${Feed} player=${sel} />
    </div>
  </div>`;
}
