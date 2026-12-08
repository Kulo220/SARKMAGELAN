// =====================================================================
//  Accueil : vue « 🥧 Camemberts » à la place des tuiles de stats
//  4 anneaux : gains par joueur, par activité, destination de l'argent,
//  temps de jeu par joueur. Survol d'une part = son détail au centre.
// =====================================================================
let c;
const VIEW_KEY = 'sark-home-view';
const PERIOD_KEY = 'sark-pies-period';
// palettes catégorielles, toujours dans cet ordre, lues dans le thème au moment du dessin (--pal-*, --dest-*) :
// appli Windows 1.2 = fond sombre ; site = mode clair ou sombre « atelier », même ordre que les spécialités.
// Chacune est validée daltonisme / contraste sur sa surface.
let PALETTE, OTHER, DEST;
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, def) => cs.getPropertyValue(name).trim() || def;
  PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'].map((def, i) => v(`--pal-${i}`, def));
  OTHER = v('--pal-other', '#5b6b7f');
  // destination de l'argent (3 parts, toutes voisines) : groupe / cagnotte / perso
  DEST = { goal: v('--dest-goal', PALETTE[0]), pot: v('--dest-pot', PALETTE[1]), perso: v('--dest-perso', PALETTE[2]) };
}
const PERIODS = [['today', 'Jour'], ['week', '7 jours'], ['month', 'Mois'], ['all', 'Saison']];
const ui = { view: 'tiles', period: 'all', hover: {} };

export function init(ctx) {
  c = ctx;
  try { ui.view = localStorage.getItem(VIEW_KEY) === 'pies' ? 'pies' : 'tiles'; } catch { /* indisponible */ }
  try { ui.period = localStorage.getItem(PERIOD_KEY) || 'all'; } catch { /* indisponible */ }
  c.$('#home-view-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    ui.view = b.dataset.view;
    try { localStorage.setItem(VIEW_KEY, ui.view); } catch { /* indisponible */ }
    render();
  });
  const card = c.$('#home-pies');
  card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pie-period]');
    if (!b) return;
    ui.period = b.dataset.piePeriod;
    try { localStorage.setItem(PERIOD_KEY, ui.period); } catch { /* indisponible */ }
    render();
  });
  // survol / focus d'une part ou d'une ligne de légende : détail au centre de l'anneau
  const hover = (e, on) => {
    const t = e.target.closest('[data-slice]');
    if (!t) return;
    const chart = t.closest('[data-chart]');
    const box = chart.querySelector('.pie-center');
    chart.querySelectorAll('[data-slice]').forEach((x) => x.classList.toggle('dim', on && x.dataset.slice !== t.dataset.slice));
    box.innerHTML = on ? t.closest('[data-chart]').querySelector(`template[data-tip="${t.dataset.slice}"]`).innerHTML : box.dataset.total;
  };
  card.addEventListener('mouseover', (e) => hover(e, true));
  card.addEventListener('mouseout', (e) => hover(e, false));
  card.addEventListener('focusin', (e) => hover(e, true));
  card.addEventListener('focusout', (e) => hover(e, false));
  document.addEventListener('sark-theme', render);
}

function startOf(period) {
  const today = c.localDate();
  if (period === 'today') return today;
  if (period === 'week') { const d = new Date(); d.setDate(d.getDate() - 6); return c.localDate(d); }
  if (period === 'month') return today.slice(0, 8) + '01';
  const s = c.currentSeason?.();
  return s ? s.started_at.slice(0, 10) : '0000-01-01';
}
const minutesOf = (g) => (g.started_at && g.ended_at ? c.minutesBetween(c.hhmm(g.started_at), c.hhmm(g.ended_at)) || 0 : 0);

/** Couleur fixe par joueur : les 6 meilleurs de la saison (même couleur dans tous les anneaux) */
function playerColors() {
  const from = startOf('all');
  const tot = new Map();
  for (const g of c.state.gains) if (g.earned_on >= from) tot.set(g.player_id, (tot.get(g.player_id) || 0) + Number(g.amount));
  const ids = [...tot.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  for (const p of c.state.profiles) if (!ids.includes(p.id)) ids.push(p.id);
  return new Map(ids.slice(0, PALETTE.length).map((id, i) => [id, PALETTE[i]]));
}

/** additionne par clé ; les clés sans couleur vont dans « Autres » */
function slices(rows, colorOf, labelOf) {
  const map = new Map();
  for (const [k, v] of rows) if (v > 0) map.set(k, (map.get(k) || 0) + v);
  const out = [];
  let other = 0;
  for (const [k, v] of map) { const col = colorOf(k); if (col) out.push({ key: String(k), label: labelOf(k), value: v, color: col }); else other += v; }
  out.sort((a, b) => b.value - a.value);
  if (other > 0) out.push({ key: '__other', label: 'Autres', value: other, color: OTHER });
  return out;
}

function arc(a0, a1, r0, r1) {
  const p = (a, r) => [Math.sin(a) * r, -Math.cos(a) * r].map((x) => x.toFixed(2)).join(' ');
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(a0, r1)} A${r1} ${r1} 0 ${large} 1 ${p(a1, r1)} L${p(a1, r0)} A${r0} ${r0} 0 ${large} 0 ${p(a0, r0)} Z`;
}

function donut({ id, title, data, fmtVal, shortVal = fmtVal, unit, totalLabel }) {
  const { esc } = c;
  const total = data.reduce((t, d) => t + d.value, 0);
  const center = total
    ? `<strong>${esc(shortVal(total))}</strong><span>${esc(unit)}</span><small>${esc(totalLabel)}</small>`
    : '<span class="muted">Rien sur<br>cette période</span>';
  let a = 0;
  const R0 = 60;
  const R1 = 92;
  const parts = data.map((d) => {
    const sweep = (d.value / total) * Math.PI * 2;
    const path = sweep >= Math.PI * 2 - 1e-6
      ? `<circle r="${(R0 + R1) / 2}" fill="none" stroke="${d.color}" stroke-width="${R1 - R0}" data-slice="${esc(d.key)}" tabindex="0"></circle>`
      : `<path d="${arc(a, a + sweep, R0, R1)}" fill="${d.color}" data-slice="${esc(d.key)}" tabindex="0"></path>`;
    a += sweep;
    return path;
  }).join('');
  const pct = (v) => `${(v / total * 100).toFixed(v / total < 0.1 ? 1 : 0).replace('.', ',')} %`;
  return `<figure class="pie" data-chart="${id}">
    <figcaption>${esc(title)}</figcaption>
    <div class="pie-ring">
      <svg viewBox="-100 -100 200 200" role="img" aria-label="${esc(title)}">${total ? parts : `<circle r="${(R0 + R1) / 2}" fill="none" stroke="var(--line)" stroke-width="${R1 - R0}"></circle>`}</svg>
      <div class="pie-center" data-total="${esc(center)}">${center}</div>
    </div>
    ${total ? `<ul class="pie-legend">${data.map((d) => `<li data-slice="${esc(d.key)}" tabindex="-1">
      <i style="background:${d.color}"></i><span class="pl-name" title="${esc(d.label)}">${esc(d.label)}</span><span class="pl-val" title="${esc(fmtVal(d.value))} ${esc(unit)}">${esc(shortVal(d.value))}</span><span class="pl-pct">${pct(d.value)}</span></li>`).join('')}</ul>` : ''}
    ${data.map((d) => `<template data-tip="${esc(d.key)}"><strong>${esc(pct(d.value))}</strong><span>${esc(d.label)}</span><small>${esc(fmtVal(d.value))} ${esc(unit)}</small></template>`).join('')}
  </figure>`;
}

export function render() {
  if (!c || !c.state.user) return;
  const pies = ui.view === 'pies';
  c.$$('#home-view-seg [data-view]').forEach((b) => { b.classList.toggle('active', b.dataset.view === ui.view); b.setAttribute('aria-pressed', b.dataset.view === ui.view); });
  c.$('#tab-today > .stats').hidden = pies;
  const card = c.$('#home-pies');
  card.hidden = !pies;
  if (!pies) return;
  readColors();

  const { fmt, pseudo, SPECIALTIES, state } = c;
  const from = startOf(ui.period);
  const to = c.localDate();
  const gains = state.gains.filter((g) => g.earned_on >= from && g.earned_on <= to);
  const pcol = playerColors();
  const spec = new Map(SPECIALTIES.map((s, i) => [s.id, { label: s.label, color: PALETTE[i] }]));
  const hours = (m) => (m >= 60 ? `${fmt(Math.floor(m / 60))} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);

  const charts = [
    donut({
      id: 'players', title: 'Gains par joueur', unit: 'aUEC', totalLabel: 'au total', fmtVal: fmt, shortVal: c.fmtShort,
      data: slices(gains.map((g) => [g.player_id, Number(g.amount)]), (k) => pcol.get(k), (k) => pseudo(k)),
    }),
    donut({
      id: 'activity', title: 'Gains par activité', unit: 'aUEC', totalLabel: 'au total', fmtVal: fmt, shortVal: c.fmtShort,
      data: slices(gains.map((g) => [g.activity, Number(g.amount)]), (k) => spec.get(k)?.color, (k) => spec.get(k)?.label || k || 'Autre'),
    }),
    donut({
      id: 'dest', title: 'Où va l\'argent', unit: 'aUEC', totalLabel: 'au total', fmtVal: fmt, shortVal: c.fmtShort,
      data: slices(gains.map((g) => [g.personal ? 'perso' : g.goal_id ? 'goal' : 'pot', Number(g.amount)]),
        (k) => DEST[k],
        (k) => ({ goal: 'Projets groupe', pot: 'Cagnotte', perso: 'Projets perso' })[k]),
    }),
    donut({
      id: 'time', title: 'Temps de jeu par joueur', unit: '', totalLabel: 'de jeu noté', fmtVal: hours,
      data: slices(gains.map((g) => [g.player_id, minutesOf(g)]), (k) => pcol.get(k), (k) => pseudo(k)),
    }),
  ];
  c.$('#pies-period').innerHTML = PERIODS.map(([k, l]) => `<button type="button" data-pie-period="${k}" class="${k === ui.period ? 'active' : ''}"${k === 'all' ? ' title="Depuis le début de la saison (dernier wipe)"' : ''}>${l}</button>`).join('');
  c.$('#pie-grid').innerHTML = charts.join('');
}
