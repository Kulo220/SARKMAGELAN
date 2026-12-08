// Le Pont : l'accueil de la console (jeu, session en direct, missions à noter, compte, orga)
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, me, pseudo, route, toast } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import { bridge } from '../lib/bridge.js';
import { live, sessions, prefs, openQuick, toggleOverlay, launchGame, validateOcr } from '../lib/desk.js';
import { pending, noteRun, noteMission } from '../lib/logsync.js';
import { goalProgress, nextEvent, inGame, sum } from '../lib/rules.js';
import { fmt, fmtShort, localDate, daysAgo, hms, durMin, timeAgo, cap } from '../lib/util.js';
import { Panel, Empty, Gauge } from '../ui/kit.js';

const go = (id) => { route.value = id; };

function Chrono({ since }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  return html`<p class="br-chrono">${hms(Date.now() - since)}</p>`;
}

function Strip() {
  const l = live();
  const p = prefs.value;
  if (l.running) {
    const syncTxt = l.sync === 'active' ? 'Synchro du jeu active' : l.sync === 'waiting' ? 'Synchro en attente du journal du jeu' : 'Synchro du jeu arrêtée';
    return html`<section class="br-strip on">
      <div class="br-status"><span class="br-light"></span><div>
        <p class="br-state">Star Citizen est lancé</p>
        <${Chrono} since=${l.since || Date.now()} />
        <p class="br-sub">${syncTxt}</p></div></div>
      <dl class="br-readouts">
        <div><dt>Noté cette session</dt><dd class="amber">+${fmt(l.earned)}</dd></div>
        <div><dt>Missions terminées</dt><dd>${l.missionsDone}</dd></div>
        <div><dt>Achats</dt><dd class=${l.buys ? 'neg' : ''}>${l.buys ? `−${fmt(l.buys)}` : '0'}</dd></div>
        <div><dt>Ventes</dt><dd class=${l.sells ? 'pos' : ''}>${l.sells ? `+${fmt(l.sells)}` : '0'}</dd></div>
      </dl>
      <div class="br-actions">
        <button type="button" class="btn btn-primary" onClick=${openQuick}>Noter un gain</button>
        ${bridge ? html`<button type="button" class="btn" onClick=${toggleOverlay}>${p.overlayVisible ? 'Masquer l\'overlay' : 'Afficher l\'overlay'}</button>` : null}
      </div></section>`;
  }
  const last = sessions.value[0];
  const lastTxt = last
    ? `Dernière session : ${new Date(last.start).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, ${durMin(last.minutes)}, +${fmt(last.earned)} aUEC notés.`
    : 'La synchro et l\'overlay démarrent tout seuls quand tu lances le jeu.';
  return html`<section class="br-strip off">
    <div class="br-status"><span class="br-light"></span><div>
      <p class="br-state">Star Citizen est fermé</p>
      <p class="br-chrono">Hors jeu</p>
      <p class="br-sub">${lastTxt}</p></div></div>
    <div class="br-actions">
      ${bridge ? html`<button type="button" class="btn btn-primary" onClick=${launchGame}>Lancer Star Citizen</button>` : null}
      <button type="button" class=${bridge ? 'btn' : 'btn btn-primary'} onClick=${openQuick}>Noter un gain</button>
    </div></section>`;
}

function Pending() {
  const list = pending.value;
  return html`<${Panel} class=${`br-wide ${list.length ? 'attn' : ''}`} title="Missions à noter" aside=${list.length ? `${list.length} en attente` : null}>
    ${list.length ? html`<ul class="br-list">${list.slice(0, 5).map((p) => html`<li key=${p.id}>
        <span class="br-name" title=${p.name}>${p.name}</span>
        <span class="br-meta">${timeAgo(p.at)}</span>
        ${p.ocr ? html`<span class="br-ocr" title="Montant lu à l'écran">${fmt(p.ocr)}</span>
            <button type="button" class="btn btn-sm btn-primary" onClick=${(e) => { e.currentTarget.disabled = true; validateOcr(p); }}>Valider</button>`
          : html`<button type="button" class="btn btn-sm" onClick=${() => noteMission(p.id)}>Noter</button>`}
      </li>`)}</ul>
      ${list.length > 1 ? html`<p class="br-more"><button type="button" class="btn btn-sm btn-ghost" onClick=${noteRun}>Noter un run de ${list.length} missions</button>
        <button type="button" class="link" onClick=${() => go('journal')}>Choisir les missions du run</button></p>` : null}`
    : html`<${Empty}>Aucune mission en attente. Celles que tu termines en jeu s'afficheront ici, prêtes à être notées.<//>`}
  <//>`;
}

function Account() {
  const meId = user.value.id;
  const mine = data.gains.value.filter((g) => g.player_id === meId);
  const today = localDate();
  const week = daysAgo(6);
  const persoGoals = data.goals.value.filter((g) => g.personal && !g.completed && g.created_by === meId).length;
  return html`<${Panel} class="br-side" title="Ton compte">
    <p class="br-big">${fmt(me.value.balance || 0)}<small>aUEC</small></p>
    <dl class="kv">
      <dt>Gagné aujourd'hui</dt><dd>${fmt(sum(mine.filter((g) => g.earned_on === today)))}</dd>
      <dt>Ces 7 derniers jours</dt><dd>${fmt(sum(mine.filter((g) => g.earned_on >= week)))}</dd>
      <dt>Objectifs perso en cours</dt><dd>${persoGoals}</dd>
    </dl>
  <//>`;
}

async function rsvp(ev, st) {
  const meId = user.value.id;
  const cur = data.rsvps.value.find((r) => r.event_id === ev.id && r.player_id === meId);
  const r = cur?.status === st
    ? await run({ t: 'delete', table: 'event_rsvps', match: { event_id: ev.id, player_id: meId }, label: `réponse à « ${ev.title} »` })
    : await run({ t: 'upsert', table: 'event_rsvps', onConflict: 'event_id,player_id', row: { event_id: ev.id, player_id: meId, status: st, updated_at: new Date().toISOString() }, label: `réponse à « ${ev.title} »` });
  if (!r.ok) { toast(r.error?.message || 'Erreur', true); return; }
  toast(`${cur?.status === st ? 'Réponse retirée' : st === 'yes' ? 'Tu es inscrit à la session' : st === 'maybe' ? 'Noté : peut-être' : 'Noté : pas dispo'}${r.offline ? ' (envoyé dès que la base répond)' : ''}`);
  reloadSoon(300);
}
function NextSession() {
  const ev = nextEvent();
  if (!ev) {
    return html`<${Panel} title="Prochaine session"><${Empty}>Aucune sortie prévue pour l'instant.<//>
      <p class="br-more"><button type="button" class="btn btn-sm" onClick=${() => go('sessions')}>Planifier une session</button></p><//>`;
  }
  const meId = user.value.id;
  const rs = data.rsvps.value.filter((r) => r.event_id === ev.id);
  const mine = rs.find((r) => r.player_id === meId)?.status || '';
  const yes = rs.filter((r) => r.status === 'yes').length;
  const d = new Date(ev.starts_at);
  const when = d.getTime() <= Date.now() ? 'En cours' : cap(d.toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' }));
  const B = (st, label) => html`<button type="button" class="btn btn-sm" aria-pressed=${mine === st} onClick=${() => rsvp(ev, st)}>${label}</button>`;
  return html`<${Panel} title="Prochaine session" aside=${`${yes} présent${yes > 1 ? 's' : ''}`}>
    <p class="br-when">${ev.title}</p>
    <p class="br-where">${when}${ev.location ? `, ${ev.location}` : ''}</p>
    <div class="br-rsvp">${B('yes', 'Je viens')}${B('maybe', 'Peut-être')}${B('no', 'Pas dispo')}</div>
  <//>`;
}

function Org() {
  const today = localDate();
  const crew = data.profiles.value.filter((p) => inGame(p));
  const orgToday = data.gains.value.filter((g) => g.earned_on === today);
  const by = new Map();
  for (const g of orgToday) by.set(g.player_id, (by.get(g.player_id) || 0) + Number(g.amount));
  const top = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
  return html`<${Panel} title="L'orga en ce moment" aside=${`${crew.length} en jeu`}>
    ${crew.length ? html`<div class="br-crew">${crew.map((p) => html`<span key=${p.id}>${p.pseudo}</span>`)}</div>` : html`<${Empty}>Personne n'est en jeu pour l'instant.<//>`}
    <dl class="kv">
      <dt>Gagné par l'orga aujourd'hui</dt><dd>${fmt(sum(orgToday))}</dd>
      <dt>Meilleur du jour</dt><dd>${top ? `${pseudo(top[0])}, ${fmtShort(top[1])}` : 'personne'}</dd>
    </dl>
  <//>`;
}

function Goal() {
  const active = data.goals.value.filter((g) => !g.completed && !g.personal);
  const goal = active.find((g) => g.priority) || active[0];
  if (!goal) return html`<${Panel} title="Objectif du groupe"><${Empty}>Aucun objectif en cours. Crée-en un et marque-le d'une étoile pour le suivre ici.<//><//>`;
  const pr = goalProgress(goal);
  const count = goal.kind === 'missions';
  return html`<${Panel} title=${goal.priority ? 'Objectif prioritaire' : 'Objectif du groupe'}>
    <p class="br-goal">${goal.title}</p>
    <${Gauge} pct=${pr.pct} label=${`Progression de ${goal.title}`} />
    <div class="gauge-txt"><span>${count ? `${fmt(pr.collected)} / ${fmt(goal.target)} missions` : `${fmtShort(pr.collected)} / ${fmtShort(goal.target)}`}</span><span>${Math.round(pr.pct)} %</span></div>
    <p class="br-more"><button type="button" class="btn btn-sm" onClick=${() => go('goals')}>Voir les objectifs</button></p>
  <//>`;
}

function SessionsChart() {
  const list = sessions.value.slice(0, 10).reverse();
  const max = Math.max(1, ...list.map((s) => s.earned));
  const day = (s, o) => new Date(s.start).toLocaleDateString('fr-FR', o);
  return html`<${Panel} class="br-full" title="Tes dernières sessions" aside="argent noté par session">
    ${list.length ? html`<div class="br-chart">${list.map((s, i) => html`<div key=${s.start} class=${`br-bar ${i === list.length - 1 ? 'last' : ''}`} tabindex="0"
        title=${`${day(s, { weekday: 'long', day: 'numeric', month: 'long' })} : ${durMin(s.minutes)}, ${s.missions} mission${s.missions > 1 ? 's' : ''}, +${fmt(s.earned)} aUEC`}>
        <i style=${`height:${Math.max(2, (s.earned / max) * 100)}%`}><b>+${fmtShort(s.earned)}</b></i></div>`)}</div>
      <div class="br-axis">${list.map((s) => html`<span key=${s.start}>${day(s, { day: '2-digit', month: '2-digit' })}</span>`)}</div>`
    : html`<${Empty}>Tes sessions s'afficheront ici dès ta première partie avec l'appli ouverte : durée, missions et argent noté.<//>`}
  <//>`;
}

export function Bridge() {
  const hour = new Date().getHours();
  const hello = `${hour >= 5 && hour < 18 ? 'Bonjour' : 'Bonsoir'} ${me.value.pseudo || ''}`;
  const date = cap(new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }));
  return html`<div class="br">
    <div class="br-hello"><h1>${hello}</h1><p>${date}</p></div>
    <${Strip} />
    <div class="br-grid">
      <${Pending} /><${Account} /><${NextSession} /><${Org} /><${Goal} /><${SessionsChart} />
    </div>
  </div>`;
}
