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
    <h3>Réglages</h3>
    <label class="check"><input type="checkbox" data-app-pref="closeToTray" ${st.closeToTray ? 'checked' : ''}> <span>Garder l'appli ouverte près de l'horloge quand je ferme la fenêtre <small class="muted">(la synchro du jeu continue)</small></span></label>
    <label class="check"><input type="checkbox" data-app-pref="openAtLogin" ${st.openAtLogin ? 'checked' : ''}> <span>Lancer l'appli au démarrage de Windows <small class="muted">(discrètement, près de l'horloge)</small></span></label>
    <h3>Synchro du jeu</h3>
    <div class="app-row"><button type="button" class="btn btn-sm" data-app-act="sync">🛰 Ouvrir la synchro du jeu</button></div>
    <h3>Raccourcis</h3>
    <ul class="app-keys">
      <li><kbd>F5</kbd> actualiser</li><li><kbd>Ctrl</kbd>+<kbd>F5</kbd> actualiser complètement</li>
      <li><kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>Ctrl</kbd>+<kbd>−</kbd> zoom (<kbd>Ctrl</kbd>+<kbd>0</kbd> normal)</li><li><kbd>F11</kbd> plein écran</li>
    </ul>`;
}

async function onClick(e) {
  if (e.target === modal() || e.target.closest('[data-app-close]')) { close(); return; }
  const a = e.target.closest('[data-app-act]');
  if (!a || !desk) return;
  const act = a.dataset.appAct;
  if (act === 'install') desk.installUpdate();
  if (act === 'download') desk.downloadUpdate?.();
  if (act === 'sync') { close(); c.showTab('calendar'); }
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
  const cb = e.target.closest('[data-app-pref]');
  if (!cb || !desk) return;
  try { deskState = await desk.setPref(cb.dataset.appPref, cb.checked); } catch (err) { c.toast(err.message, true); }
  render();
}
