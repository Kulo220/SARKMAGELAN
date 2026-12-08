// =====================================================================
//  Application Windows
//   - sur le site : bouton « Installer l'appli » (dernière version sur GitHub)
//   - dans l'appli : réglages, mise à jour, notifications Windows, barre de titre
// =====================================================================
let c;
export const desk = typeof window !== 'undefined' && window.sarkDesktop ? window.sarkDesktop : null;
const REPO = 'Kulo220/SARKMAGELAN';
const RELEASES = `https://github.com/${REPO}/releases`;
const FALLBACK = `${RELEASES}/latest/download/SARK-MAGELAN-Setup.exe`;
const isWindows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
let release = null;
let beta = null; // version de test plus récente que la dernière version normale (nouvelle interface 1.3)
let deskState = null;
let updMsg = '';
let checking = false;

// version du site chargée (le ?v= de ce fichier, le même que celui de app.js)
const SITE_V = (() => { try { return new URL(import.meta.url).searchParams.get('v') || ''; } catch { return ''; } })();
let lastSiteCheck = 0;

/** Le site a-t-il été mis à jour depuis le chargement de la page ? (site et appli) */
async function checkSite() {
  if (!SITE_V || Date.now() - lastSiteCheck < 60000) return;
  lastSiteCheck = Date.now();
  try {
    const res = await fetch(`index.html?check=${Date.now()}`, { cache: 'no-store' });
    const v = (await res.text()).match(/app\.js\?v=(\d+)/)?.[1];
    if (!v || v === SITE_V) return;
    let b = document.getElementById('site-update');
    if (!b) {
      b = document.createElement('div');
      b.id = 'site-update';
      b.className = 'site-update';
      b.innerHTML = '<span>🆕 Le site a été mis à jour</span><button type="button" class="btn btn-primary btn-sm">↻ Actualiser</button>';
      b.querySelector('button').addEventListener('click', () => location.reload());
      document.body.appendChild(b);
    }
  } catch { /* hors ligne */ }
}

export function init(ctx) {
  c = ctx;
  setInterval(checkSite, 3 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSite(); });
  window.addEventListener('focus', checkSite);
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-app-install]')) { e.preventDefault(); open(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  if (!desk) return;
  c.$$('.app-btn-text').forEach((el) => { el.textContent = 'Mon appli'; });
  desk.onGoto((tab) => c.showTab(tab));
  desk.onState((st) => { deskState = st; renderUpdate(); if (isOpen()) render(); });
  desk.info().then((st) => { deskState = st; renderUpdate(); }).catch(() => {});
  c.$('#desk-update').addEventListener('click', () => { if (deskState?.update) desk.installUpdate(); else if (deskState?.manual) open(); });
  c.$('#desk-status').addEventListener('click', () => { if (c.state.user) c.showTab('calendar'); });
}

/** pastille « mise à jour prête » dans la barre de titre de l'appli */
function renderUpdate() {
  const b = c.$('#desk-update');
  if (!b) return;
  const st = deskState || {};
  b.hidden = !st.update && st.downloading == null && !st.manual;
  b.textContent = st.update ? `⬆ Version ${st.update} prête · redémarrer`
    : st.downloading != null ? `⬇ Mise à jour ${st.downloading} %`
    : st.manual ? `⬆ Version ${st.manual.version} disponible` : '';
  b.disabled = !st.update && !st.manual;
}

async function fetchRelease() {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (res.status === 404) return { none: true };
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const j = await res.json();
  const exe = (j.assets || []).find((a) => /\.exe$/i.test(a.name));
  return {
    version: String(j.tag_name || '').replace(/^v/i, ''),
    date: j.published_at,
    url: exe?.browser_download_url || FALLBACK,
    size: exe?.size || 0,
    ready: !!exe,
  };
}

/** version de test publiée (pré-version GitHub) plus récente que la dernière version normale */
const core = (v) => String(v || '').replace(/^v/i, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
const coreNewer = (a, b) => { const x = core(a); const y = core(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function fetchBeta() {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=10`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) return { none: true };
  const list = await res.json();
  const pre = (Array.isArray(list) ? list : []).find((r) => r.prerelease && !r.draft && (r.assets || []).some((a) => /\.exe$/i.test(a.name)));
  const stable = (Array.isArray(list) ? list : []).find((r) => !r.prerelease && !r.draft);
  if (!pre || (stable && !coreNewer(pre.tag_name, stable.tag_name))) return { none: true };
  const exe = pre.assets.find((a) => /\.exe$/i.test(a.name));
  return { version: String(pre.tag_name).replace(/^v/i, ''), url: exe.browser_download_url, page: pre.html_url, date: pre.published_at };
}
function renderBeta() {
  const { esc } = c;
  if (!beta || beta.none || beta.error) return '';
  const when = beta.date ? new Date(beta.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : '';
  return `<div class="app-beta">
    <p><b>🧪 Nouvelle interface en test : version ${esc(beta.version)}</b>${when ? ` <span class="muted small">· publiée le ${when}</span>` : ''}</p>
    <p class="muted small">L'appli ne charge plus le site : elle parle directement à la base de l'orga, s'ouvre tout de suite et garde les dernières données même sans internet. Les pages pas encore refaites renvoient vers le site. Elle se met ensuite à jour toute seule jusqu'à la version finale.</p>
    <a class="btn btn-sm" href="${esc(beta.url)}" download>⬇ Essayer la version de test</a> <a class="small" href="${esc(beta.page)}" target="_blank" rel="noopener">Détails sur GitHub</a>
  </div>`;
}

const modal = () => document.getElementById('app-modal');
const isOpen = () => modal() && !modal().hidden;
function close() { if (isOpen()) modal().hidden = true; }

export async function open() {
  let m = modal();
  if (!m) {
    m = document.createElement('div');
    m.id = 'app-modal';
    m.className = 'modal';
    document.body.appendChild(m);
    m.addEventListener('click', onClick);
    m.addEventListener('change', onChange);
  }
  m.hidden = false;
  render();
  if (!desk && (!release || release.error)) {
    try { release = await fetchRelease(); } catch (e) { release = { error: e.message }; }
    render();
  }
  if (desk) { try { deskState = await desk.info(); } catch { /* ancien pont */ } render(); }
  if (!beta) { try { beta = await fetchBeta(); } catch (e) { beta = { error: e.message }; } render(); }
}

function render() {
  const m = modal();
  if (!m) return;
  m.innerHTML = `<div class="modal-card app-card" role="dialog" aria-modal="true" aria-labelledby="app-title">
    <button type="button" class="modal-close" data-app-close title="Fermer">✕</button>
    ${desk ? renderDesk() : renderInstall()}
  </div>`;
}

function renderInstall() {
  const { esc } = c;
  const r = release;
  const mo = r?.size ? `${Math.round(r.size / 1048576)} Mo` : '';
  const when = r?.date ? new Date(r.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const dl = !r ? '<span class="btn btn-primary btn-lg disabled">Recherche de la dernière version…</span>'
    : r.none || (r.version && !r.ready) ? `<span class="btn btn-primary btn-lg disabled">⏳ L'appli est en préparation</span>
      <span class="muted small">GitHub est en train de la fabriquer : reviens dans quelques minutes.</span>`
    : `<a class="btn btn-primary btn-lg" href="${esc(r.url || FALLBACK)}" download>⬇ Télécharger pour Windows</a>
      <span class="muted small">${r.error ? 'Dernière version' : [r.version && `Version ${esc(r.version)}`, mo, when && `publiée le ${when}`].filter(Boolean).join(' · ')}</span>`;
  return `
    <div class="app-hero">
      <img src="logo.svg" alt="" width="68" height="68">
      <div><h2 id="app-title">L'appli SARK MAGELAN</h2><p class="muted">Pour PC Windows 10 et 11 · gratuite</p></div>
    </div>
    <ul class="app-feats">
      <li><b>🛰 Synchro du jeu automatique</b><span>Elle trouve ton Game.log toute seule, même dans Program Files : plus besoin du petit programme .bat.</span></li>
      <li><b>🔔 Notifications Windows</b><span>Locations, fiches de paie, votes de la cagnotte… tu es prévenu même pendant que tu joues.</span></li>
      <li><b>🎮 Reste près de l'horloge</b><span>Ferme la fenêtre : elle continue de suivre ta session en arrière-plan.</span></li>
      <li><b>⚡ Toujours à jour</b><span>Le site et l'appli se mettent à jour tout seuls. Même pseudo, même mot de passe, mêmes données.</span></li>
    </ul>
    <div class="app-dl">${dl}</div>
    ${renderBeta()}
    ${isWindows ? '' : '<p class="app-note">Tu n\'es pas sur un PC Windows en ce moment : télécharge l\'appli depuis ton PC. Sur téléphone ou Mac, continue d\'utiliser le site.</p>'}
    <h3>Installation en 3 étapes</h3>
    <ol class="app-steps">
      <li>Ouvre <b>SARK-MAGELAN-Setup.exe</b> une fois téléchargé.</li>
      <li>Si Windows affiche « Windows a protégé votre ordinateur », clique sur <b>Informations complémentaires</b> puis <b>Exécuter quand même</b>. C'est normal : l'appli n'a pas de signature payante.</li>
      <li>Termine l'installation et connecte-toi avec ton pseudo et ton mot de passe habituels.</li>
    </ol>
    <p class="muted small">Toutes les versions : <a href="${RELEASES}" target="_blank" rel="noopener">page des versions sur GitHub</a>.</p>`;
}

function renderDesk() {
  const { esc } = c;
  const st = deskState || {};
  const upd = st.update
    ? `<p class="good">⬆ La version ${esc(st.update)} est téléchargée.</p><button type="button" class="btn btn-primary btn-sm" data-app-act="install">Redémarrer et installer</button>`
    : st.downloading != null ? `<span class="good">⬇ Téléchargement de la nouvelle version : ${st.downloading} %</span>`
    : st.manual ? `<span>La version ${esc(st.manual.version)} est disponible, mais l'installation automatique a échoué.</span><button type="button" class="btn btn-primary btn-sm" data-app-act="download">⬇ La télécharger</button>`
    : `<button type="button" class="btn btn-sm btn-ghost" data-app-act="check" ${checking ? 'disabled' : ''}>${checking ? 'Recherche…' : '🔄 Rechercher une mise à jour'}</button>${updMsg ? ` <span class="muted small">${esc(updMsg)}</span>` : ''}`;
  return `
    <div class="app-hero">
      <img src="logo.svg" alt="" width="60" height="60">
      <div><h2 id="app-title">Mon appli</h2><p class="muted">SARK MAGELAN pour Windows${st.version ? ` · version ${esc(st.version)}` : ''}</p></div>
    </div>
    <h3>Mise à jour</h3>
    <div class="app-row">${upd}</div>
    ${st.updateError && !st.update ? `<p class="muted small">Dernière erreur : ${esc(st.updateError)}</p>` : ''}
    <p class="muted small">Les nouveautés du <strong>site</strong> n'ont pas besoin de mise à jour de l'appli : un bandeau « Le site a été mis à jour » te propose d'actualiser. L'appli elle-même vérifie ses nouvelles versions toutes les 4 heures et les installe à la fermeture.</p>
    ${renderBeta()}
    <h3>Réglages</h3>
    <label class="check"><input type="checkbox" data-app-pref="closeToTray" ${st.closeToTray ? 'checked' : ''}> <span>Garder l'appli ouverte près de l'horloge quand je ferme la fenêtre <small class="muted">(la synchro du jeu continue)</small></span></label>
    <label class="check"><input type="checkbox" data-app-pref="openAtLogin" ${st.openAtLogin ? 'checked' : ''}> <span>Lancer l'appli au démarrage de Windows <small class="muted">(discrètement, près de l'horloge)</small></span></label>
    ${desk.features ? renderFeatures(st) : `<h3>Synchro du jeu</h3>
    <div class="app-row"><button type="button" class="btn btn-sm" data-app-act="sync">🛰 Ouvrir la synchro du jeu</button></div>
    <p class="app-warn">Mets l'appli à jour (version 1.1) pour la détection du jeu, la saisie rapide, l'overlay, les notifications à boutons et le mode hors ligne.</p>`}
    <h3>Raccourcis</h3>
    <ul class="app-keys">
      <li><kbd>F5</kbd> actualiser</li><li><kbd>Ctrl</kbd>+<kbd>F5</kbd> actualiser complètement</li>
      <li><kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>Ctrl</kbd>+<kbd>−</kbd> zoom (<kbd>Ctrl</kbd>+<kbd>0</kbd> normal)</li><li><kbd>F11</kbd> plein écran</li>
    </ul>`;
}

const keyLabel = (k) => (k ? k.replace('Control', 'Ctrl').split('+').join(' + ') : 'Désactivé');
const CORNER_LABEL = { 'top-right': 'En haut à droite', 'top-left': 'En haut à gauche', 'bottom-right': 'En bas à droite', 'bottom-left': 'En bas à gauche', custom: 'Là où je l\'ai mis' };
const dur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };

/** réglages des fonctions de l'appli 1.1 (jeu, saisie rapide, overlay, OCR, hors ligne) */
function renderFeatures(st) {
  const opt = (list, cur, label) => list.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${label(v)}</option>`).join('');
  const chk = (k, text) => `<label class="check"><input type="checkbox" data-app-pref="${k}" ${st[k] ? 'checked' : ''}> <span>${text}</span></label>`;
  const corners = Object.keys(CORNER_LABEL).filter((k) => k !== 'custom' || st.overlayCorner === 'custom');
  return `
    <h3>🎮 Star Citizen</h3>
    <div class="app-row"><span>${st.game?.running ? `🟢 Lancé depuis ${dur(Date.now() - st.game.since)}` : '⚫ Pas lancé'}</span>
      <button type="button" class="btn btn-sm" data-app-act="launch">🚀 Lancer le RSI Launcher</button>
      <button type="button" class="btn btn-sm btn-ghost" data-app-act="sync">🛰 Synchro du jeu</button></div>
    ${chk('autoSync', 'Activer la synchro du jeu toute seule quand Star Citizen se lance <small class="muted">(et résumé de la session à la fermeture du jeu)</small>')}
    ${chk('reminders', 'Me rappeler mes sessions 15 min avant <small class="muted">(avec un bouton pour lancer le jeu)</small>')}
    <h3>✏ Saisie rapide</h3>
    <div class="app-sub"><label>Raccourci <select data-app-sel="quickKey">${opt(st.keysQuick || [], st.quickKey, keyLabel)}</select></label>
      <button type="button" class="btn btn-sm btn-ghost" data-app-act="quick">Ouvrir</button></div>
    ${st.shortcutOk && !st.shortcutOk.quick ? '<p class="app-warn">⚠ Ce raccourci est déjà pris par un autre programme : choisis-en un autre.</p>' : ''}
    <p class="muted small">Marche même en jeu : une petite fenêtre s'ouvre par-dessus pour noter le montant d'une mission (jeu en « plein écran fenêtré » ou en fenêtre).</p>
    <h3>🧩 Overlay en jeu</h3>
    ${chk('overlayAuto', 'L\'afficher tout seul quand Star Citizen tourne')}
    <div class="app-sub"><label>Position <select data-app-sel="overlayCorner">${opt(corners, st.overlayCorner, (v) => CORNER_LABEL[v])}</select></label>
      <label>Raccourci <select data-app-sel="overlayKey">${opt(st.keysOverlay || [], st.overlayKey, keyLabel)}</select></label></div>
    <div class="app-row"><button type="button" class="btn btn-sm" data-app-act="overlay">${st.overlayVisible ? 'Masquer l\'overlay' : 'Afficher l\'overlay'}</button>
      <button type="button" class="btn btn-sm btn-ghost" data-app-act="overlay-move">✥ Le déplacer</button></div>
    ${st.shortcutOk && !st.shortcutOk.overlay ? '<p class="app-warn">⚠ Ce raccourci est déjà pris par un autre programme : choisis-en un autre.</p>' : ''}
    <h3>💡 Lecture des récompenses <small class="muted">(expérimental)</small></h3>
    ${chk('ocr', 'Lire le montant de la récompense à l\'écran à la fin d\'une mission')}
    <p class="muted small">Juste après « Contract Complete », l'appli regarde l'écran et cherche un montant en aUEC. Il est seulement <strong>proposé</strong> : tu le valides d'un clic dans le Calendrier ou la saisie rapide. Rien n'est enregistré ni envoyé. Peut ne pas marcher selon la résolution, la langue du jeu ou les patchs.</p>
    <h3>📴 Hors ligne</h3>
    <p class="muted small">Sans internet, tes gains (formulaire, saisie rapide, page hors ligne) sont gardés sur ce PC et envoyés tout seuls au retour du réseau.${st.offline ? ` <strong>${st.offline} en attente.</strong>` : ''}</p>`;
}

async function onClick(e) {
  if (e.target === modal() || e.target.closest('[data-app-close]')) { close(); return; }
  const a = e.target.closest('[data-app-act]');
  if (!a || !desk) return;
  const act = a.dataset.appAct;
  if (act === 'install') desk.installUpdate();
  if (act === 'download') desk.downloadUpdate?.();
  if (act === 'sync') { close(); c.showTab('calendar'); }
  if (act === 'launch') desk.launchGame?.();
  if (act === 'quick') desk.openQuick?.();
  if (act === 'overlay') { await desk.toggleOverlay?.(); deskState = await desk.info(); render(); }
  if (act === 'overlay-move') desk.moveOverlay?.();
  if (act === 'check') {
    checking = true; updMsg = ''; render();
    try {
      const r = await desk.checkUpdate();
      updMsg = !r?.ok ? `Vérification impossible : ${r?.error || 'erreur'}` : r.ready ? 'Mise à jour prête.' : r.manual ? '' : r.available ? `Version ${r.version} trouvée : téléchargement en cours…` : `L'appli est à jour (version ${r.version}).`;
      lastSiteCheck = 0; checkSite(); // et le site, tant qu'à faire
    } catch (err) { updMsg = err.message; }
    checking = false;
    render();
  }
}

async function onChange(e) {
  const sel = e.target.closest('[data-app-sel]');
  if (sel && desk) {
    try { deskState = await desk.setPref(sel.dataset.appSel, sel.value); } catch (err) { c.toast(err.message, true); }
    render();
    return;
  }
  const cb = e.target.closest('[data-app-pref]');
  if (!cb || !desk) return;
  try { deskState = await desk.setPref(cb.dataset.appPref, cb.checked); } catch (err) { c.toast(err.message, true); }
  render();
}
