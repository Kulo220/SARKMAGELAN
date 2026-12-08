// Patch notes de Star Citizen : la plus récente en premier, recherche, texte mis en forme, comme sur le site
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { patches, loadMorePatches, markPatchesSeen, short } from '../lib/patches.js';
import { safeUrl } from '../lib/rules.js';
import { timeAgo } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';

/** texte brut des notes -> titres, listes et paragraphes */
function Formatted({ text }) {
  const lines = String(text || '').replace(/\\n/g, '\n').replace(/\r/g, '').split('\n')
    .map((l) => l.replace(/^(?:h[1-6]\s+)+/i, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^h[1-6]$/i.test(l));
  const out = [];
  let list = null;
  lines.forEach((l, i) => {
    const bullet = l.match(/^[-•*–]\s*(.+)$/);
    if (bullet) { if (!list) { list = []; out.push(list); } list.push(bullet[1]); return; }
    list = null;
    const heading = l.length < 70 && !/[.!?:,]$/.test(l) && /^[A-ZÀ-Ý0-9]/.test(l) && l.split(' ').length <= 9;
    out.push(heading ? html`<h4 key=${i}>${l}</h4>` : html`<p key=${i}>${l}</p>`);
  });
  if (!out.length) return html`<p class="muted">Texte indisponible.</p>`;
  return out.map((x, i) => (Array.isArray(x) ? html`<ul key=${`u${i}`}>${x.map((li, j) => html`<li key=${j}>${li}</li>`)}</ul>` : x));
}

export function PatchNotes() {
  const p = patches.value;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  useEffect(() => { if (!p.list.length && !p.loading) loadMorePatches(); }, []);
  useEffect(() => { markPatchesSeen(); }, [p.list[0]?.id]);
  const needle = q.trim().toLowerCase();
  const list = p.list.filter((x) => !needle || x.title.toLowerCase().includes(needle) || (x.translations?.en_EN || '').toLowerCase().includes(needle));
  return html`<div class="page patchnotes">
    <div class="home-head">
      <div><h1>Patch notes</h1><p class="muted">Notes officielles de chaque mise à jour de Star Citizen, la plus récente en premier. L'appli te prévient quand une nouvelle mise à jour sort.</p></div>
      <button type="button" class="btn btn-ghost" disabled=${p.loading} onClick=${() => loadMorePatches(true)}><${Icon} name="reload" size=${16} /> Recharger</button>
    </div>
    <${Panel}>
      <input type="search" class="pn-search" placeholder="Chercher (ex : 4.4, Pyro, cargo)" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} aria-label="Chercher dans les patch notes" />
      ${list.length ? html`<div class="patch-list">${list.map((x, i) => {
        const isOpen = open === x.id || (open === null && i === 0 && !needle);
        const tr = x.translations || {};
        const text = tr.fr_FR && tr.fr_FR !== tr.en_EN ? tr.fr_FR : tr.en_EN || '';
        const rsi = safeUrl(x.rsi_url);
        return html`<article key=${x.id} class=${`patch ${isOpen ? 'open' : ''}`}>
          <button type="button" class="patch-head" aria-expanded=${isOpen} onClick=${() => setOpen(isOpen ? -1 : x.id)}>
            <span class="patch-title">${i === 0 && !needle ? html`<span class="best-tag">Dernière</span> ` : null}${short(x.title)}</span>
            <span class="muted small">${x.created_at ? `${new Date(x.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}${Date.now() - new Date(x.created_at).getTime() < 172800e3 ? ` · ${timeAgo(x.created_at)}` : ''}` : ''}</span>
            <${Icon} name="chevron" size=${16} class=${isOpen ? 'rot' : ''} />
          </button>
          ${isOpen ? html`<div class="patch-body"><${Formatted} text=${text} />
            ${rsi ? html`<p class="muted small">Notes officielles (en anglais) : <button type="button" class="link" onClick=${() => window.open(rsi, '_blank')}>robertsspaceindustries.com</button></p>` : null}</div>` : null}
        </article>`;
      })}</div>` : p.loading ? null : html`<${Empty}>${p.error ? `Impossible de charger les patch notes (${p.error}).` : 'Aucune note trouvée.'}<//>`}
      ${p.loading ? html`<${Empty}>Chargement des notes de mise à jour…<//>` : null}
      ${!p.loading && p.page < p.last && !needle && p.list.length ? html`<p class="center"><button type="button" class="btn btn-ghost btn-sm" onClick=${() => loadMorePatches()}>Afficher plus de mises à jour</button></p>` : null}
      <p class="muted small">Source : comm-links de Roberts Space Industries, via l'API du Star Citizen Wiki.</p>
    <//>
  </div>`;
}
