// Journal de bord : synchro du jeu (Game.log), missions terminées à noter, transactions, sessions
import { useEffect, useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { toast } from '../lib/store.js';
import { bridge } from '../lib/bridge.js';
import { sessions, game, validateOcr, prefs } from '../lib/desk.js';
import {
  sync, pending, txs, unsel, syncOpts, setSyncOpt, scanLogs, pickLog, stopSync, showLogFolder,
  toggleRunSel, noteRun, noteMission, skipMission,
} from '../lib/logsync.js';
import { fmt, timeAgo, durMin, specById } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';

function Status() {
  const s = sync.value;
  if (!bridge) return html`<span class="tag">Appli Windows seulement</span>`;
  if (s.running && s.waiting) return html`<span class="tag warn">En attente du jeu</span>`;
  if (s.running) return html`<span class="tag ok">Active${game.value.running || s.live ? ' · jeu détecté' : ''}</span>`;
  return html`<span class="tag">Inactive</span>`;
}

function SyncCard() {
  const s = sync.value;
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(t); }, []);
  const chan = (p) => s.found.find((x) => x.path === p)?.channel || String(p).split(/[\\/]/).slice(-2, -1)[0] || '';
  const opts = syncOpts.value;
  const intro = html`<p class="muted">L'appli lit le journal du jeu (<code>Game.log</code>) toute seule, même dans <code>Program Files</code> : <strong>tes achats et ventes mettent ton solde à jour</strong>, et chaque <strong>mission terminée</strong> apparaît ici pour que tu notes sa récompense en un clic. Tu peux fermer la fenêtre pendant que tu joues : l'appli continue près de l'horloge. Lecture seule : rien n'est modifié dans le jeu.</p>`;
  let body;
  if (!bridge) {
    body = html`<p class="muted">La synchro du jeu fonctionne dans l'appli Windows installée.</p>`;
  } else if (s.running) {
    body = html`${intro}
      <div class="row-btns">
        <button type="button" class="btn btn-sm btn-ghost" onClick=${stopSync}>Arrêter</button>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${() => pickLog()}>Changer de fichier</button>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${showLogFolder}><${Icon} name="folder" size=${16} /> Ouvrir le dossier</button>
        <span class="muted small">${s.waiting ? 'En attente : lance Star Citizen, la synchro démarre toute seule.' : `Lu ${s.lastRead ? timeAgo(new Date(s.lastRead).toISOString()) : '…'}${s.live ? ' · le jeu écrit dans son journal' : ' · jeu fermé'}${s.gameHandle ? ` · en jeu : ${s.gameHandle}` : ''}`}</span>
      </div>
      <p class="js-path muted small">${chan(s.path)} · <code>${s.path}</code></p>`;
  } else if (s.found.length) {
    body = html`${intro}<p>Star Citizen trouvé sur ce PC :</p>
      <ul class="js-found">${s.found.slice(0, 4).map((f, i) => html`<li key=${f.path}>
        <button type="button" class=${`btn btn-sm ${i ? 'btn-ghost' : 'btn-primary'}`} onClick=${() => pickLog(f.path)}>Activer avec ${f.channel}</button>
        <span class="muted small"><code>${f.path}</code>${f.mtime ? ` · utilisé ${timeAgo(new Date(f.mtime).toISOString())}` : ''}</span></li>`)}</ul>
      <div class="row-btns"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => pickLog()}>Autre fichier…</button>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${async () => { const l = await scanLogs(); if (!l.length) toast('Aucun Game.log trouvé automatiquement : utilise « Choisir mon Game.log »', true); }}>Chercher à nouveau</button></div>`;
  } else {
    body = html`${intro}<p>${s.scanned ? 'Star Citizen n\'a pas été trouvé automatiquement.' : 'Recherche du jeu sur ce PC…'} Choisis son journal : il est dans le dossier du jeu, par exemple <code>C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log</code> (lance le jeu une fois s'il n'existe pas encore).</p>
      <div class="row-btns"><button type="button" class="btn btn-sm btn-primary" onClick=${() => pickLog()}>Choisir mon Game.log</button>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${async () => { const l = await scanLogs(); if (!l.length) toast('Aucun Game.log trouvé automatiquement : utilise « Choisir mon Game.log »', true); }}>Chercher à nouveau</button></div>`;
  }
  return html`<section class="pn js-card">
    <div class="pn-head"><h2 class="pn-h"><span>Synchronisation avec le jeu</span></h2><${Status} /></div>
    ${body}
    ${s.error ? html`<p class="error">${s.error}</p>` : null}
    ${bridge ? html`<div class="checks">
      <label class="check"><input type="checkbox" checked=${opts.balance} onChange=${(e) => setSyncOpt('balance', e.currentTarget.checked)} /> <span>Mettre mon solde à jour (achats et ventes)</span></label>
      <label class="check"><input type="checkbox" checked=${opts.sells} onChange=${(e) => setSyncOpt('sells', e.currentTarget.checked)} /> <span>Compter mes ventes comme gains perso <small class="muted">(revente de cargo : bénéfice seulement)</small></span></label>
      <label class="check"><input type="checkbox" checked=${opts.contracts} onChange=${(e) => setSyncOpt('contracts', e.currentTarget.checked)} /> <span>Proposer mes missions terminées <small class="muted">(jeu en anglais)</small></span></label>
      ${prefs.value.autoSync === false ? html`<p class="muted small">Le démarrage automatique au lancement du jeu est coupé dans « Mon appli ».</p>` : null}
    </div>` : null}
  </section>`;
}

function PendingList() {
  const list = pending.value;
  if (!list.length) return html`<${Panel} title="Missions terminées à noter"><${Empty}>Aucune mission en attente. Termine une mission en jeu (jeu en anglais) : elle apparaîtra ici, prête à être notée.<//><//>`;
  const sel = unsel.value;
  const n = list.filter((p) => !sel.has(p.id)).length;
  return html`<${Panel} class="attn" title="Missions terminées à noter" aside=${`${list.length} en attente`}>
    ${list.length > 1 ? html`<div class="js-run">
      <span>Tu as touché une seule paie pour plusieurs missions ? Coche-les et note-les ensemble.</span>
      <button type="button" class="btn btn-sm btn-primary" disabled=${n < 2} onClick=${noteRun}>Noter le run de ${n} mission${n > 1 ? 's' : ''}</button>
    </div>` : null}
    <ul class="rows js-list">${list.map((p) => html`<li key=${p.id}>
      ${list.length > 1 ? html`<input type="checkbox" class="js-sel" checked=${!sel.has(p.id)} aria-label=${`Inclure « ${p.name} » dans le run`} onChange=${(e) => toggleRunSel(p.id, e.currentTarget.checked)} />` : html`<span class="js-dot" aria-hidden="true"></span>`}
      <span class="grow"><strong>${p.name}</strong> <small class="muted">· ${timeAgo(p.at)} · ${specById(p.activity)?.label || p.activity}</small>
        ${p.ocr ? html`<span class="js-ocr">${fmt(p.ocr)} aUEC lu à l'écran <button type="button" class="btn btn-sm btn-primary" onClick=${(e) => { e.currentTarget.disabled = true; validateOcr(p); }}>Valider ce montant</button></span>` : null}</span>
      <span class="row-btns"><button type="button" class="btn btn-sm" onClick=${() => noteMission(p.id)}>Noter la récompense</button>
        <button type="button" class="ic-btn" title="Ignorer" onClick=${() => skipMission(p.id)}><${Icon} name="close" size=${16} /></button></span>
    </li>`)}</ul>
  <//>`;
}

function Transactions() {
  const list = txs.value;
  if (!list.length) return null;
  return html`<${Panel} title="Dernières transactions détectées" aside=${`${list.length}`}>
    <ul class="rows">${list.slice(0, 15).map((x, i) => html`<li key=${`${x.at}${i}`}>
      <span class="grow">${x.kind === 'Buy' ? '🛒' : '💰'} ${x.item}${!x.commodity && x.qty > 1 ? ` ×${x.qty}` : ''} <small class="muted">${x.shop ? `· ${x.shop} ` : ''}· ${timeAgo(x.at)}</small></span>
      <strong class=${x.kind === 'Buy' ? 'neg' : 'pos'}>${x.kind === 'Buy' ? '−' : '+'}${fmt(x.price)}${x.cost ? html` <small class="muted">(bénéfice ${fmt(x.profit)})</small>` : null}</strong>
    </li>`)}</ul>
  <//>`;
}

function Sessions() {
  const list = sessions.value;
  if (!list.length) return null;
  return html`<${Panel} title="Dernières sessions de jeu" aside="sur ce PC">
    <ul class="rows">${list.slice(0, 10).map((x) => html`<li key=${x.start}>
      <span class="grow">🎮 ${new Date(x.start).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} · ${durMin(x.minutes)}
        <small class="muted"> · ${x.missions} mission${x.missions > 1 ? 's' : ''}${x.buys ? ` · achats −${fmt(x.buys)}` : ''}${x.sells ? ` · ventes +${fmt(x.sells)}` : ''}</small></span>
      <strong class="pos">+${fmt(x.earned)}</strong>
    </li>`)}</ul>
  <//>`;
}

export function Journal() {
  return html`<div class="page journal">
    <${SyncCard} />
    <div class="cols"><div><${PendingList} /></div><div><${Transactions} /><${Sessions} /></div></div>
    <p class="muted small soon-note">Le calendrier de la semaine (toutes tes tâches jour par jour) arrive dans une prochaine version de test.</p>
  </div>`;
}
