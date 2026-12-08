// Graphiques de la console (SVG, sans bibliothèque) : courbes avec repère au survol, anneaux
// Couleurs vérifiées pour le fond sombre (contraste, daltonisme) ; identité jamais portée par la couleur seule
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { fmt, fmtShort } from '../lib/util.js';
import { theme } from '../lib/store.js';

// couleurs des graphiques, une version par thème (contraste et daltonisme vérifiés sur chaque fond)
const ACT_DARK = {
  Salvage: '#2bb57c', Minage: '#2a9fd6', 'Cargo / Commerce': '#cf8c22', Primes: '#e5525f',
  Missions: '#9a6fe6', 'Récupération / Loot': '#d4689a', Autre: '#6b7385',
};
const ACT_LIGHT = {
  Salvage: '#17845a', Minage: '#2369b5', 'Cargo / Commerce': '#9a7a00', Primes: '#b5203a',
  Missions: '#5f55d8', 'Récupération / Loot': '#b44a95', Autre: '#6b6560',
};
const C_DARK = { group: '#4a9cd0', perso: '#d38c25', pot: '#9a6fe6', ring: '#121824' };
const C_LIGHT = { group: '#2a72a6', perso: '#a05e0c', pot: '#7448cf', ring: '#efe8e0' };
export const actColor = (a) => (theme.value === 'light' ? ACT_LIGHT : ACT_DARK)[a];
export const chartColors = () => (theme.value === 'light' ? C_LIGHT : C_DARK);

function niceMax(m) {
  const p = 10 ** Math.floor(Math.log10(m));
  for (const f of [1, 2, 4, 8, 10]) if (f * p >= m) return f * p;
  return 10 * p;
}

/** courbes : labels = abscisses, series = [{ name, color, values (null = pas de point), dash }] */
export function LineChart({ labels, series, height = 230, label, tip }) {
  const [hi, setHi] = useState(null);
  const W = 680;
  const H = height;
  const pl = 52; const pr = 14; const pt = 14; const pb = 28;
  const all = series.flatMap((s) => s.values.filter((v) => v != null));
  const max = niceMax(Math.max(1, ...all));
  const step = labels.length > 1 ? (W - pl - pr) / (labels.length - 1) : 0;
  const x = (i) => pl + i * step;
  const y = (v) => pt + (H - pt - pb) * (1 - v / max);
  const path = (vals) => {
    let d = '';
    let pen = false;
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const every = Math.ceil(labels.length / 12);
  return html`<div class="chart">
    ${series.length > 1 ? html`<div class="legend">${series.map((s) => html`<span key=${s.name}><i class=${s.dash ? 'dash' : ''} style=${`--c:${s.color}`}></i>${s.name}</span>`)}</div>` : null}
    <div class="chart-box" onMouseLeave=${() => setHi(null)}>
      <svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${label}>
        ${[0, 0.25, 0.5, 0.75, 1].map((t) => html`<g key=${t}>
          <line class="grid" x1=${pl} x2=${W - pr} y1=${y(max * t)} y2=${y(max * t)} />
          <text class="ax" x=${pl - 8} y=${y(max * t) + 4} text-anchor="end">${fmtShort(max * t)}</text>
        </g>`)}
        ${labels.map((l, i) => (i % every === 0 || i === labels.length - 1 ? html`<text key=${i} class="ax" x=${x(i)} y=${H - 8} text-anchor="middle">${l}</text>` : null))}
        ${hi != null ? html`<line class="cross" x1=${x(hi)} x2=${x(hi)} y1=${pt} y2=${H - pb} />` : null}
        ${series.map((s) => html`<path key=${s.name} d=${path(s.values)} fill="none" stroke=${s.color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray=${s.dash ? '5 5' : null} />`)}
        ${hi != null ? series.map((s) => (s.values[hi] != null ? html`<circle key=${s.name} cx=${x(hi)} cy=${y(s.values[hi])} r="4.5" fill=${s.color} stroke=${chartColors().ring} stroke-width="2" />` : null)) : null}
        ${labels.map((_, i) => html`<rect key=${i} x=${x(i) - step / 2} y=${pt} width=${Math.max(step, 8)} height=${H - pt - pb} fill="transparent" onMouseEnter=${() => setHi(i)} />`)}
      </svg>
      ${hi != null ? html`<div class=${`chart-tip ${hi > labels.length / 2 ? 'left' : ''}`} style=${`left:${(x(hi) / W) * 100}%`}>
        <b>${tip ? tip(hi) : labels[hi]}</b>
        ${series.map((s) => (s.values[hi] != null ? html`<span key=${s.name}><i class=${s.dash ? 'dash' : ''} style=${`--c:${s.color}`}></i>${s.name}<em>${fmt(s.values[hi])}</em></span>` : null))}
      </div>` : null}
    </div>
  </div>`;
}

/** anneau : items = [{ name, value, color }] ; légende chiffrée à côté */
export function Donut({ items, label, empty = 'Rien sur cette période.' }) {
  const [hi, setHi] = useState(null);
  const list = items.filter((x) => x.value > 0);
  const total = list.reduce((t, x) => t + x.value, 0);
  if (!total) return html`<p class="empty">${empty}</p>`;
  const r = 62;
  const circ = 2 * Math.PI * r;
  const gap = list.length > 1 ? 2.5 : 0;
  let acc = 0;
  const cur = hi != null ? list[hi] : null;
  return html`<div class="donut">
    <svg viewBox="0 0 160 160" role="img" aria-label=${label} onMouseLeave=${() => setHi(null)}>
      <circle cx="80" cy="80" r=${r} fill="none" stroke="var(--well)" stroke-width="22" />
      ${list.map((it, i) => {
        const len = (it.value / total) * circ;
        const seg = html`<circle key=${it.name} cx="80" cy="80" r=${r} fill="none" stroke=${it.color} stroke-width=${hi === i ? 26 : 22}
          stroke-dasharray=${`${Math.max(0.5, len - gap)} ${circ}`} stroke-dashoffset=${-acc} transform="rotate(-90 80 80)"
          onMouseEnter=${() => setHi(i)} style="cursor:default" />`;
        acc += len;
        return seg;
      })}
      <text x="80" y="76" text-anchor="middle" class="d-big">${fmtShort(cur ? cur.value : total)}</text>
      <text x="80" y="96" text-anchor="middle" class="d-small">${cur ? `${Math.round((cur.value / total) * 100)} % · ${cur.name.split(' /')[0]}` : 'aUEC au total'}</text>
    </svg>
    <ul class="d-legend">${list.map((it, i) => html`<li key=${it.name} class=${hi === i ? 'on' : ''} onMouseEnter=${() => setHi(i)} onMouseLeave=${() => setHi(null)}>
      <i style=${`--c:${it.color}`}></i><span class="d-name">${it.name}</span><span class="d-val">${fmtShort(it.value)}</span><span class="d-pct">${Math.round((it.value / total) * 100)} %</span>
    </li>`)}</ul>
  </div>`;
}
