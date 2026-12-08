// Paye : partage équitable d'une session de groupe, comme sur le site
// 1) chacun récupère d'abord l'argent qu'il a avancé (raffinage, carburant, location…)
// 2) le bénéfice restant est partagé selon le temps de présence et les rôles
// 3) on indique qui doit donner combien à qui (celui qui a encaissé la vente redistribue)
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, pseudo, toast, ask, prefillGain } from '../lib/store.js';
import { run } from '../lib/outbox.js';
import { reloadSoon } from '../lib/db.js';
import { fmt, parseAmount, store } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';

const KEY = 'sark-payout';
export const PAY_ROLES = [
  { id: 'harvest', icon: '⛏', label: 'Récolte (minage, salvage…)', w: 1 },
  { id: 'refine', icon: '🔥', label: 'Raffinage / fonte', w: 0.5 },
  { id: 'sell', icon: '🚚', label: 'Transport et vente', w: 0.5 },
  { id: 'escort', icon: '🛡', label: 'Escorte / sécurité', w: 0.7 },
  { id: 'scout', icon: '🔭', label: 'Repérage / scan', w: 0.4 },
  { id: 'ship', icon: '🚀', label: 'Fournit le vaisseau', w: 0.5 },
];
const MODES = { roles: 'Temps de présence × rôles', time: 'Temps de présence seulement', equal: 'Parts égales' };
const WEIGHTS = Object.fromEntries(PAY_ROLES.map((r) => [r.id, r.w]));
const kept = (r) => (r.offline ? ' (gardé : envoyé dès que la base répond)' : '');

/** « 1h30 », « 1 h 30 », « 90 », « 90min », « 1,5h » -> minutes */
function minutes(v) {
  const t = String(v ?? '').toLowerCase().replace(/\s+/g, '').replace(',', '.');
  if (!t) return 0;
  let mm = t.match(/^(\d+(?:\.\d+)?)h(?:(\d+)(?:min|m)?)?$/);
  if (mm) return Math.round(parseFloat(mm[1]) * 60 + (Number(mm[2]) || 0));
  mm = t.match(/^(\d+)(?::|h)(\d{1,2})$/);
  if (mm) return Number(mm[1]) * 60 + Number(mm[2]);
  mm = t.match(/^(\d+(?:\.\d+)?)(?:min|m)?$/);
  return mm ? Math.round(parseFloat(mm[1])) : 0;
}
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m} min`);
const pct = (f) => `${(Math.round(f * 1000) / 10).toLocaleString('fr-FR')} %`;
const money = (v) => { const n = parseAmount(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const nameOf = (x) => (x.member ? pseudo(x.member) : (x.guest || '').trim() || 'Invité');
const newPerson = (member = '') => ({ member, guest: '', time: '', roles: ['harvest'], spent: '', collected: '' });

function compute(p) {
  const revenue = money(p.revenue);
  const session = Math.max(1, minutes(p.duration) || Math.max(1, ...p.people.map((x) => minutes(x.time))));
  const people = p.people.map((x) => {
    const mins = Math.min(session, minutes(x.time) || session);
    const roleW = (x.roles || []).reduce((t, r) => t + (Number(p.weights[r]) || 0), 0);
    const timeF = mins / session;
    const weight = p.mode === 'equal' ? 1 : p.mode === 'time' ? timeF : timeF * (x.roles?.length ? roleW : 1);
    return { ...x, name: nameOf(x), mins, timeF, roleW, weight, spent: money(x.spent), collected: money(x.collected) };
  });
  const spent = people.reduce((t, x) => t + x.spent, 0);
  const refundRatio = spent > 0 ? Math.min(1, revenue / spent) : 0; // frais remboursés d'abord (au prorata si la vente ne suffit pas)
  const profit = Math.max(0, revenue - spent);
  const totalW = people.reduce((t, x) => t + x.weight, 0);
  for (const x of people) {
    x.refund = x.spent * refundRatio;
    x.sharePct = totalW > 0 ? x.weight / totalW : 0;
    x.share = profit * x.sharePct;
    x.total = Math.round(x.refund + x.share);
  }
  // arrondi : la somme doit faire exactement la vente
  const diff = Math.round(revenue) - people.reduce((t, x) => t + x.total, 0);
  if (people.length && diff) people.reduce((a, b) => (b.total > a.total ? b : a)).total += diff;
  // qui doit combien à qui : chacun finit avec sa part, ceux qui ont encaissé redistribuent
  const collected = people.reduce((t, x) => t + x.collected, 0);
  const transfers = [];
  if (collected > 0) {
    const bal = people.map((x) => ({ name: x.name, v: x.collected - x.total }));
    const give = bal.filter((b) => b.v > 0.5).sort((a, b) => b.v - a.v);
    const get = bal.filter((b) => b.v < -0.5).sort((a, b) => a.v - b.v);
    let i = 0;
    let j = 0;
    while (i < give.length && j < get.length) {
      const amt = Math.min(give[i].v, -get[j].v);
      if (amt >= 1) transfers.push({ from: give[i].name, to: get[j].name, amount: Math.round(amt) });
      give[i].v -= amt;
      get[j].v += amt;
      if (give[i].v < 0.5) i++;
      if (get[j].v > -0.5) j++;
    }
  }
  return { revenue, session, people, spent, profit, collected, transfers, refundRatio };
}
function explain(p, x, r) {
  if (p.mode === 'equal') return 'part égale';
  const t = x.mins >= r.session ? 'toute la session' : `${fmtMin(x.mins)} sur ${fmtMin(r.session)}`;
  if (p.mode === 'time') return t;
  const roles = (x.roles || []).map((id) => PAY_ROLES.find((y) => y.id === id)).filter(Boolean);
  return `${t} × ${roles.length ? roles.map((y) => `${y.icon} ${String(p.weights[y.id]).replace('.', ',')}`).join(' + ') : 'sans rôle (1)'}`;
}
function recap(p, r) {
  const lines = [`💰 Paye${p.title ? ` · ${p.title}` : ''} : vente ${fmt(r.revenue)} aUEC${r.spent ? `, frais remboursés ${fmt(Math.min(r.spent, r.revenue))}` : ''}`];
  for (const x of r.people) lines.push(`• ${x.name} : ${fmt(x.total)}${x.refund ? ` (dont ${fmt(x.refund)} de frais)` : ''}`);
  for (const t of r.transfers) lines.push(`→ ${t.from} donne ${fmt(t.amount)} à ${t.to}`);
  return lines.join('\n');
}
/** dernier résultat du calculateur de vente (Minage / Salvage), s'il date de moins de 2 jours */
function lastSale() {
  return ['mining', 'salvage'].map((k) => ({ k, ...(store.get(`calc-last-${k}`, null) || {}) }))
    .filter((x) => x.value > 0 && Date.now() - x.at < 2 * 86400000).sort((a, b) => b.at - a.at)[0] || null;
}

export function Payout() {
  const uid = user.value?.id;
  const [p, setP] = useState(() => {
    const s = { title: '', revenue: '', duration: '3h', mode: 'roles', people: [], ...store.get(KEY, {}) };
    s.weights = { ...WEIGHTS, ...(s.weights || {}) };
    if (!s.people.length) s.people = [newPerson(uid)];
    return s;
  });
  const [busy, setBusy] = useState('');
  const save = (fn) => setP((o) => { const n = fn(o); store.set(KEY, n); return n; });
  const set = (patch) => save((o) => ({ ...o, ...patch }));
  const setPerson = (i, patch) => save((o) => ({ ...o, people: o.people.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const toggleRole = (i, id) => save((o) => ({ ...o, people: o.people.map((x, j) => (j !== i ? x : { ...x, roles: x.roles?.includes(id) ? x.roles.filter((y) => y !== id) : [...(x.roles || []), id] })) }));
  const profiles = data.profiles.value;
  const r = compute(p);
  const last = lastSale();
  const add = () => save((o) => { const used = new Set(o.people.map((x) => x.member)); return { ...o, people: [...o.people, newPerson(profiles.find((m) => !used.has(m.id))?.id || '')] }; });
  const reset = async () => {
    if (!await ask({ title: 'Nouvelle session ?', text: 'Le calculateur est vidé (montant, participants, frais) pour repartir de zéro.', ok: 'Vider', danger: true })) return;
    save((o) => ({ ...o, title: '', revenue: '', people: [newPerson(uid)] }));
  };
  const importSale = () => { if (last) set({ revenue: fmt(last.value), ...(!p.title && last.items ? { title: last.items.slice(0, 60) } : {}) }); };
  const copy = async () => { try { await navigator.clipboard.writeText(recap(p, r)); toast('Récap copié 📋'); } catch { toast('Copie impossible', true); } };
  const toChat = async () => {
    setBusy('chat');
    const res = await run({ t: 'insert', table: 'chat_messages', row: { author_id: uid, body: recap(p, r).slice(0, 500) }, label: 'récap de paye dans le chat' });
    setBusy('');
    if (!res.ok) { toast(res.error?.message || 'Envoi impossible', true); return; }
    toast(`Récap envoyé dans le chat 💬${kept(res)}`);
  };
  const submit = async () => {
    if (!r.people.length) { toast('Ajoute au moins un participant', true); return; }
    const payload = {
      title: p.title || null, revenue: Math.round(r.revenue), spent: Math.round(r.spent), profit: Math.round(r.profit), mode: p.mode,
      people: r.people.map((x) => ({ member: x.member || null, name: x.name, total: x.total, refund: Math.round(x.refund), share: Math.round(x.share), pct: Math.round(x.sharePct * 1000) / 10, explain: explain(p, x, r), collected: Math.round(x.collected) })),
      transfers: r.transfers,
    };
    setBusy('submit');
    const res = await run({ t: 'rpc', fn: 'submit_payroll', args: { p_title: p.title || null, p_revenue: Math.round(r.revenue), p_data: payload }, label: 'fiche de paie' });
    setBusy('');
    if (!res.ok) { toast(/submit_payroll/i.test(String(res.error?.message)) ? 'Lance le script SQL « base complète » pour activer la validation des payes.' : res.error?.message || 'Envoi impossible', true); return; }
    toast(`Fiche envoyée : un admin va la valider 📨${kept(res)}`);
    reloadSoon(300);
  };
  const mine = r.people.find((x) => x.member === uid);
  const noteMine = () => {
    const gain = Math.round(mine.share);
    if (gain <= 0) { toast('Ta part du bénéfice est nulle (seuls tes frais sont remboursés).', true); return; }
    prefillGain({ task: (p.title || 'Session de groupe').slice(0, 80), amount: gain, note: `Ma part : ${pct(mine.sharePct)} du bénéfice (${fmt(r.profit)} aUEC)${mine.refund ? ` · + ${fmt(mine.refund)} de frais remboursés` : ''}`.slice(0, 300) });
  };
  const myPayrolls = data.payrolls.value.filter((x) => x.created_by === uid).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 5);
  return html`<div class="page payout">
    <div class="home-head">
      <div><h1>Paye</h1><p class="muted">Chacun récupère d'abord l'argent qu'il a avancé (raffinage, carburant, location…), puis le bénéfice est partagé selon le temps passé et le rôle de chacun.</p></div>
      <button type="button" class="btn btn-ghost" onClick=${reset}>Nouvelle session</button>
    </div>
    <div class="po-layout">
      <${Panel} class="po-setup" title="Session">
        <div class="f-row">
          <label class="f">Nom de la session<input type="text" maxlength="60" placeholder="optionnel, ex : Minage du samedi" value=${p.title} onInput=${(e) => set({ title: e.currentTarget.value })} /></label>
          <label class="f">Argent de la vente (aUEC)<input type="text" inputmode="decimal" placeholder="ex : 8.2M" value=${p.revenue} onInput=${(e) => set({ revenue: e.currentTarget.value })} /></label>
          <label class="f">Durée de la session<input type="text" placeholder="ex : 3h, 2h30" value=${p.duration} onInput=${(e) => set({ duration: e.currentTarget.value })} /></label>
          <label class="f">Partage<select value=${p.mode} onChange=${(e) => set({ mode: e.currentTarget.value })}>${Object.entries(MODES).map(([k, v]) => html`<option key=${k} value=${k}>${v}</option>`)}</select></label>
        </div>
        ${last ? html`<p class="muted small">🧮 Calculateur de vente (${last.k === 'mining' ? 'minage' : 'salvage'}) : ${fmt(last.value)} aUEC de vente${last.cost ? `, dont ${fmt(last.cost)} de frais de raffinage à rembourser à celui qui les a payés` : ''}. <button type="button" class="link" onClick=${importSale}>Reprendre ce montant</button></p>` : null}
        <h3 class="sub-h">Participants</h3>
        <div class="po-people">${p.people.map((x, i) => html`<div key=${i} class="po-person">
          <div class="po-who">
            <select value=${x.member || ''} onChange=${(e) => setPerson(i, { member: e.currentTarget.value })} aria-label="Joueur">
              <option value="">Invité…</option>${profiles.map((m) => html`<option key=${m.id} value=${m.id}>${m.pseudo}</option>`)}
            </select>
            ${x.member ? null : html`<input type="text" maxlength="30" placeholder="Nom de l'invité" value=${x.guest || ''} onInput=${(e) => setPerson(i, { guest: e.currentTarget.value })} />`}
            <button type="button" class="ic-btn" title="Retirer" aria-label="Retirer" onClick=${() => save((o) => ({ ...o, people: o.people.filter((_, j) => j !== i) }))}><${Icon} name="close" size=${15} /></button>
          </div>
          <div class="po-fields">
            <label class="f">Présent pendant<input type="text" placeholder="toute la session" value=${x.time} onInput=${(e) => setPerson(i, { time: e.currentTarget.value })} /></label>
            <label class="f">Frais avancés (aUEC)<input type="text" inputmode="decimal" placeholder="raffinage, carburant…" value=${x.spent} onInput=${(e) => setPerson(i, { spent: e.currentTarget.value })} /></label>
            <label class="f">A encaissé (aUEC)<input type="text" inputmode="decimal" placeholder="s'il a fait la vente" value=${x.collected} onInput=${(e) => setPerson(i, { collected: e.currentTarget.value })} /></label>
          </div>
          ${p.mode === 'roles' ? html`<div class="chips-pick">${PAY_ROLES.map((ro) => html`<label key=${ro.id} class=${`pick ${x.roles?.includes(ro.id) ? 'on' : ''}`}><input type="checkbox" checked=${!!x.roles?.includes(ro.id)} onChange=${() => toggleRole(i, ro.id)} /> ${ro.icon} ${ro.label}</label>`)}</div>` : null}
        </div>`)}</div>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${add}><${Icon} name="plus" size=${14} /> Ajouter un participant</button>
        ${p.mode === 'roles' ? html`<details class="vt po-weights">
          <summary>Poids des rôles</summary>
          <p class="muted small">Un joueur qui cumule plusieurs rôles additionne leurs poids. Par défaut, récolter vaut 1 et vendre 0,5 : à temps égal, celui qui vend touche deux fois moins que celui qui mine.</p>
          <div class="po-wgrid">${PAY_ROLES.map((ro) => html`<label key=${ro.id} class="f">${ro.icon} ${ro.label}<input type="number" min="0" max="5" step="0.1" value=${p.weights[ro.id]} onInput=${(e) => save((o) => ({ ...o, weights: { ...o.weights, [ro.id]: Math.max(0, Number(e.currentTarget.value) || 0) } }))} /></label>`)}</div>
        </details>` : null}
      <//>
      <${Panel} class="po-result" title="Répartition">
        ${!r.revenue ? html`<${Empty}>Indique l'argent de la vente pour voir la paye de chacun.<//>` : html`
          <div class="tbl-wrap"><table class="table mn-tbl po-tbl">
            <thead><tr><th>Joueur</th><th>Calcul</th><th class="num">Part</th><th class="num">Frais remboursés</th><th class="num">Part du bénéfice</th><th class="num">À recevoir</th></tr></thead>
            <tbody>${r.people.map((x, i) => html`<tr key=${i}>
              <td><strong>${x.name}</strong></td>
              <td class="muted small">${explain(p, x, r)}</td>
              <td class="num">${pct(x.sharePct)}</td>
              <td class="num">${x.refund ? fmt(x.refund) : '—'}</td>
              <td class="num">${fmt(x.share)}</td>
              <td class="num strong">${fmt(x.total)}</td>
            </tr>`)}</tbody>
          </table></div>
          <div class="calc-total">
            <div class="calc-lines">
              <span>Vente <b>${fmt(r.revenue)}</b></span>
              ${r.spent ? html`<span>Frais remboursés d'abord <b class="bad-text">−${fmt(Math.min(r.spent, r.revenue))}</b></span>` : null}
              <span>Bénéfice à partager <b>${fmt(r.profit)}</b></span>
              ${r.refundRatio && r.refundRatio < 1 ? html`<span class="bad-text">La vente ne couvre pas tous les frais : ils sont remboursés au prorata.</span>` : null}
            </div>
          </div>
          <div class="po-transfers">
            <small class="muted">${r.collected ? 'Pour que chacun ait sa part :' : 'Indique qui a encaissé la vente pour savoir qui doit payer qui.'}</small>
            ${r.transfers.length ? r.transfers.map((t, i) => html`<div key=${i}>💸 <b>${t.from}</b> donne <b class="money">${fmt(t.amount)} aUEC</b> à <b>${t.to}</b></div>`)
              : r.collected ? html`<div class="good">Rien à transférer, tout le monde a sa part.</div>` : null}
            ${r.collected && Math.abs(r.collected - r.revenue) > 1 ? html`<small class="bad-text">Encaissé (${fmt(r.collected)}) ≠ vente (${fmt(r.revenue)}) : vérifie les montants.</small>` : null}
          </div>
          <div class="row-btns po-actions">
            <button type="button" class="btn btn-primary" disabled=${!!busy} onClick=${submit}>📨 Envoyer à un admin pour validation</button>
            <button type="button" class="btn" disabled=${!!busy} onClick=${toChat}>💬 Récap dans le chat</button>
            <button type="button" class="btn btn-ghost" onClick=${copy}>📋 Copier le récap</button>
            ${mine ? html`<button type="button" class="btn btn-ghost" onClick=${noteMine}>📝 Noter ma part comme tâche</button>` : null}
          </div>`}
        ${myPayrolls.length ? html`<h3 class="sub-h">Mes fiches envoyées</h3>
          <ul class="kv-list">${myPayrolls.map((x) => html`<li key=${x.id}><span>${x.title || 'Session'} · ${fmt(x.revenue)} aUEC</span>
            <b class=${x.status === 'approved' ? 'good' : x.status === 'rejected' ? 'bad-text' : 'muted'}>${x.status === 'approved' ? '✓ validée' : x.status === 'rejected' ? 'refusée' : x._pending ? 'pas encore envoyée' : 'en attente'}</b></li>`)}</ul>` : null}
      <//>
    </div>
  </div>`;
}
