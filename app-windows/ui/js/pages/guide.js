// Guides des métiers (Outils › Ravitaillement, Outils › Mercenaire), comme sur le site
import { html } from '../lib/html.js';
import { GUIDES } from '../lib/guides.js';
import { Panel } from '../ui/kit.js';

const open = (url) => window.open(url, '_blank');
function Block({ b }) {
  return html`<${Panel} title=${b.h}>
    ${b.text ? html`<p class="gd-text">${b.text}</p>` : null}
    ${b.steps ? html`<ol class="mn-steps gd-steps">${b.steps.map(([t, p]) => html`<li key=${t}><strong>${t}</strong><p>${p}</p></li>`)}</ol>` : null}
    ${b.list ? html`<dl class="gd-list">${b.list.map(([t, p]) => html`<div key=${t}><dt>${t}</dt><dd>${p}</dd></div>`)}</dl>` : null}
    ${b.after ? html`<p class="gd-text muted">${b.after}</p>` : null}
  <//>`;
}
function Guide({ kind }) {
  const g = GUIDES[kind];
  return html`<div class="page guide">
    <div class="home-head"><div><h1>${g.icon} ${g.title}</h1><p class="muted">${g.intro}</p></div></div>
    <div class="gd-grid">
      <div class="gd-main">${g.blocks.map((b) => html`<${Block} key=${b.h} b=${b} />`)}</div>
      <div class="gd-side">
        <${Panel} class="gd-tiers" title=${g.tiers.title}>
          <p class="muted small">${g.tiers.note}</p>
          ${g.tiers.groups.map((gr) => html`<div key=${gr.h} class="gd-tgroup">
            <h3 class="sub-h">${gr.h}</h3>
            <div class="tierlist">${gr.rows.map(([t, name, why]) => html`<div key=${name} class="tier-row">
              <div class="tier-label" style=${`--tc: var(--tier-${t})`}>${t}</div>
              <div class="gd-tier"><strong>${name}</strong><span class="muted small">${why}</span></div>
            </div>`)}</div>
          </div>`)}
        <//>
        <${Panel} title="Sources">
          <ul class="gd-sources">${g.sources.map(([l, u]) => html`<li key=${u}><button type="button" class="link" onClick=${() => open(u)}>${l}</button></li>`)}</ul>
          <p class="muted small">Le jeu change à chaque patch : vérifie les détails dans le Contract Manager.</p>
        <//>
      </div>
    </div>
  </div>`;
}
export const Refuel = () => html`<${Guide} kind="refuel" />`;
export const Merc = () => html`<${Guide} kind="merc" />`;
