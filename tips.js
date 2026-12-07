// =====================================================================
//  Page « 💡 Bons plans » : les joueurs partagent leurs méthodes pour
//  gagner de l'argent vite (gain/heure, mise de départ, vaisseau, risque…)
//  et votent « ça marche » / « ne marche plus » après chaque patch.
// =====================================================================
let c;
const RISK = { low: { label: 'Risque faible', cls: 'ok' }, medium: { label: 'Risque moyen', cls: 'warn' }, high: { label: 'Risque élevé', cls: 'bad' } };
const SORTS = [['top', 'Les mieux notés'], ['hour', 'Les plus rentables'], ['budget', 'Petit budget d\'abord'], ['new', 'Les plus récents']];
const ui = { q: '', activity: '', sort: 'top', mine: false, editing: null, formOpen: false, expanded: new Set() };

export function init(ctx) {
  c = ctx;
  const box = c.$('#tab-tips');
  box.addEventListener('click', onClick);
  box.addEventListener('input', (e) => {
    if (e.target.id === 'tip-q') { ui.q = e.target.value.trim().toLowerCase(); renderList(); }
  });
  box.addEventListener('change', (e) => {
    if (e.target.id === 'tip-f-activity') { ui.activity = e.target.value; renderList(); }
    if (e.target.id === 'tip-f-sort') { ui.sort = e.target.value; renderList(); }
    if (e.target.id === 'tip-f-mine') { ui.mine = e.target.checked; renderList(); }
  });
  box.addEventListener('submit', onSubmit);
}

const tips = () => c.state.tips || [];
const votes = () => c.state.tipVotes || [];
function score(t) {
  const v = votes().filter((x) => x.tip_id === t.id);
  const up = v.filter((x) => x.value > 0).length;
  const down = v.filter((x) => x.value < 0).length;
  const mine = v.find((x) => x.user_id === c.state.user?.id)?.value || 0;
  return { up, down, total: up - down, mine };
}
const canEdit = (t) => t.author_id === c.state.user?.id || c.isOfficer();

export function render() {
  if (!c) return;
  const { $, SPECIALTIES, esc } = c;
  $('#tip-f-activity').innerHTML = '<option value="">Toutes les activités</option>' + SPECIALTIES.map((s) => `<option value="${esc(s.id)}">${s.icon} ${esc(s.label)}</option>`).join('');
  $('#tip-f-activity').value = ui.activity;
  $('#tip-f-sort').innerHTML = SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
  $('#tip-f-sort').value = ui.sort;
  $('#tip-missing').hidden = !c.state.tipsMissing;
  renderForm();
  renderList();
}

function renderForm() {
  const { $, esc, SPECIALTIES, fmt } = c;
  const box = $('#tip-form-box');
  $('#tip-new-btn').hidden = ui.formOpen;
  box.hidden = !ui.formOpen;
  if (!ui.formOpen) { box.innerHTML = ''; return; }
  const t = ui.editing ? tips().find((x) => x.id === ui.editing) || {} : {};
  box.innerHTML = `<form id="tip-form" class="tip-form" autocomplete="off">
    <h3>${ui.editing ? '✏ Modifier mon bon plan' : '💡 Partager un bon plan'}</h3>
    <div class="tip-grid">
      <label class="tip-wide">Titre <input name="title" maxlength="100" required placeholder="ex : Missions de boîtes à Area18 en Cutlass" value="${esc(t.title || '')}"></label>
      <label>Activité <select name="activity"><option value="">— Autre —</option>${SPECIALTIES.map((s) => `<option value="${esc(s.id)}" ${t.activity === s.id ? 'selected' : ''}>${s.icon} ${esc(s.label)}</option>`).join('')}</select></label>
      <label>Gain estimé par heure <input name="per_hour" inputmode="numeric" placeholder="ex : 250k" value="${t.per_hour ? fmt(t.per_hour) : ''}"></label>
      <label>Mise de départ <input name="budget" inputmode="numeric" placeholder="ex : 0 ou 1,5M" value="${t.budget != null ? fmt(t.budget) : ''}"></label>
      <label>Vaisseau conseillé <input name="ship" maxlength="60" placeholder="ex : Drake Cutlass Black" value="${esc(t.ship || '')}"></label>
      <label>Où <input name="location" maxlength="80" placeholder="ex : Area18, ArcCorp" value="${esc(t.location || '')}"></label>
      <label>Risque <select name="risk">${Object.entries(RISK).map(([k, r]) => `<option value="${k}" ${(t.risk || 'low') === k ? 'selected' : ''}>${r.label}</option>`).join('')}</select></label>
      <label>Version du jeu <input name="patch" maxlength="20" placeholder="ex : 4.4" value="${esc(t.patch || '')}"></label>
      <label class="tip-wide">Comment faire <textarea name="body" rows="7" maxlength="4000" required placeholder="Les étapes, les pièges à éviter, où vendre, combien de temps ça prend…">${esc(t.body || '')}</textarea></label>
    </div>
    <p class="error" id="tip-error" hidden></p>
    <div class="tip-form-actions">
      <button type="submit" class="btn btn-primary">${ui.editing ? 'Enregistrer' : 'Publier'}</button>
      <button type="button" class="btn btn-ghost" data-tip-act="cancel">Annuler</button>
    </div>
  </form>`;
}

function filtered() {
  const me = c.state.user?.id;
  let list = tips().filter((t) =>
    (!ui.activity || t.activity === ui.activity)
    && (!ui.mine || t.author_id === me)
    && (!ui.q || [t.title, t.body, t.ship, t.location, c.pseudo(t.author_id)].some((x) => String(x || '').toLowerCase().includes(ui.q))));
  const by = {
    top: (a, b) => score(b).total - score(a).total || (b.per_hour || 0) - (a.per_hour || 0),
    hour: (a, b) => (b.per_hour || 0) - (a.per_hour || 0),
    budget: (a, b) => (a.budget ?? Infinity) - (b.budget ?? Infinity) || (b.per_hour || 0) - (a.per_hour || 0),
    new: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
  }[ui.sort];
  list = [...list].sort(by);
  return list;
}

function renderList() {
  const { $, esc, fmt, fmtShort, timeAgo, specById, pseudo } = c;
  const list = filtered();
  $('#tip-count').textContent = tips().length ? `${list.length} bon${list.length > 1 ? 's' : ''} plan${list.length > 1 ? 's' : ''}${list.length !== tips().length ? ` sur ${tips().length}` : ''}` : '';
  if (!list.length) {
    $('#tip-list').innerHTML = `<p class="empty">${tips().length ? 'Aucun bon plan ne correspond à ta recherche.' : 'Aucun bon plan pour l\'instant. Sois le premier à partager ta méthode !'}</p>`;
    return;
  }
  $('#tip-list').innerHTML = list.map((t) => {
    const s = score(t);
    const sp = specById(t.activity);
    const own = t.author_id === c.state.user?.id;
    const long = t.body.length > 420 || t.body.split('\n').length > 7;
    const open = ui.expanded.has(t.id);
    const risk = RISK[t.risk] || RISK.low;
    const outdated = s.down > s.up && s.down >= 2;
    return `<article class="tip ${outdated ? 'outdated' : ''}">
      <div class="tip-head">
        <h3>${esc(t.title)}</h3>
        ${t.per_hour ? `<span class="tip-rate" title="${fmt(t.per_hour)} aUEC par heure (estimation de l'auteur)">~${fmtShort(t.per_hour)}<small>/h</small></span>` : ''}
      </div>
      <div class="tip-chips">
        ${sp ? `<span class="chip">${sp.icon} ${esc(sp.label)}</span>` : ''}
        <span class="chip">💼 ${t.budget ? `Mise : ${fmtShort(t.budget)}` : t.budget === 0 ? 'Sans mise de départ' : 'Mise non précisée'}</span>
        ${t.ship ? `<span class="chip">🚀 ${esc(t.ship)}</span>` : ''}
        ${t.location ? `<span class="chip">📍 ${esc(t.location)}</span>` : ''}
        <span class="chip risk-${risk.cls}">${risk.label}</span>
        ${t.patch ? `<span class="chip">🛠 Testé en ${esc(t.patch)}</span>` : ''}
      </div>
      ${outdated ? '<p class="tip-warn">⚠ Plusieurs joueurs disent que ça ne marche plus (patch ?)</p>' : ''}
      <div class="tip-body ${long && !open ? 'clamp' : ''}">${esc(t.body)}</div>
      ${long ? `<button type="button" class="link tip-more" data-tip-act="more" data-id="${t.id}">${open ? 'Réduire' : 'Lire la suite'}</button>` : ''}
      <div class="tip-foot">
        <span class="muted small">par <strong>${esc(pseudo(t.author_id) || 'ancien membre')}</strong> · ${timeAgo(t.created_at)}${t.updated_at && t.updated_at.slice(0, 16) !== t.created_at.slice(0, 16) ? ` · modifié ${timeAgo(t.updated_at)}` : ''}</span>
        <span class="tip-votes">
          <button type="button" class="vote ${s.mine > 0 ? 'on up' : ''}" data-tip-vote="1" data-id="${t.id}" ${own ? 'disabled title="Tu ne peux pas voter pour ton propre bon plan"' : 'title="J\'ai testé : ça marche"'}>👍 Ça marche <b>${s.up}</b></button>
          <button type="button" class="vote ${s.mine < 0 ? 'on down' : ''}" data-tip-vote="-1" data-id="${t.id}" ${own ? 'disabled title="Tu ne peux pas voter pour ton propre bon plan"' : 'title="Ne marche plus (patch, nerf…)"'}>👎 Ne marche plus <b>${s.down}</b></button>
          ${canEdit(t) ? `<button type="button" class="icon-btn" data-tip-act="edit" data-id="${t.id}" title="Modifier">✏</button><button type="button" class="icon-btn" data-tip-act="del" data-id="${t.id}" title="Supprimer">🗑</button>` : ''}
        </span>
      </div>
    </article>`;
  }).join('');
}

async function onClick(e) {
  if (e.target.closest('#tip-new-btn')) { ui.formOpen = true; ui.editing = null; renderForm(); c.$('#tip-form [name=title]').focus(); return; }
  const v = e.target.closest('[data-tip-vote]');
  if (v) { vote(Number(v.dataset.id), Number(v.dataset.tipVote)); return; }
  const a = e.target.closest('[data-tip-act]');
  if (!a) return;
  const id = Number(a.dataset.id);
  const act = a.dataset.tipAct;
  if (act === 'cancel') { ui.formOpen = false; ui.editing = null; renderForm(); }
  if (act === 'more') { if (ui.expanded.has(id)) ui.expanded.delete(id); else ui.expanded.add(id); renderList(); }
  if (act === 'edit') {
    ui.formOpen = true; ui.editing = id; renderForm();
    c.$('#tip-form-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  if (act === 'del') {
    const t = tips().find((x) => x.id === id);
    if (!t || !confirm(`Supprimer le bon plan « ${t.title} » ?`)) return;
    const { error } = await c.sb.from('money_tips').delete().eq('id', id);
    if (error) return c.toast(error.message, true);
    c.state.tips = tips().filter((x) => x.id !== id);
    c.state.tipVotes = votes().filter((x) => x.tip_id !== id);
    c.toast('Bon plan supprimé');
    renderList();
  }
}

async function vote(id, value) {
  const me = c.state.user.id;
  const cur = votes().find((x) => x.tip_id === id && x.user_id === me);
  let error;
  if (cur && cur.value === value) {
    ({ error } = await c.sb.from('tip_votes').delete().eq('tip_id', id).eq('user_id', me));
    if (!error) c.state.tipVotes = votes().filter((x) => x !== cur);
  } else if (cur) {
    ({ error } = await c.sb.from('tip_votes').update({ value }).eq('tip_id', id).eq('user_id', me));
    if (!error) cur.value = value;
  } else {
    ({ error } = await c.sb.from('tip_votes').insert({ tip_id: id, user_id: me, value }));
    if (!error) c.state.tipVotes = [...votes(), { tip_id: id, user_id: me, value, created_at: new Date().toISOString() }];
  }
  if (error) return c.toast(error.message, true);
  renderList();
}

async function onSubmit(e) {
  if (e.target.id !== 'tip-form') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const err = c.$('#tip-error');
  const amount = (name) => {
    const raw = String(f.get(name) || '').trim();
    if (!raw) return null;
    const n = c.parseAmount(raw);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : NaN;
  };
  const row = {
    title: String(f.get('title') || '').trim(),
    activity: f.get('activity') || null,
    per_hour: amount('per_hour'),
    budget: amount('budget'),
    ship: String(f.get('ship') || '').trim() || null,
    location: String(f.get('location') || '').trim() || null,
    risk: f.get('risk') || 'low',
    patch: String(f.get('patch') || '').trim() || null,
    body: String(f.get('body') || '').trim(),
  };
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  if (row.title.length < 3) return fail('Donne un titre d\'au moins 3 caractères.');
  if (row.body.length < 10) return fail('Explique un peu plus comment faire (10 caractères minimum).');
  if (Number.isNaN(row.per_hour) || Number.isNaN(row.budget)) return fail('Montant invalide : écris par exemple 250000, 250k ou 1,5M.');
  const btn = e.target.querySelector('[type=submit]');
  btn.disabled = true;
  let res;
  if (ui.editing) res = await c.sb.from('money_tips').update(row).eq('id', ui.editing).select().single();
  else res = await c.sb.from('money_tips').insert({ ...row, author_id: c.state.user.id }).select().single();
  btn.disabled = false;
  if (res.error) return fail(res.error.message);
  const saved = res.data;
  if (saved) {
    const i = tips().findIndex((x) => x.id === saved.id);
    if (i >= 0) c.state.tips[i] = saved; else c.state.tips = [...tips(), saved];
  }
  const wasEditing = !!ui.editing;
  c.toast(wasEditing ? 'Bon plan modifié' : '💡 Bon plan publié, merci !');
  ui.formOpen = false; ui.editing = null;
  if (!wasEditing && saved) ui.sort = 'new'; // on voit tout de suite son bon plan en haut
  render();
}
