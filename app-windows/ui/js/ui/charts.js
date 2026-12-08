// Graphiques de la console (SVG, sans bibliothèque) : courbes avec repère au survol, anneaux
// Couleurs vérifiées pour le fond sombre (contraste, daltonisme) ; identité jamais portée par la couleur seule
import { useState, useRef, useEffect, useCallback } from 'preact/hooks';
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

// ---------------------------------------------------------------- colonnes et barres (page Stats)
// échelle « ronde » : pas de 1, 2, 2,5 ou 5 × 10^n, 4 graduations au plus
function niceScale(maxVal, ticks = 4) {
  if (!(maxVal > 0)) return { max: 1, step: 0.25 };
  const raw = maxVal / ticks;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  return { max: step * Math.ceil(maxVal / step - 1e-9), step };
}
const tickTxt = (v) => (v >= 1e4 ? fmtShort(v) : Number.isInteger(v) ? fmt(v) : v.toLocaleString('fr-FR', { maximumFractionDigits: 2 }));
// colonne arrondie côté donnée (4 px), carrée côté base
function colPath(x, y, w, h) {
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** tableau des valeurs d'un graphique (lecture sans la couleur ni le survol) */
function ValueTable({ data, fmtVal, unit }) {
  return html`<details class="vt"><summary>Voir le tableau</summary>
    <table class="table"><tbody>${data.map((d) => html`<tr key=${d.label}><td>${d.label}</td><td class="num">${fmtVal(d.value)}${unit ? ` ${unit}` : ''}</td></tr>`)}</tbody></table>
  </details>`;
}

/** largeur réelle d'un bloc (le graphique est dessiné à l'échelle 1 : textes nets, taille constante) */
function useWidth(def = 600) {
  const [w, setW] = useState(def);
  const ro = useRef(null);
  // référence « rappel » : suit aussi un graphique qui apparaît plus tard (période vide puis remplie)
  const ref = useCallback((el) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    ro.current = new ResizeObserver(([e]) => { const v = Math.round(e.contentRect.width); if (v > 0) setW(v); });
    ro.current.observe(el);
  }, []);
  useEffect(() => () => ro.current?.disconnect(), []);
  return [ref, w];
}

/** colonnes (une série) : data = [{ label, value, title, tip }] ; la plus haute est chiffrée, les autres au survol */
export function Columns({ data, label, fmtVal = fmt, unit = 'aUEC', height = 210, color, empty = 'Pas encore de données sur cette période.' }) {
  const [hi, setHi] = useState(null);
  const [box, width] = useWidth();
  if (!data.some((d) => d.value > 0)) return html`<p class="empty">${empty}</p>`;
  const W = Math.max(260, width);
  const H = height;
  const pl = 50; const pr = 8; const pt = 20; const pb = 26;
  const { max, step } = niceScale(Math.max(...data.map((d) => d.value)));
  const n = data.length;
  const slot = (W - pl - pr) / n;
  const bw = Math.max(6, Math.min(44, slot * 0.6));
  const x = (i) => pl + i * slot + (slot - bw) / 2;
  const y = (v) => pt + (H - pt - pb) * (1 - v / max);
  const every = Math.max(1, Math.ceil(n / Math.max(3, Math.floor((W - pl) / 64))));
  const top = data.reduce((m, d, i) => (d.value > data[m].value ? i : m), 0);
  const c = color || chartColors().group;
  const ticks = [];
  for (let v = 0; v <= max + step / 1000; v += step) ticks.push(v);
  const cur = hi != null ? data[hi] : null;
  return html`<div class="chart colchart">
    <div class="chart-box" ref=${box} onMouseLeave=${() => setHi(null)}>
      <svg viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} role="img" aria-label=${label}>
        ${ticks.map((v, i) => html`<g key=${v}>
          <line class=${i ? 'grid' : 'base'} x1=${pl} x2=${W - pr} y1=${y(v)} y2=${y(v)} />
          <text class="ax" x=${pl - 8} y=${y(v) + 4} text-anchor="end">${tickTxt(v)}</text>
        </g>`)}
        ${data.map((d, i) => (d.value > 0 ? html`<path key=${`b${i}`} d=${colPath(x(i), y(d.value), bw, y(0) - y(d.value))} fill=${c} class=${hi != null && hi !== i ? 'mk dim' : 'mk'} />` : null))}
        ${hi == null && data[top].value > 0 ? html`<text class="ax strong" x=${x(top) + bw / 2} y=${y(data[top].value) - 6} text-anchor="middle">${fmtVal(data[top].value)}</text>` : null}
        ${data.map((d, i) => (i % every === 0 || i === n - 1 ? html`<text key=${`l${i}`} class="ax" x=${x(i) + bw / 2} y=${H - 8} text-anchor="middle">${d.label}</text>` : null))}
        ${data.map((d, i) => html`<rect key=${`h${i}`} class="hit" x=${pl + i * slot} y=${pt} width=${slot} height=${H - pt - pb} fill="transparent" tabindex="0"
          aria-label=${d.tip || `${d.label} : ${fmtVal(d.value)} ${unit}`} onMouseEnter=${() => setHi(i)} onFocus=${() => setHi(i)} onBlur=${() => setHi(null)} />`)}
      </svg>
      ${cur ? html`<div class=${`chart-tip ${hi > n / 2 ? 'left' : ''}`} style=${`left:${((x(hi) + bw / 2) / W) * 100}%`}>
        <b>${cur.title || cur.label}</b><span>${cur.tip || `${fmtVal(cur.value)} ${unit}`}</span>
      </div>` : null}
    </div>
    <${ValueTable} data=${data} fmtVal=${fmtVal} unit=${unit} />
  </div>`;
}

/** barres horizontales chiffrées : data = [{ label, value, tip, color }] ; le détail s'affiche sous la liste au survol */
export function Bars({ data, fmtVal = fmtShort, color, label, empty = 'Pas encore de données sur cette période.' }) {
  const [hi, setHi] = useState(null);
  const list = data.filter((d) => d.value > 0);
  if (!list.length) return html`<p class="empty">${empty}</p>`;
  const max = Math.max(...list.map((d) => d.value));
  const c = color || chartColors().group;
  return html`<div class="hbars-wrap">
    <ul class="hbars" aria-label=${label} onMouseLeave=${() => setHi(null)}>
      ${list.map((d, i) => html`<li key=${d.label} class=${hi != null && hi !== i ? 'dim' : ''} tabindex="0"
        onMouseEnter=${() => setHi(i)} onFocus=${() => setHi(i)} onBlur=${() => setHi(null)}>
        <span class="hb-l" title=${d.label}>${d.label}</span>
        <span class="hb-track"><i style=${`width:${Math.max(1.5, (d.value / max) * 100)}%;--c:${d.color || c}`}></i></span>
        <span class="hb-v">${fmtVal(d.value)}</span>
      </li>`)}
    </ul>
    <p class="hb-detail" aria-live="polite">${hi != null ? list[hi].tip || `${list[hi].label} : ${fmtVal(list[hi].value)}` : 'Survole une barre pour le détail.'}</p>
  </div>`;
}
