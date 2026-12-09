// Petites pièces d'interface de la console : icônes, panneaux, segments, jauges, pseudo + grade
import { html } from '../lib/html.js';
import { pseudo } from '../lib/store.js';
import { mainGrade } from '../lib/rules.js';

// icônes au trait (1,75 px, 24 × 24)
const P = {
  compass: () => html`<circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"/>`,
  home: () => html`<path d="M4 11l8-7 8 7"/><path d="M6 9.8V20h12V9.8"/><path d="M10 20v-5h4v5"/>`,
  target: () => html`<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/>`,
  calendar: () => html`<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M9 15l2 2 4-4"/>`,
  week: () => html`<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 16.8h2M11 16.8h2"/>`,
  clock: () => html`<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
  logbook: () => html`<path d="M6 4h11a1 1 0 0 1 1 1v15H7.5A1.5 1.5 0 0 1 6 18.5z"/><path d="M6 18.5A1.5 1.5 0 0 1 7.5 17H18"/><path d="M10 4v6l1.5-1.2L13 10V4"/>`,
  bars: () => html`<path d="M6 17v-5M11 17V7M16 17v-8M3.5 20.5h17"/>`,
  bulb: () => html`<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>`,
  patch: () => html`<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M12.5 10l.9 1.9 1.9.9-1.9.9-.9 1.9-.9-1.9-1.9-.9 1.9-.9z"/>`,
  bell: () => html`<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>`,
  columns: () => html`<path d="M3 9l9-5 9 5"/><path d="M5.5 10v8M10 10v8M14 10v8M18.5 10v8M3 20.5h18"/>`,
  people: () => html`<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.6 14.6c2.2-.3 4.2 1 4.9 3.6"/>`,
  idcard: () => html`<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 15.5c.5-1.3 1.6-2 3-2s2.5.7 3 2M14 10h4M14 13h3"/>`,
  ship: () => html`<path d="M12 3l3 7 5 3-5 1.5L13 21h-2l-2-6.5L4 13l5-3z"/>`,
  history: () => html`<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5V8h3.5"/><path d="M12 8v4.5l3 2"/>`,
  wrench: () => html`<path d="M14.6 5.4a4 4 0 0 0-5.2 5.2L4 16l4 4 5.4-5.4a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.6-.5-.5-2.6z"/>`,
  gem: () => html`<path d="M7 4h10l4 5-9 11L3 9z"/><path d="M3 9h18M9.5 4L12 9l2.5-5M12 9v11"/>`,
  fuel: () => html`<path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16"/><path d="M3 21h13M7 8h5"/><path d="M15 9h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3"/>`,
  crosshair: () => html`<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>`,
  recycle: () => html`<path d="M20 12a8 8 0 0 1-13.7 5.6"/><path d="M4 12a8 8 0 0 1 13.7-5.6"/><path d="M18 3v4h-4M6 21v-4h4"/>`,
  crate: () => html`<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>`,
  coins: () => html`<ellipse cx="9" cy="7" rx="5" ry="2.5"/><path d="M4 7v4c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5V7"/><path d="M14 10.6c3.3 0 6 1.1 6 2.5v4c0 1.4-2.7 2.5-6 2.5-2.4 0-4.4-.6-5.4-1.4"/>`,
  shield: () => html`<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z"/>`,
  gear: () => html`<circle cx="12" cy="12" r="3"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1"/>`,
  monitor: () => html`<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.5V20"/>`,
  pin: () => html`<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/>`,
  pencil: () => html`<path d="M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z"/><path d="M13.5 7.5l3 3"/>`,
  layers: () => html`<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1"/>`,
  play: () => html`<path d="M8 5.5v13l10-6.5z"/>`,
  search: () => html`<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>`,
  power: () => html`<path d="M12 3v8"/><path d="M6.6 6.6a7.5 7.5 0 1 0 10.8 0"/>`,
  reload: () => html`<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>`,
  plus: () => html`<path d="M12 5v14M5 12h14"/>`,
  chat: () => html`<path d="M4 5.5h16v10.5H9.5L5 19.5V16H4z"/><path d="M8 10h8M8 13h5"/>`,
  chevron: () => html`<path d="M9 6l6 6-6 6"/>`,
  close: () => html`<path d="M6 6l12 12M18 6L6 18"/>`,
  external: () => html`<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>`,
  folder: () => html`<path d="M3.5 6.5a1 1 0 0 1 1-1h4.2l2 2h8.8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>`,
  wifi: () => html`<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1" fill="currentColor" stroke="none"/>`,
  check: () => html`<path d="M5 12.5l4.5 4.5L19 7.5"/>`,
  sun: () => html`<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>`,
  moon: () => html`<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>`,
  logout: () => html`<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>`,
};
export function Icon({ name, size = 20, class: cls = '' }) {
  return html`<svg class=${`ic ${cls}`} viewBox="0 0 24 24" width=${size} height=${size} fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ? P[name]() : null}</svg>`;
}

export function Panel({ title, aside, class: cls = '', children }) {
  return html`<section class=${`pn ${cls}`}>
    ${title ? html`<h2 class="pn-h"><span>${title}</span>${aside ? html`<small>${aside}</small>` : null}</h2>` : null}
    ${children}
  </section>`;
}
export const Empty = ({ children }) => html`<p class="empty">${children}</p>`;
/** tuile de chiffre (plaque colorée ; tone = 1 à 8) */
export function Kpi({ label, value, sub, tone }) {
  return html`<div class=${`kpi k-${tone}`}><span class="kpi-l">${label}</span><span class="kpi-v">${value}</span>${sub ? html`<span class="kpi-s">${sub}</span>` : null}</div>`;
}

export function Seg({ value, options, onChange, label }) {
  return html`<div class="seg" role="group" aria-label=${label}>
    ${options.map((o) => html`<button type="button" class=${o.id === value ? 'on' : ''} aria-pressed=${o.id === value} title=${o.title || null} onClick=${() => onChange(o.id)}>${o.label}</button>`)}
  </div>`;
}

export function Gauge({ pct, label }) {
  const v = Math.max(0, Math.min(100, pct || 0));
  return html`<div class="gauge" role="progressbar" aria-label=${label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(v)}><span style=${`width:${v}%`}></span></div>`;
}

/** pastille de grade (secteur principal du joueur) */
export function Grade({ id }) {
  const g = mainGrade(id);
  if (!g) return null;
  return html`<span class="grade" style=${`--gc:${g.spec.color}`} title=${`${g.spec.label} · ${g.name} (niveau ${g.n})`}>${g.spec.icon} ${g.n}</span>`;
}
/** pseudo + grade */
export function Who({ id, strong = true }) {
  const name = pseudo(id);
  return html`<span class="who">${strong ? html`<strong>${name}</strong>` : name}<${Grade} id=${id} /></span>`;
}
