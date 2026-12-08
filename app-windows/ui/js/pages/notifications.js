// Notifications : locations de vaisseaux, fiches de paie, votes… (tout est marqué lu à l'ouverture)
import { useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, toast, ask, missing, isAdmin, route } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import { hLabel } from '../lib/rules.js';
import { fmt, timeAgo, dateTime } from '../lib/util.js';
import { Empty, Icon } from '../ui/kit.js';

const ICON = { rental_request: '🔑', rental_accepted: '✅', rental_refused: '❌', rental_ended: '⏹', rental_share: '💰', payroll_pending: '📨', payslip: '💵', payroll_rejected: '❌', payroll_approved: '✅', allocation_reverted: '↩' };

async function respond(r, accept) {
  const x = await run({ t: 'rpc', fn: 'respond_ship_rental', args: { p_id: r.id, p_accept: accept }, label: accept ? 'location acceptée' : 'location refusée' });
  if (!x.ok) { toast(x.error?.message || 'Erreur', true); return; }
  toast(`${accept ? 'Location acceptée 🔑' : 'Demande refusée'}${x.offline ? ' (envoyé dès que la base répond)' : ''}`);
  reloadSoon(200);
}
async function endRental(r) {
  if (!await ask({ title: 'Terminer la location ?', text: `Le ${r.ship_name || 'vaisseau'} est rendu maintenant.`, ok: 'Terminer la location' })) return;
  const x = await run({ t: 'rpc', fn: 'cancel_ship_rental', args: { p_id: r.id }, label: 'fin de location' });
  if (!x.ok) { toast(x.error?.message || 'Erreur', true); return; }
  toast(`Location terminée${x.offline ? ' (envoyé dès que la base répond)' : ''}`);
  reloadSoon(200);
}

function RentalActions({ r }) {
  const label = { active: `✅ Acceptée · jusqu'au ${dateTime(r.ends_at)}`, refused: '❌ Refusée', canceled: '↩ Annulée', ended: '⏹ Terminée' };
  if (r.status !== 'pending') return html`<p class="muted small">${label[r.status] || r.status}</p>`;
  if (r.owner_id !== user.value.id) return html`<p class="muted small">En attente de réponse…</p>`;
  return html`<div class="nt-actions">
    <span class="muted small">${r.mode === 'fixed' ? html`Prix fixe : <b>${fmt(r.amount)} aUEC</b>` : html`Part des gains : <b>${r.share_pct} %</b>`} · ${hLabel(r.hours)}</span>
    <button type="button" class="btn btn-sm btn-primary" onClick=${() => respond(r, true)}>✅ Accepter</button>
    <button type="button" class="btn btn-sm btn-ghost" onClick=${() => respond(r, false)}>❌ Refuser</button>
  </div>`;
}

function Payslip({ pr }) {
  const meId = user.value.id;
  const mine = (pr.data?.people || []).find((x) => x.member === meId);
  if (!mine) return null;
  const transfers = (pr.data?.transfers || []).filter((t) => t.from === mine.name || t.to === mine.name);
  return html`<details class="payslip"><summary>Voir ma fiche de paie</summary>
    <table class="table"><tbody>
      <tr><td>Session</td><td class="num">${pr.title || '—'}</td></tr>
      <tr><td>Vente totale</td><td class="num">${fmt(pr.revenue)} aUEC</td></tr>
      ${mine.refund ? html`<tr><td>Frais remboursés</td><td class="num">${fmt(mine.refund)}</td></tr>` : null}
      ${mine.share != null ? html`<tr><td>Part du bénéfice${mine.pct != null ? ` (${String(mine.pct).replace('.', ',')} %)` : ''}</td><td class="num">${fmt(mine.share)}</td></tr>` : null}
      ${mine.explain ? html`<tr><td>Calcul</td><td class="num muted">${mine.explain}</td></tr>` : null}
      <tr class="total"><td>À recevoir</td><td class="num">${fmt(mine.total)} aUEC</td></tr>
    </tbody></table>
    ${mine.edited ? html`<p class="muted small">Montant ajusté par un admin.</p>` : null}
    ${pr.review_note ? html`<p class="muted small">Note de l'admin : ${pr.review_note}</p>` : null}
    ${transfers.map((t, i) => html`<p key=${i} class="small">💸 ${t.from === mine.name ? html`Tu donnes <b>${fmt(t.amount)}</b> à ${t.to}` : html`${t.from} te donne <b>${fmt(t.amount)}</b>`}</p>`)}
  </details>`;
}

function Extra({ n }) {
  const d = n.data || {};
  if (n.kind === 'rental_request') {
    const r = data.rentals.value.find((x) => x.id === d.rental_id);
    if (!r) return null;
    return html`${r.message ? html`<p class="nt-msg">« ${r.message} »</p>` : null}<${RentalActions} r=${r} />`;
  }
  if (['rental_accepted', 'rental_share'].includes(n.kind)) {
    const r = data.rentals.value.find((x) => x.id === d.rental_id);
    if (r && r.status === 'active' && new Date(r.ends_at) > new Date()) return html`<div class="nt-actions"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => endRental(r)}>⏹ Terminer la location</button></div>`;
    return null;
  }
  if (n.kind === 'payroll_pending') return isAdmin.value ? html`<div class="nt-actions"><button type="button" class="btn btn-sm" onClick=${() => { route.value = 'admin'; }}>Ouvrir dans Admin</button></div>` : null;
  if (n.kind === 'payslip') {
    const pr = data.payrolls.value.find((x) => x.id === d.payroll_id);
    return pr ? html`<${Payslip} pr=${pr} />` : null;
  }
  return null;
}

async function markAllRead() {
  await run({ t: 'update', table: 'notifications', row: { read_at: new Date().toISOString() }, match: { user_id: user.value.id }, isNull: ['read_at'], label: 'notifications lues' });
}
async function remove(id) {
  await run({ t: 'delete', table: 'notifications', match: { id }, label: 'notification supprimée' });
}
async function clearAll() {
  if (!await ask({ title: 'Tout supprimer ?', text: 'Toutes tes notifications seront effacées.', ok: 'Tout supprimer', danger: true })) return;
  await run({ t: 'delete', table: 'notifications', match: { user_id: user.value.id }, label: 'notifications supprimées' });
}

export function Notifications() {
  const meId = user.value.id;
  const list = data.notifications.value.filter((n) => n.user_id === meId).slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
  const hasUnread = list.some((n) => !n.read_at);
  useEffect(() => { if (hasUnread) markAllRead(); }, [hasUnread]);
  if (missing.value.notifications) return html`<div class="page"><${Empty}>Lance le script SQL « base complète » pour activer les notifications.<//></div>`;
  return html`<div class="page nt">
    <div class="page-head">
      <p class="muted">Locations de vaisseaux, fiches de paie et votes. Quand la fenêtre n'est pas devant toi, elles arrivent aussi en notification Windows, avec des boutons pour répondre sans ouvrir l'appli.</p>
      ${list.length ? html`<button type="button" class="btn btn-sm btn-ghost" onClick=${clearAll}>Tout supprimer</button>` : null}
    </div>
    ${list.length ? html`<ul class="nt-list">${list.map((n) => html`<li key=${n.id} class=${`nt-item ${n.read_at ? '' : 'unread'}`}>
        <span class="nt-ic">${ICON[n.kind] || '🔔'}</span>
        <div class="nt-body">
          <div class="nt-head"><strong>${n.title}</strong><small class="muted">${timeAgo(n.created_at)}</small></div>
          ${n.body ? html`<p class="muted">${n.body}</p>` : null}
          <${Extra} n=${n} />
        </div>
        <button type="button" class="ic-btn" title="Supprimer" onClick=${() => remove(n.id)}><${Icon} name="close" size=${16} /></button>
      </li>`)}</ul>` : html`<${Empty}>Aucune notification pour l'instant.<//>`}
  </div>`;
}
