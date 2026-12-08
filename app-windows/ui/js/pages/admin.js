// Admin (officiers et admins), comme sur le site : fiches de paie à valider, comptes (créer, mot de passe,
// bloquer, rôle, solde, argent mis de côté), sauvegardes, saisons (wipe) et journal d'administration
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, isOfficer, isAdmin, live, toast, ask, askAmount, askText, pseudo, missing } from '../lib/store.js';
import { sb, toEmail, reloadSoon, fetchAll } from '../lib/db.js';
import { currentSeason } from '../lib/rules.js';
import { fmt, parseAmount, timeAgo } from '../lib/util.js';
import { Panel, Empty, Who } from '../ui/kit.js';

const ROLE_LABEL = { admin: 'Admin', officer: 'Officier', member: 'Membre' };
const LOGIN_DOMAIN = 'sark.local';
const loginOf = (email) => String(email || '').replace(new RegExp(`@${LOGIN_DOMAIN.replace('.', '\\.')}$`, 'i'), '');
function genPassword() {
  const words = ['Nova', 'Orion', 'Vega', 'Lyra', 'Hydra', 'Atlas', 'Rigel', 'Sirius', 'Pyro', 'Nyx'];
  return `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(1000 + Math.random() * 9000)}`;
}
/** une action d'administration doit partir tout de suite : pas de file d'attente hors ligne */
async function rpc(fn, args) {
  if (!live.value) { toast('Il faut que la base réponde pour cette action : vérifie la connexion.', true); return { error: true }; }
  const { data: d, error } = await sb.rpc(fn, args);
  if (error) toast(error.message, true);
  return { data: d, error };
}

// ---------------------------------------------------------------- fiches de paie
function transfersFor(people) {
  if (!people.some((x) => Number(x.collected) > 0)) return [];
  const bal = people.map((x) => ({ name: x.name, v: (Number(x.collected) || 0) - (Number(x.total) || 0) }));
  const give = bal.filter((b) => b.v > 0.5).sort((a, b) => b.v - a.v);
  const get = bal.filter((b) => b.v < -0.5).sort((a, b) => a.v - b.v);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < give.length && j < get.length) {
    const amt = Math.min(give[i].v, -get[j].v);
    if (amt >= 1) out.push({ from: give[i].name, to: get[j].name, amount: Math.round(amt) });
    give[i].v -= amt;
    get[j].v += amt;
    if (give[i].v < 0.5) i++;
    if (get[j].v > -0.5) j++;
  }
  return out;
}
function Payroll({ pr }) {
  const [lines, setLines] = useState(() => (pr.data?.people || []).map((x) => ({ ...x, input: fmt(x.total) })));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const people = lines.map((x) => { const v = parseAmount(x.input || '0'); const total = Number.isFinite(v) && v >= 0 ? v : Number(x.total); const { input, ...rest } = x; return { ...rest, total, edited: total !== Number(x.total) || !!x.edited }; });
  const sum = people.reduce((t, x) => t + x.total, 0);
  const transfers = transfersFor(people);
  const review = async (approve) => {
    if (!approve && !await ask({ title: 'Refuser cette fiche de paie ?', text: 'Celui qui l\'a envoyée est prévenu (avec ta note).', ok: 'Refuser', danger: true })) return;
    setBusy(true);
    const r = await rpc('review_payroll', { p_id: pr.id, p_approve: approve, p_data: approve ? { ...pr.data, people, transfers } : null, p_note: note.trim() || null });
    setBusy(false);
    if (r.error) return;
    toast(approve ? 'Fiches de paie envoyées à chaque joueur 💵' : 'Fiche refusée');
    reloadSoon(300);
  };
  return html`<div class="payroll">
    <div class="payroll-head"><span><strong>${pr.title || 'Session'}</strong> · vente <b class="money">${fmt(pr.revenue)} aUEC</b></span>
      <span class="muted small">envoyée par <${Who} id=${pr.created_by} strong=${false} /> · ${timeAgo(pr.created_at)}</span></div>
    <div class="tbl-wrap"><table class="table mn-tbl">
      <thead><tr><th>Joueur</th><th>Calcul</th><th class="num">Encaissé</th><th class="num">À recevoir</th><th></th></tr></thead>
      <tbody>${lines.map((x, i) => html`<tr key=${i}>
        <td><strong>${x.name}</strong>${x.member ? null : html` <small class="muted">(invité)</small>`}</td>
        <td class="muted small">${x.explain || ''}</td>
        <td class="num">${x.collected ? fmt(x.collected) : '—'}</td>
        <td class="num"><input type="text" inputmode="decimal" class=${`pay-input ${parseAmount(x.input || '0') !== Number(x.total) ? 'edited' : ''}`} value=${x.input} aria-label=${`Montant pour ${x.name}`} onInput=${(e) => { const v = e.currentTarget.value; setLines((o) => o.map((y, j) => (j === i ? { ...y, input: v } : y))); }} /></td>
        <td><button type="button" class="ic-btn" title="Retirer ce joueur de la fiche" aria-label="Retirer ce joueur" onClick=${() => { if (lines.length <= 1) { toast('Il faut garder au moins un joueur (sinon refuse la fiche)', true); return; } setLines((o) => o.filter((_, j) => j !== i)); }}>✕</button></td>
      </tr>`)}</tbody>
    </table></div>
    <p class="muted small">Total réparti : <b>${fmt(sum)}</b> / ${fmt(pr.revenue)} aUEC${sum !== Number(pr.revenue) ? html` <span class="bad-text">(écart ${sum > pr.revenue ? '+' : ''}${fmt(sum - pr.revenue)})</span>` : null}</p>
    ${transfers.map((t, i) => html`<div key=${i} class="small">💸 ${t.from} donne <b>${fmt(t.amount)}</b> à ${t.to}</div>`)}
    <div class="payroll-actions">
      <input type="text" maxlength="150" placeholder="Note pour les joueurs (optionnel)" value=${note} onInput=${(e) => setNote(e.currentTarget.value)} />
      <button type="button" class="btn btn-primary" disabled=${busy} onClick=${() => review(true)}>✅ Valider et envoyer les fiches</button>
      <button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => review(false)}>❌ Refuser</button>
    </div>
  </div>`;
}
function Payrolls() {
  const all = data.payrolls.value;
  const pending = all.filter((p) => p.status === 'pending' && !p._pending).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const done = all.filter((p) => p.status !== 'pending').sort((a, b) => String(b.reviewed_at || '').localeCompare(String(a.reviewed_at || ''))).slice(0, 5);
  return html`<${Panel} class="adm-payrolls" title="Fiches de paie à valider" aside=${pending.length ? `${pending.length} en attente` : null}>
    ${pending.length ? pending.map((pr) => html`<${Payroll} key=${pr.id} pr=${pr} />`) : html`<${Empty}>Aucune fiche en attente.<//>`}
    ${done.length ? html`<details class="vt"><summary>Dernières fiches traitées</summary><ul class="kv-list">${done.map((p) => html`<li key=${p.id}><span>${p.status === 'approved' ? '✅' : '❌'} ${p.title || 'Session'} · ${fmt(p.revenue)}</span><small class="muted">${p.reviewed_at ? timeAgo(p.reviewed_at) : ''}</small></li>`)}</ul></details>` : null}
  <//>`;
}

// ---------------------------------------------------------------- comptes
function Accounts({ accounts, reloadAccounts, error }) {
  const admin = isAdmin.value;
  const uid = user.value?.id;
  const act = async (kind, p) => {
    const name = p.pseudo;
    if (kind === 'password') {
      const pw = await askText({ title: `Nouveau mot de passe pour ${name}`, text: 'Transmets-le-lui ensuite ; il pourra le changer dans son profil.', label: 'Mot de passe', value: genPassword(), ok: 'Changer', min: 6 });
      if (!pw) return;
      if ((await rpc('admin_set_password', { p_user: p.id, p_password: pw })).error) return;
      toast(`Mot de passe de ${name} changé : ${pw}`);
    }
    if (kind === 'ban') {
      const banned = !!accounts?.get(p.id)?.banned;
      if (!await ask({ title: banned ? `Débloquer le compte de ${name} ?` : `Bloquer le compte de ${name} ?`, text: banned ? '' : 'Il ne pourra plus se connecter (ses données restent).', ok: banned ? 'Débloquer' : 'Bloquer', danger: !banned })) return;
      if ((await rpc('admin_set_banned', { p_user: p.id, p_banned: !banned })).error) return;
      toast(banned ? `${name} débloqué` : `${name} bloqué ⛔`);
      await reloadAccounts();
    }
    if (kind === 'pledge') {
      const v = await askAmount({ title: `Argent mis de côté par ${name}`, text: `Actuellement ${fmt(p.pledge || 0)} aUEC mis de côté pour les projets (cagnotte). Mets 0 pour le supprimer.`, ok: 'Enregistrer', allowZero: true, max: Number(p.balance) || 0 });
      if (v == null) return;
      if (!live.value) { toast('Il faut que la base réponde pour cette action : vérifie la connexion.', true); return; }
      const { error: e } = await sb.from('profiles').update({ pledge: Math.min(v, Number(p.balance) || 0) }).eq('id', p.id);
      if (e) { toast(e.message, true); return; }
      toast(v ? `${name} met ${fmt(v)} aUEC de côté` : `Argent mis de côté par ${name} supprimé`);
    }
    if (kind === 'balance') {
      const v = await askAmount({ title: `Corriger le solde de ${name}`, text: `Solde actuel : ${fmt(p.balance || 0)} aUEC. Indique le nouveau solde (tel qu'il est en jeu).`, ok: 'Enregistrer', allowZero: true });
      if (v == null) return;
      const reason = await askText({ title: 'Raison (optionnel)', text: 'Elle apparaîtra dans le journal d\'administration.', label: 'Raison', value: 'Correction', min: 0, ok: 'OK' });
      if ((await rpc('admin_set_balance', { p_user: p.id, p_balance: v, p_reason: reason || null })).error) return;
      toast(`Solde de ${name} : ${fmt(v)} aUEC`);
    }
    reloadSoon(300);
  };
  const setRole = async (p, role) => {
    if (role === (p.role || 'member')) return;
    if (!await ask({ title: `Nommer ${p.pseudo} ${ROLE_LABEL[role]} ?`, ok: 'Confirmer' })) return;
    if ((await rpc('admin_set_role', { p_user: p.id, p_role: role })).error) return;
    toast(`${p.pseudo} est maintenant ${ROLE_LABEL[role]}`);
    reloadSoon(300);
  };
  return html`<${Panel} class="adm-accounts" title="Membres et comptes" aside=${`Tu es ${ROLE_LABEL[me.value.role] || 'Membre'}${admin ? ' : tu peux aussi changer les rôles' : ''}`}>
    <div class="tbl-wrap"><table class="table mn-tbl adm-tbl">
      <thead><tr><th>Membre</th><th>Rôle</th><th>Identifiant</th><th>Compte</th><th>Dernière connexion</th><th class="num">Solde</th><th></th></tr></thead>
      <tbody>${data.profiles.value.map((p) => {
        const acc = accounts?.get(p.id);
        const role = p.role || 'member';
        const banned = !!acc?.banned;
        return html`<tr key=${p.id} class=${banned ? 'banned' : ''}>
          <td><${Who} id=${p.id} />${p.id === uid ? html` <small class="muted">(toi)</small>` : null}</td>
          <td>${admin ? html`<select value=${role} aria-label=${`Rôle de ${p.pseudo}`} onChange=${(e) => { const v = e.currentTarget.value; e.currentTarget.value = role; setRole(p, v); }}>${['member', 'officer', 'admin'].map((r) => html`<option key=${r} value=${r}>${ROLE_LABEL[r]}</option>`)}</select>`
            : html`<span class=${`tag role-${role}`}>${ROLE_LABEL[role]}</span>`}</td>
          <td class="muted">${acc ? loginOf(acc.email) : '—'}</td>
          <td>${acc ? (banned ? html`<span class="chip warn">⛔ Bloqué</span>` : html`<span class="chip">Actif</span>`) : '—'}</td>
          <td class="muted small">${acc ? (acc.last_sign_in_at ? timeAgo(acc.last_sign_in_at) : 'jamais') : '—'}</td>
          <td class="num">${fmt(p.balance)}</td>
          <td class="adm-actions">
            <button type="button" class="ic-btn plain" title="Corriger le solde" aria-label=${`Corriger le solde de ${p.pseudo}`} onClick=${() => act('balance', p)}>💰</button>
            <button type="button" class="ic-btn plain" title=${`Argent mis de côté pour les projets : ${fmt(p.pledge || 0)} aUEC`} aria-label=${`Argent mis de côté par ${p.pseudo}`} onClick=${() => act('pledge', p)}>🤝</button>
            <button type="button" class="ic-btn plain" title="Changer le mot de passe" aria-label=${`Changer le mot de passe de ${p.pseudo}`} onClick=${() => act('password', p)}>🔑</button>
            ${p.id !== uid ? html`<button type="button" class="ic-btn plain" title=${banned ? 'Débloquer le compte' : 'Bloquer le compte'} aria-label=${`${banned ? 'Débloquer' : 'Bloquer'} le compte de ${p.pseudo}`} onClick=${() => act('ban', p)}>${banned ? '✅' : '⛔'}</button>` : null}
          </td>
        </tr>`;
      })}</tbody>
    </table></div>
    <p class="muted small">${error || 'Un compte bloqué ne peut plus se connecter (ses données restent). Les officiers gèrent les membres ; seuls les admins gèrent les officiers.'}</p>
  <//>`;
}
function CreateMember({ onCreated }) {
  const [pseudoV, setPseudo] = useState('');
  const [pass, setPass] = useState('');
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const p = pseudoV.trim();
    if (!p || /\s/.test(p)) { toast('Pseudo invalide (pas d\'espace)', true); return; }
    if (pass.trim().length < 6) { toast('Mot de passe : 6 caractères minimum', true); return; }
    setBusy(true);
    const r = await rpc('admin_create_member', { p_email: toEmail(p), p_pseudo: p, p_password: pass.trim() });
    setBusy(false);
    if (r.error) return;
    setDone({ pseudo: p, pass: pass.trim() });
    setPseudo(''); setPass('');
    toast(`Compte de ${p} créé 👤`);
    reloadSoon(300);
    onCreated();
  };
  return html`<form class="pn adm-create" onSubmit=${submit}>
    <h2 class="pn-h"><span>Créer un compte</span></h2>
    <div class="f-row">
      <label class="f">Pseudo (sert d'identifiant)<input type="text" maxlength="32" placeholder="ex : Nova" value=${pseudoV} onInput=${(e) => setPseudo(e.currentTarget.value)} /></label>
      <label class="f">Mot de passe<div class="adm-pass"><input type="text" maxlength="72" placeholder="6 caractères minimum" value=${pass} onInput=${(e) => setPass(e.currentTarget.value)} />
        <button type="button" class="btn btn-ghost" onClick=${() => setPass(genPassword())}>Générer</button></div></label>
    </div>
    <div class="row-btns"><button type="submit" class="btn btn-primary" disabled=${busy}>${busy ? 'Création…' : 'Créer le compte'}</button></div>
    ${done ? html`<p class="adm-done">✔ Compte créé. À transmettre à ${done.pseudo} : pseudo <strong>${done.pseudo.toLowerCase()}</strong> · mot de passe <strong>${done.pass}</strong></p>` : null}
  </form>`;
}

// ---------------------------------------------------------------- sauvegardes
const BACKUP_TABLES = [
  ['profiles', 'pseudo'], ['goals', 'id'], ['gains', 'id'], ['goal_contributions', 'id'], ['fleet', 'id'],
  ['events', 'id'], ['event_rsvps', 'updated_at'], ['seasons', 'id'], ['activity', 'id'],
  ['treasury', 'id'], ['allocations', 'id'], ['allocation_votes', 'created_at'],
  ['rental_requests', 'id'], ['payrolls', 'id'], ['money_tips', 'id'], ['tip_votes', 'created_at'],
];
const IDENTITY = new Set(['goals', 'gains', 'goal_contributions', 'fleet', 'events', 'seasons', 'activity', 'treasury', 'allocations', 'rental_requests', 'payrolls', 'money_tips']);
function sqlValue(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (Array.isArray(v)) return `array[${v.map((x) => sqlValue(String(x))).join(', ')}]::text[]`;
  if (typeof v === 'object') return `${sqlValue(JSON.stringify(v))}::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
}
function toSql(tables) {
  const tag = `$sark${Math.random().toString(36).slice(2, 8)}$`;
  const out = [
    '-- SARK MAGELAN — fichier de restauration généré par l\'appli',
    `-- ${new Date().toLocaleString('fr-FR')}`,
    '-- À coller dans Supabase > SQL Editor > Run (après le script « base complète »).',
    '-- Ajoute les lignes manquantes sans toucher à celles qui existent ; les soldes des profils sont remis à leur valeur sauvegardée.',
    'reset role;',
    "select set_config('sark.restore', '1', false);",
    `do ${tag} begin`,
  ];
  for (const [t] of BACKUP_TABLES) {
    const list = tables[t] || [];
    if (!list.length) continue;
    out.push(`  -- ${t} (${list.length})`);
    for (const r of list) {
      const cols = Object.keys(r).filter((k) => !(t === 'profiles' && k === 'email'));
      const ins = `insert into public.${t} (${cols.join(', ')})${IDENTITY.has(t) ? ' overriding system value' : ''} values (${cols.map((k) => sqlValue(r[k])).join(', ')})`;
      const conflict = t === 'profiles'
        ? ` on conflict (id) do update set pseudo = excluded.pseudo, balance = excluded.balance, pledge = excluded.pledge${cols.includes('specialty') ? ', specialty = excluded.specialty, secondary = excluded.secondary' : ''}`
        : t === 'event_rsvps' ? ' on conflict (event_id, player_id) do nothing' : t === 'allocation_votes' ? ' on conflict (allocation_id, player_id) do nothing' : ' on conflict do nothing';
      out.push(`  begin ${ins}${conflict}; exception when others then raise notice 'ligne ignorée (${t}) : %', sqlerrm; end;`);
    }
  }
  out.push(`end ${tag};`);
  for (const t of IDENTITY) out.push(`select setval(pg_get_serial_sequence('public.${t}', 'id'), greatest((select max(id) from public.${t}), 1));`);
  out.push("select set_config('sark.restore', '0', false);");
  return `${out.join('\n')}\n`;
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function Backups({ last, reloadLast }) {
  const [busy, setBusy] = useState(false);
  const exportData = async (format) => {
    if (!live.value) { toast('Il faut que la base réponde pour faire une sauvegarde complète.', true); return; }
    setBusy(true);
    toast('Préparation de la sauvegarde…');
    const tables = {};
    let rows = 0;
    for (const [t, order] of BACKUP_TABLES) {
      try { tables[t] = await fetchAll(t, order); rows += tables[t].length; } catch { tables[t] = []; }
    }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    if (format === 'json') download(`SARK MAGELAN sauvegarde ${stamp}.json`, JSON.stringify({ app: 'sark-magelan', exported_at: new Date().toISOString(), tables }, null, 1), 'application/json');
    else download(`SARK MAGELAN restauration ${stamp}.sql`, toSql(tables), 'application/sql');
    await sb.rpc('log_backup', { p_rows: rows });
    setBusy(false);
    await reloadLast();
    toast(`Sauvegarde prête (${fmt(rows)} lignes) 💾`);
  };
  const days = last ? (Date.now() - new Date(last.created_at).getTime()) / 86400000 : Infinity;
  return html`<${Panel} class="adm-backup" title="Sauvegardes">
    <p>${last ? html`Dernière sauvegarde : <strong>${timeAgo(last.created_at)}</strong> par <${Who} id=${last.actor_id} strong=${false} />${days > 7 ? html` · <span class="bad-text">pense à en refaire une</span>` : null}`
      : html`<span class="bad-text">Aucune sauvegarde pour l'instant : fais-en une !</span>`}</p>
    <p class="muted small">Le fichier SQL se colle dans Supabase (SQL Editor) pour tout remettre en place ; le fichier JSON garde une copie lisible de toutes les données.</p>
    <div class="row-btns">
      <button type="button" class="btn btn-primary" disabled=${busy} onClick=${() => exportData('sql')}>💾 Fichier de restauration (SQL)</button>
      <button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => exportData('json')}>Copie des données (JSON)</button>
    </div>
  <//>`;
}

// ---------------------------------------------------------------- saison
function suggestNext(name) {
  const mm = String(name).match(/^(.*?)(\d+)(\D*)$/);
  return mm ? `${mm[1]}${Number(mm[2]) + 1}${mm[3]}` : `${name} (suite)`;
}
function Season() {
  const s = currentSeason();
  const [name, setName] = useState('');
  const [reset, setReset] = useState(false);
  const [goals, setGoals] = useState(false);
  const [busy, setBusy] = useState(false);
  const next = name.trim() || (s ? suggestNext(s.name) : 'Saison 2');
  const close = async (e) => {
    e.preventDefault();
    const ok = await askText({
      title: 'Clôturer la saison ?', label: 'Confirmation', placeholder: 'WIPE', ok: 'Clôturer',
      text: `« ${s?.name || 'Saison en cours'} » sera archivée et « ${next} » commencera.${reset ? ' Les soldes seront remis à 0.' : ''}${goals ? ' Les objectifs en cours seront terminés.' : ''} Tape WIPE pour confirmer.`,
    });
    if (!ok) return;
    if (ok.toUpperCase() !== 'WIPE') { toast('Confirmation incorrecte : rien n\'a été fait', true); return; }
    setBusy(true);
    const r = await rpc('close_season', { p_new_name: next, p_reset_balances: reset, p_close_goals: goals });
    setBusy(false);
    if (r.error) return;
    setName('');
    toast(`Nouvelle saison : ${next} 🚀`);
    reloadSoon(300);
  };
  return html`<form class="pn adm-season" onSubmit=${close}>
    <h2 class="pn-h"><span>Saison (wipe)</span></h2>
    <p>${s ? html`En cours : <strong>${s.name}</strong> (depuis le ${new Date(s.started_at).toLocaleDateString('fr-FR')})` : 'Aucune saison (lance le script SQL « base complète »)'}</p>
    <label class="f">Nom de la nouvelle saison<input type="text" maxlength="40" placeholder=${s ? suggestNext(s.name) : 'Saison 2'} value=${name} onInput=${(e) => setName(e.currentTarget.value)} /></label>
    <label class="check"><input type="checkbox" checked=${reset} onChange=${(e) => setReset(e.currentTarget.checked)} /> <span>Remettre les soldes à 0 (wipe du jeu)</span></label>
    <label class="check"><input type="checkbox" checked=${goals} onChange=${(e) => setGoals(e.currentTarget.checked)} /> <span>Terminer les objectifs en cours</span></label>
    <p class="muted small">Les gains et l'historique restent consultables par saison (page Stats).</p>
    <div class="row-btns"><button type="submit" class="btn btn-danger" disabled=${busy}>Clôturer la saison</button></div>
  </form>`;
}

// ---------------------------------------------------------------- journal
function adminLine(a) {
  const target = a.by_id ? html`<${Who} id=${a.by_id} strong=${false} />` : '';
  const d = a.details || {};
  switch (a.kind) {
    case 'admin_member_created': return html`a créé le compte de <strong>${a.title || ''}</strong>`;
    case 'admin_password_reset': return html`a changé le mot de passe de ${target}`;
    case 'admin_banned': return html`a bloqué le compte de ${target}`;
    case 'admin_unbanned': return html`a débloqué le compte de ${target}`;
    case 'admin_balance': return html`a corrigé le solde de ${target} : ${fmt(d.old)} → <strong>${fmt(a.amount)} aUEC</strong>${d.reason ? html` <span class="muted">(${d.reason})</span>` : null}`;
    case 'admin_role': return html`a nommé ${target} ${ROLE_LABEL[a.title] || a.title}`;
    case 'backup_exported': return html`a fait une sauvegarde${a.amount ? ` (${fmt(a.amount)} lignes)` : ''}`;
    case 'season_closed': return html`a clôturé <strong>${a.title}</strong> → nouvelle saison <strong>${d.new || ''}</strong>${d.reset_balances ? ' · soldes remis à 0' : ''}`;
    default: return html`: ${a.kind}`;
  }
}
function AdminLog() {
  const log = data.activity.value.filter((a) => /^admin_|^backup_|^season_/.test(a.kind)).slice(0, 30);
  return html`<${Panel} class="adm-log" title="Journal d'administration" aside="30 dernières actions">
    ${log.length ? html`<ul class="act-list">${log.map((a) => html`<li key=${a.id}><span class="act-ic">⚙</span><span class="act-txt">${a.actor_id ? html`<${Who} id=${a.actor_id} />` : html`<strong>?</strong>`} ${adminLine(a)}</span><time class="muted small">${timeAgo(a.created_at)}</time></li>`)}</ul>`
      : html`<${Empty}>Aucune action d'administration pour l'instant.<//>`}
  <//>`;
}

// ---------------------------------------------------------------- page
export function Admin() {
  const [accounts, setAccounts] = useState(null);
  const [accErr, setAccErr] = useState('');
  const [last, setLast] = useState(null);
  const officer = isOfficer.value;
  const loadAccounts = async () => {
    if (!live.value) { setAccErr('Hors ligne : identifiants et état des comptes indisponibles.'); return; }
    const { data: d, error } = await sb.rpc('admin_list_accounts');
    if (error) { setAccounts(null); setAccErr(/admin_list_accounts|function/i.test(error.message) ? 'Lance le script SQL « base complète » pour activer l\'administration.' : error.message); return; }
    setAccErr('');
    setAccounts(new Map((d || []).map((a) => [a.id, a])));
  };
  const loadLast = async () => {
    if (!live.value) return;
    const { data: d } = await sb.from('activity').select('created_at, actor_id').eq('kind', 'backup_exported').order('created_at', { ascending: false }).limit(1);
    setLast(d?.[0] || null);
  };
  useEffect(() => { if (officer) { loadAccounts(); loadLast(); } }, [officer, live.value]);
  if (!officer) return html`<div class="page admin"><${Panel}><${Empty}>Cette page est réservée aux officiers et aux admins.<//><//></div>`;
  return html`<div class="page admin">
    <div class="home-head"><div><h1>Admin</h1><p class="muted">Comptes des membres, fiches de paie, sauvegardes et saisons.</p></div></div>
    ${isAdmin.value && !missing.value.payrolls ? html`<${Payrolls} />` : null}
    <${Accounts} accounts=${accounts} reloadAccounts=${loadAccounts} error=${accErr} />
    <div class="adm-grid">
      <${CreateMember} onCreated=${loadAccounts} />
      <${Backups} last=${last} reloadLast=${loadLast} />
      <${Season} />
      <${AdminLog} />
    </div>
  </div>`;
}
