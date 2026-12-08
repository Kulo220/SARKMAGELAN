// Mon appli et mon compte : mises à jour, réglages de l'appli Windows, compte
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { me, user, ask, route, lastSync, fresh, offlineSession } from '../lib/store.js';
import { signOut, loadAll, rememberMe, setRemember, lastFullCopy } from '../lib/db.js';
import { pendingOps, flush } from '../lib/outbox.js';
import { bridge } from '../lib/bridge.js';
import { prefs, refreshPrefs, setPref, game, offlineCount, openQuick, toggleOverlay, launchGame } from '../lib/desk.js';
import { fmt, keyLabel, durMs, timeAgo } from '../lib/util.js';
import { mainGrade } from '../lib/rules.js';
import { Panel } from '../ui/kit.js';

const CORNER_LABEL = { 'top-right': 'En haut à droite', 'top-left': 'En haut à gauche', 'bottom-right': 'En bas à droite', 'bottom-left': 'En bas à gauche', custom: 'Là où je l\'ai mis' };
const ROLE = { admin: 'Admin', officer: 'Officier', member: 'Membre' };

function Check({ k, children }) {
  return html`<label class="check"><input type="checkbox" checked=${!!prefs.value[k]} onChange=${(e) => setPref(k, e.currentTarget.checked)} /> <span>${children}</span></label>`;
}
function Pick({ k, list, label, text }) {
  return html`<label class="f f-inline">${text}
    <select value=${prefs.value[k] || ''} onChange=${(e) => setPref(k, e.currentTarget.value)}>${list.map((v) => html`<option key=${v} value=${v}>${label(v)}</option>`)}</select></label>`;
}

function Updates() {
  const st = prefs.value;
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState('');
  const check = async () => {
    setChecking(true); setMsg('');
    try {
      const r = await bridge.checkUpdate();
      setMsg(!r?.ok ? `Vérification impossible : ${r?.error || 'erreur'}` : r.ready ? 'Mise à jour prête.' : r.manual ? '' : r.available ? `Version ${r.version} trouvée : téléchargement en cours…` : `L'appli est à jour (version ${r.version}).`);
    } catch (e) { setMsg(e.message); }
    setChecking(false);
    refreshPrefs();
  };
  const beta = /-/.test(st.version || '');
  return html`<${Panel} title="Mise à jour" aside=${st.version ? `version ${st.version}` : null}>
    ${beta ? html`<p class="note">Tu utilises une <strong>version de test</strong> de la nouvelle interface : elle reçoit les versions de test suivantes, puis la 1.3 finale, toutes seules.</p>` : null}
    <div class="row-btns">
      ${st.update ? html`<span class="pos">La version ${st.update} est téléchargée.</span><button type="button" class="btn btn-sm btn-primary" onClick=${() => bridge.installUpdate()}>Redémarrer et installer</button>`
        : st.downloading != null ? html`<span class="pos">Téléchargement de la nouvelle version : ${st.downloading} %</span>`
        : st.manual ? html`<span>La version ${st.manual.version} est disponible, mais l'installation automatique a échoué.</span><button type="button" class="btn btn-sm btn-primary" onClick=${() => bridge.downloadUpdate()}>La télécharger</button>`
        : html`<button type="button" class="btn btn-sm btn-ghost" disabled=${checking} onClick=${check}>${checking ? 'Recherche…' : 'Rechercher une mise à jour'}</button>${msg ? html`<span class="muted small">${msg}</span>` : null}`}
    </div>
    ${st.updateError && !st.update ? html`<p class="muted small">Dernière erreur : ${st.updateError}</p>` : null}
    <p class="muted small">L'appli vérifie ses nouvelles versions toutes les 4 heures et les installe à la fermeture. Depuis la 1.3, chaque nouveauté arrive à la fois sur le site et dans l'appli.</p>
  <//>`;
}

function Account() {
  const p = me.value;
  const [remember, setRem] = useState(rememberMe);
  const full = lastFullCopy();
  const g = mainGrade(user.value?.id);
  const t = lastSync.value ? new Date(lastSync.value).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return html`<${Panel} title="Mon compte">
    <dl class="kv">
      <dt>Pseudo</dt><dd>${p.pseudo || '…'}</dd>
      <dt>Rôle</dt><dd>${ROLE[p.role] || ROLE.member}</dd>
      ${g ? html`<dt>Grade principal</dt><dd>${g.spec.icon} ${g.spec.label} · ${g.name} (niveau ${g.n})</dd>` : null}
      <dt>Solde</dt><dd>${fmt(p.balance || 0)} aUEC</dd>
      <dt>Données</dt><dd>${offlineSession.value ? `mode hors ligne (copie du ${t})` : fresh.value ? `à jour (${t})` : t ? `copie locale du ${t}` : '…'}</dd>
      <dt>Copie complète sur ce PC</dt><dd>${full ? new Date(full).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'pas encore'}</dd>
    </dl>
    <label class="check"><input type="checkbox" checked=${remember} onChange=${(e) => { setRemember(e.currentTarget.checked); setRem(e.currentTarget.checked); }} /> <span>Se souvenir de moi sur ce PC <small class="muted">(connexion automatique au lancement, même hors ligne)</small></span></label>
    <div class="row-btns">
      <button type="button" class="btn btn-sm btn-ghost" disabled=${offlineSession.value} onClick=${() => loadAll().catch(() => {})}>Télécharger toute la base maintenant</button>
      <button type="button" class="btn btn-sm btn-ghost" onClick=${async () => { if (await ask({ title: 'Se déconnecter ?', text: 'Il faudra entrer à nouveau ton pseudo et ton mot de passe.', ok: 'Se déconnecter' })) signOut(); }}>Se déconnecter</button>
    </div>
  <//>`;
}

function Features() {
  const st = prefs.value;
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t); }, []);
  const corners = Object.keys(CORNER_LABEL).filter((k) => k !== 'custom' || st.overlayCorner === 'custom');
  const g = game.value;
  return html`
    <${Panel} title="Fenêtre et démarrage">
      <${Check} k="closeToTray">Garder l'appli ouverte près de l'horloge quand je ferme la fenêtre <small class="muted">(la synchro du jeu continue)</small><//>
      <${Check} k="openAtLogin">Lancer l'appli au démarrage de Windows <small class="muted">(discrètement, près de l'horloge)</small><//>
    <//>
    <${Panel} title="Star Citizen">
      <div class="row-btns"><span>${g.running ? `Lancé depuis ${durMs(Date.now() - g.since)}` : 'Pas lancé'}</span>
        <button type="button" class="btn btn-sm" onClick=${launchGame}>Lancer le RSI Launcher</button>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${() => { route.value = 'journal'; }}>Synchro du jeu</button></div>
      <${Check} k="autoSync">Activer la synchro du jeu toute seule quand Star Citizen se lance <small class="muted">(et résumé de la session à la fermeture du jeu)</small><//>
      <${Check} k="reminders">Me rappeler mes sessions 15 min avant <small class="muted">(avec un bouton pour lancer le jeu)</small><//>
    <//>
    <${Panel} title="Saisie rapide">
      <div class="row-btns"><${Pick} k="quickKey" list=${st.keysQuick || []} label=${keyLabel} text="Raccourci" />
        <button type="button" class="btn btn-sm btn-ghost" onClick=${openQuick}>Ouvrir</button></div>
      ${st.shortcutOk && !st.shortcutOk.quick ? html`<p class="warn">Ce raccourci est déjà pris par un autre programme : choisis-en un autre.</p>` : null}
      <p class="muted small">Marche même en jeu : une petite fenêtre s'ouvre par-dessus pour noter le montant d'une mission (jeu en « plein écran fenêtré » ou en fenêtre).</p>
    <//>
    <${Panel} title="Overlay en jeu">
      <${Check} k="overlayAuto">L'afficher tout seul quand Star Citizen tourne<//>
      <div class="row-btns"><${Pick} k="overlayCorner" list=${corners} label=${(v) => CORNER_LABEL[v]} text="Position" />
        <${Pick} k="overlayKey" list=${st.keysOverlay || []} label=${keyLabel} text="Raccourci" /></div>
      <div class="row-btns"><button type="button" class="btn btn-sm" onClick=${toggleOverlay}>${st.overlayVisible ? 'Masquer l\'overlay' : 'Afficher l\'overlay'}</button>
        <button type="button" class="btn btn-sm btn-ghost" onClick=${() => bridge.moveOverlay()}>Le déplacer</button></div>
      ${st.shortcutOk && !st.shortcutOk.overlay ? html`<p class="warn">Ce raccourci est déjà pris par un autre programme : choisis-en un autre.</p>` : null}
    <//>
    <${Panel} title="Lecture des récompenses" aside="expérimental">
      <${Check} k="ocr">Lire le montant de la récompense à l'écran à la fin d'une mission<//>
      <p class="muted small">Juste après « Contract Complete », l'appli regarde l'écran et cherche un montant en aUEC. Il est seulement <strong>proposé</strong> : tu le valides d'un clic dans le journal de bord ou la saisie rapide. Rien n'est enregistré ni envoyé. Peut ne pas marcher selon la résolution, la langue du jeu ou les patchs.</p>
    <//>
  `;
}

function Offline() {
  const list = pendingOps.value;
  const name = (it) => it.op?.label || (it.kind === 'row' ? `gain « ${it.row?.task || ''} » (${fmt(it.row?.amount)} aUEC)` : it.kind === 'quick' ? `saisie rapide (${fmt(it.payload?.amount)} aUEC)` : it.op?.fn || it.op?.table);
  return html`<${Panel} title="Hors ligne" aside=${list.length ? `${list.length} en attente` : 'rien en attente'}>
    <p class="muted small">La base de l'orga est copiée sur ce PC à chaque lancement puis au moins une fois par jour (et mise à jour en direct quand la connexion est bonne). Sans internet, ou si la base est en panne, la console affiche cette copie et garde <strong>tout ce que tu fais</strong> : gains, dons, réponses aux sessions, votes, locations, achats et ventes du jeu. Tout est envoyé dans l'ordre dès que la connexion revient, même après avoir fermé l'appli.</p>
    ${list.length ? html`<ul class="rows">${list.slice(0, 30).map((it) => html`<li key=${it.qid}><span class="grow">${name(it)}</span><small class="muted">${timeAgo(it.at)}</small></li>`)}</ul>
      <div class="row-btns"><button type="button" class="btn btn-sm" disabled=${offlineSession.value} onClick=${() => flush()}>Envoyer maintenant</button></div>` : null}
  <//>`;
}

export function Settings() {
  return html`<div class="page settings">
    <div class="cols">
      <div><${Account} /><${Offline} />${bridge ? html`<${Updates} />` : null}
        <${Panel} title="Raccourcis clavier">
          <ul class="keys">
            <li><kbd>Ctrl</kbd> + <kbd>K</kbd> aller à une page ou une action</li>
            <li><kbd>F5</kbd> recharger l'interface</li>
            <li><kbd>Ctrl</kbd> + <kbd>+</kbd> / <kbd>Ctrl</kbd> + <kbd>−</kbd> zoom (<kbd>Ctrl</kbd> + <kbd>0</kbd> normal)</li>
            <li><kbd>F11</kbd> plein écran</li>
          </ul>
        <//>
      </div>
      <div>${bridge ? html`<${Features} />` : null}</div>
    </div>
  </div>`;
}
