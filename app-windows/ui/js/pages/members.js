// Membres : l'orga rangée par spécialité, grade et progression de chacun (clic = son profil)
import { html } from '../lib/html.js';
import { data, user, openProfile } from '../lib/store.js';
import { gradeOf, inGame, activeFleet } from '../lib/rules.js';
import { fmt, fmtShort, SPECIALTIES, LEVELS, specById } from '../lib/util.js';
import { Panel, Empty } from '../ui/kit.js';

function MemberCard({ p }) {
  const g = gradeOf(p.id, p.specialty);
  const secs = (p.secondary || []).filter((x) => x !== p.specialty).map((x) => gradeOf(p.id, x)).filter(Boolean);
  const total = data.gains.value.filter((x) => x.player_id === p.id).reduce((t, x) => t + Number(x.amount), 0);
  const ships = activeFleet().filter((r) => r.owner_id === p.id).length;
  const me = p.id === user.value?.id;
  const open = () => openProfile(p.id);
  return html`<article class=${`mb-card ${me ? 'me' : ''}`} style=${g ? `--gc:${g.spec.color}` : ''} role="button" tabindex="0" title="Voir le profil"
    onClick=${open} onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
    <div class="mb-head">
      <strong class="mb-name">${inGame(p) ? html`<i class="dot on" title="En jeu"></i>` : null}${p.pseudo}${me ? html` <small class="muted">(moi)</small>` : null}</strong>
      ${g ? html`<span class="mb-level">Niv. ${g.n}</span>` : null}
    </div>
    ${g ? html`
      <div class="mb-rank">${g.spec.icon} ${g.spec.label} · <b>${g.name}</b></div>
      <div class="mb-bar"><span style=${`width:${g.pct}%`}></span></div>
      <div class="muted small">${fmt(g.amount)} aUEC${g.next ? ` / ${fmtShort(g.next.min)} pour ${g.next.name}` : ' · niveau max 🏆'}</div>`
      : html`<div class="muted small">${me ? 'Choisis ta spécialité dans ton profil.' : 'Pas encore de spécialité.'}</div>`}
    ${secs.length ? html`<div class="mb-secs">${secs.map((x) => html`<span key=${x.spec.id} class="grade" style=${`--gc:${x.spec.color}`} title=${`${x.spec.label} · ${x.name}`}>${x.spec.icon} ${x.spec.label} ${x.n}</span>`)}</div>` : null}
    <div class="mb-stats"><span title="Gagné au total">💰 ${fmtShort(total)}</span><span title="Vaisseaux">🚀 ${ships}</span></div>
  </article>`;
}

export function Members() {
  const profiles = data.profiles.value;
  const groups = [...SPECIALTIES.map((sp) => ({ sp, list: profiles.filter((p) => p.specialty === sp.id) })),
    { sp: null, list: profiles.filter((p) => !specById(p.specialty)) }].filter((g) => g.list.length);
  const sortKey = (p) => gradeOf(p.id, p.specialty)?.amount || 0;
  return html`<div class="page members">
    <div class="home-head"><div><h1>Membres</h1><p class="muted">${profiles.length} membre${profiles.length > 1 ? 's' : ''}, rangés par spécialité. Le niveau monte avec l'argent gagné dans les tâches du secteur. Clique sur quelqu'un pour voir son profil.</p></div></div>
    <details class="pn levels">
      <summary>Les niveaux</summary>
      <ol class="ladder">${LEVELS.map((l) => html`<li key=${l.n}><b>${l.n}</b> ${l.name}<span>${l.min ? `dès ${fmtShort(l.min)}` : 'départ'}</span></li>`)}</ol>
    </details>
    ${groups.length ? groups.map(({ sp, list }) => html`<${Panel} key=${sp ? sp.id : 'none'} class="mb-group" title=${sp ? `${sp.icon} ${sp.label}` : 'Sans spécialité'} aside=${`${list.length} membre${list.length > 1 ? 's' : ''}`}>
      <div class="mb-grid">${list.slice().sort((a, b) => sortKey(b) - sortKey(a) || a.pseudo.localeCompare(b.pseudo, 'fr')).map((p) => html`<${MemberCard} key=${p.id} p=${p} />`)}</div>
    <//>`) : html`<${Empty}>Aucun membre pour l'instant.<//>`}
  </div>`;
}
