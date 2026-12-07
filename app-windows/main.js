'use strict';
// =====================================================================
//  SARK MAGELAN — application Windows
//
//  Une fenêtre qui affiche le site de l'orga (donc toujours à jour), plus ce
//  qu'un navigateur ne sait pas faire :
//   - lire Game.log de Star Citizen directement, même dans Program Files
//   - notifications Windows et pastille sur l'icône de la barre des tâches
//   - icône près de l'horloge : l'appli continue de synchroniser pendant qu'on joue
//   - mise à jour automatique de l'appli elle-même (GitHub Releases)
// =====================================================================
const {
  app, BrowserWindow, Menu, Tray, Notification, ipcMain, dialog, shell, session, nativeImage, screen, clipboard, net,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

const DEFAULT_URL = 'https://kulo220.github.io/SARKMAGELAN/';
// en développement seulement, on peut pointer vers une copie locale du site
const SITE_URL = (!app.isPackaged && process.env.SARK_URL) || DEFAULT_URL;
const SITE_BASE = new URL('./', SITE_URL);
const OFFLINE_FILE = path.join(__dirname, 'offline.html');
const OFFLINE_URL = pathToFileURL(OFFLINE_FILE).href;
const APP_ID = 'fr.sarkmagelan.app';
const BG = '#070b12';
const TITLEBAR_H = 34;
const START_HIDDEN = process.argv.includes('--hidden'); // lancé avec Windows : directement dans la zone de notification
const IS_WIN = process.platform === 'win32';
const asset = (f) => path.join(__dirname, 'assets', f);

if (!app.isPackaged && process.env.SARK_USERDATA) app.setPath('userData', process.env.SARK_USERDATA);
app.setAppUserModelId(APP_ID); // nécessaire aux notifications Windows

// ---------------------------------------------------------------- réglages
const settings = { closeToTray: true, bounds: null, maximized: false, zoom: 0, trayHint: false, logFiles: [] };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch { /* premier lancement */ }
  if (!Array.isArray(settings.logFiles)) settings.logFiles = [];
}
let saveTimer;
function saveSettings(now = false) {
  clearTimeout(saveTimer);
  const write = () => { try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (e) { console.error('réglages', e); } };
  if (now) write(); else saveTimer = setTimeout(write, 400);
}

// ---------------------------------------------------------------- état
let win = null;
let tray = null;
let quitting = false;
let shownOnce = false;
let unread = 0;
let updateReady = null;
let downloading = null; // % de la mise à jour en cours de téléchargement
let manualUpdate = null; // { version, url } si la mise à jour auto échoue : téléchargement à la main
let lastUpdateError = '';
let autoUpdater = null;
const liveNotifs = new Set(); // garde les notifications en mémoire pour que le clic fonctionne

// ---------------------------------------------------------------- une seule fenêtre à la fois
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(ready);
}
app.on('before-quit', () => { quitting = true; saveSettings(true); });
app.on('window-all-closed', () => app.quit());

// ---------------------------------------------------------------- adresses de confiance
function isSiteUrl(u) {
  try { const x = new URL(u); return x.origin === SITE_BASE.origin && x.pathname.startsWith(SITE_BASE.pathname); } catch { return false; }
}
const isOfflineUrl = (u) => typeof u === 'string' && u.split(/[?#]/)[0] === OFFLINE_URL;
const trustedUrl = (u) => isSiteUrl(u) || isOfflineUrl(u);
const trustedOrigin = (o) => o === SITE_BASE.origin || String(o).startsWith('file:');
function openOutside(url) {
  if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url).catch(() => {});
}

// ---------------------------------------------------------------- démarrage
async function ready() {
  loadSettings();
  Menu.setApplicationMenu(null);
  // repartir d'un cache vide à chaque lancement : toujours la dernière version du site
  await session.defaultSession.clearCache().catch(() => {});

  const ALLOWED = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(ALLOWED.has(perm) && trustedUrl(details?.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((_wc, perm, origin) => ALLOWED.has(perm) && trustedOrigin(origin));

  registerIpc();
  createTray();
  createWindow();
  setupUpdates();
}

// ---------------------------------------------------------------- fenêtre
function validBounds(b) {
  if (!b || !(b.width > 0) || !(b.height > 0)) return null;
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 60);
  return onScreen ? b : { width: b.width, height: b.height };
}

function createWindow() {
  const b = validBounds(settings.bounds) || {};
  win = new BrowserWindow({
    width: b.width || 1380,
    height: b.height || 880,
    x: b.x,
    y: b.y,
    minWidth: 420,
    minHeight: 520,
    show: false,
    title: 'SARK MAGELAN',
    backgroundColor: BG,
    icon: asset(IS_WIN ? 'icon.ico' : 'icon.png'),
    // barre de titre fondue dans le site : les boutons Windows sont dessinés par-dessus
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: BG, symbolColor: '#9fdcff', height: TITLEBAR_H },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false, // la synchro du jeu continue fenêtre réduite
      spellcheck: true,
    },
  });

  const remember = () => {
    if (!win || win.isDestroyed()) return;
    settings.maximized = win.isMaximized();
    if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) settings.bounds = win.getBounds();
    saveSettings();
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, remember);

  win.once('ready-to-show', () => { if (!START_HIDDEN) showWindow(); });
  setTimeout(() => { if (!START_HIDDEN && win && !shownOnce) showWindow(); }, 6000); // au cas où la page tarde

  win.on('close', (e) => {
    remember();
    saveSettings(true);
    if (quitting || !settings.closeToTray || !tray) return;
    e.preventDefault();
    win.hide();
    if (!settings.trayHint) {
      settings.trayHint = true;
      saveSettings();
      notify('SARK MAGELAN reste ouvert', 'L\'appli continue près de l\'horloge pour garder la synchro du jeu. Clic droit sur son icône → Quitter pour la fermer.', null);
    }
  });
  win.on('closed', () => { win = null; });
  win.on('focus', () => win?.flashFrame(false));

  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!trustedUrl(url)) { e.preventDefault(); openOutside(url); } });
  wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 : navigation annulée, pas une panne
    showOffline(desc);
  });
  wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') setTimeout(reload, 1500); });
  wc.on('did-finish-load', () => { wc.setZoomLevel(settings.zoom || 0); sendState(); });
  wc.on('zoom-changed', (_e, dir) => zoom(dir === 'in' ? 0.5 : -0.5));
  wc.on('before-input-event', (e, input) => onKey(e, input));
  wc.on('context-menu', (_e, p) => contextMenu(p));

  loadSite();
}

function showWindow() {
  if (!win) { createWindow(); return; }
  if (!shownOnce && settings.maximized) win.maximize();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  shownOnce = true;
}

function loadSite() {
  if (!win) return;
  // « pragma: no-cache » : toujours la dernière version du site au lancement
  win.loadURL(SITE_URL, { extraHeaders: 'pragma: no-cache\n' }).catch(() => { /* géré par did-fail-load */ });
}
function showOffline(reason) {
  win?.loadFile(OFFLINE_FILE, { query: { r: String(reason || '') } }).catch(() => {});
}
function reload(hard = false) {
  if (!win) return;
  if (!isSiteUrl(win.webContents.getURL())) return loadSite();
  if (hard) win.webContents.reloadIgnoringCache(); else win.webContents.reload();
}
function zoom(step) {
  if (!win) return;
  const wc = win.webContents;
  const level = step === 0 ? 0 : Math.max(-3, Math.min(4, wc.getZoomLevel() + step));
  wc.setZoomLevel(level);
  settings.zoom = level;
  saveSettings();
}

function onKey(e, input) {
  if (input.type !== 'keyDown') return;
  const k = String(input.key || '').toLowerCase();
  const code = input.code || '';
  const ctrl = input.control || input.meta;
  const stop = () => e.preventDefault();
  if (k === 'f5') { stop(); reload(ctrl); } // Ctrl+F5 : rechargement complet
  else if (ctrl && k === 'r') { stop(); reload(input.shift); }
  else if (k === 'f11') { stop(); win.setFullScreen(!win.isFullScreen()); }
  else if (k === 'f12' || (ctrl && input.shift && k === 'i')) { stop(); win.webContents.toggleDevTools(); }
  else if (ctrl && (k === '+' || k === '=' || code === 'NumpadAdd')) { stop(); zoom(0.5); }
  else if (ctrl && (k === '-' || code === 'NumpadSubtract')) { stop(); zoom(-0.5); }
  else if (ctrl && (code === 'Digit0' || code === 'Numpad0')) { stop(); zoom(0); }
}

function contextMenu(p) {
  if (!win) return;
  const wc = win.webContents;
  const items = [];
  if (p.misspelledWord && p.dictionarySuggestions?.length) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
    items.push({ type: 'separator' });
  }
  if (p.linkURL && /^https?:/i.test(p.linkURL)) {
    items.push(
      { label: 'Ouvrir le lien dans le navigateur', click: () => openOutside(p.linkURL) },
      { label: 'Copier l\'adresse du lien', click: () => clipboard.writeText(p.linkURL) },
      { type: 'separator' },
    );
  }
  if (p.mediaType === 'image' && p.srcURL) items.push({ label: 'Copier l\'image', click: () => wc.copyImageAt(p.x, p.y) }, { type: 'separator' });
  if (p.isEditable) {
    items.push(
      { label: 'Annuler', role: 'undo', enabled: p.editFlags.canUndo },
      { label: 'Rétablir', role: 'redo', enabled: p.editFlags.canRedo },
      { type: 'separator' },
      { label: 'Couper', role: 'cut', enabled: p.editFlags.canCut },
      { label: 'Copier', role: 'copy', enabled: p.editFlags.canCopy },
      { label: 'Coller', role: 'paste', enabled: p.editFlags.canPaste },
      { label: 'Tout sélectionner', role: 'selectAll' },
    );
  } else if (p.selectionText && p.selectionText.trim()) {
    items.push({ label: 'Copier', role: 'copy' });
  }
  items.push({ type: 'separator' }, { label: 'Actualiser', accelerator: 'F5', click: () => reload() });
  // pas de séparateurs en double ou en tête
  const clean = items.filter((it, i, a) => it.type !== 'separator' || (i > 0 && a[i - 1].type !== 'separator'));
  Menu.buildFromTemplate(clean).popup({ window: win });
}

// ---------------------------------------------------------------- zone de notification
const loginOpts = () => ({ path: process.execPath, args: ['--hidden'] });
function createTray() {
  let img = nativeImage.createFromPath(asset(IS_WIN ? 'icon.ico' : 'icon.png'));
  if (!IS_WIN) img = img.resize({ width: 24, height: 24 });
  tray = new Tray(img);
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
  updateTray();
}
function updateTray() {
  if (!tray) return;
  const atLogin = app.getLoginItemSettings(loginOpts()).openAtLogin;
  tray.setToolTip(unread ? `SARK MAGELAN — ${unread} notification${unread > 1 ? 's' : ''} non lue${unread > 1 ? 's' : ''}` : 'SARK MAGELAN');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir SARK MAGELAN', click: showWindow },
    ...(updateReady ? [{ label: `Redémarrer pour installer la version ${updateReady}`, click: installUpdate }] : []),
    { type: 'separator' },
    { label: 'Garder l\'appli ouverte quand je ferme la fenêtre', type: 'checkbox', checked: settings.closeToTray, click: (i) => setPref('closeToTray', i.checked) },
    { label: 'Lancer au démarrage de Windows', type: 'checkbox', checked: atLogin, click: (i) => setPref('openAtLogin', i.checked) },
    { type: 'separator' },
    { label: 'Rechercher une mise à jour', click: () => checkUpdates(true) },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } },
  ]));
}

function prefs() {
  return {
    version: app.getVersion(),
    platform: process.platform,
    packaged: app.isPackaged,
    closeToTray: settings.closeToTray,
    openAtLogin: app.getLoginItemSettings(loginOpts()).openAtLogin,
    update: updateReady,
    downloading,
    manual: manualUpdate,
    updateError: lastUpdateError,
  };
}
function sendState() {
  if (win && !win.isDestroyed()) win.webContents.send('desk:state', prefs());
}
function setPref(key, value) {
  if (key === 'closeToTray') { settings.closeToTray = !!value; saveSettings(); }
  if (key === 'openAtLogin') app.setLoginItemSettings({ openAtLogin: !!value, ...loginOpts() });
  updateTray();
  sendState();
}

// ---------------------------------------------------------------- notifications Windows
function notify(title, body, tab, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: asset('icon.png') });
  liveNotifs.add(n);
  const forget = () => liveNotifs.delete(n);
  n.on('click', () => {
    forget();
    if (onClick) return onClick();
    showWindow();
    if (tab) win?.webContents.send('desk:goto', tab);
  });
  n.on('close', forget);
  n.show();
  if (liveNotifs.size > 20) liveNotifs.delete(liveNotifs.values().next().value);
  if (win && !win.isFocused()) win.flashFrame(true);
}
function setBadge(n) {
  unread = Math.max(0, Math.floor(Number(n) || 0));
  if (win && IS_WIN) win.setOverlayIcon(unread ? nativeImage.createFromPath(asset('badge.png')) : null, unread ? `${unread} notification(s) non lue(s)` : '');
  updateTray();
}

// ---------------------------------------------------------------- Game.log de Star Citizen
const CHANNELS = ['LIVE', 'PTU', 'EPTU', 'TECH-PREVIEW', 'HOTFIX'];
const ROOTS = [
  ['Program Files', 'Roberts Space Industries', 'StarCitizen'],
  ['Program Files (x86)', 'Roberts Space Industries', 'StarCitizen'],
  ['Roberts Space Industries', 'StarCitizen'],
  ['StarCitizen'],
  ['Star Citizen'],
  ['Games', 'Roberts Space Industries', 'StarCitizen'],
  ['Games', 'StarCitizen'],
  ['Jeux', 'Roberts Space Industries', 'StarCitizen'],
  ['Jeux', 'StarCitizen'],
  ['RSI', 'StarCitizen'],
];
const samePath = (a, b) => (IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b);
const channelOf = (p) => { const d = path.basename(path.dirname(p)); return CHANNELS.includes(d.toUpperCase()) ? d.toUpperCase() : d; };
const withTimeout = (pr, ms, fallback) => Promise.race([pr, new Promise((r) => setTimeout(() => r(fallback), ms))]);

async function fileStat(p) {
  try { const st = await fsp.stat(p); return st.isFile() ? st : null; } catch { return null; }
}
async function readTail(file, max) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const len = Math.min(size, max);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally { await fh.close(); }
}
async function drives() {
  if (!IS_WIN) return [];
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const ok = await Promise.all(letters.map((l) => withTimeout(fsp.access(`${l}:\\`).then(() => true, () => false), 1500, false)));
  return letters.filter((_, i) => ok[i]).map((l) => `${l}:\\`);
}
/** Le lanceur RSI note où il lance le jeu : « Launching Star Citizen LIVE from (D:\…\LIVE) » */
async function launcherPaths() {
  const out = [];
  const dir = path.join(app.getPath('appData'), 'rsilauncher', 'logs');
  for (const f of ['log.log', 'log.old.log']) {
    try {
      const txt = await readTail(path.join(dir, f), 3 * 1024 * 1024);
      for (const m of txt.matchAll(/Launching Star Citizen\s+\S+\s+from\s+\(([^)]+)\)/gi)) out.push(path.join(m[1].trim(), 'Game.log'));
    } catch { /* lanceur absent */ }
  }
  return out;
}
async function findLogs() {
  const list = [...settings.logFiles, ...(await launcherPaths())];
  if (!app.isPackaged && process.env.SARK_GAMELOG) list.push(...process.env.SARK_GAMELOG.split(path.delimiter));
  for (const d of await drives()) for (const r of ROOTS) for (const ch of CHANNELS) list.push(path.join(d, ...r, ch, 'Game.log'));
  const uniq = list.filter((p, i) => p && list.findIndex((q) => samePath(p, q)) === i);
  const found = [];
  await Promise.all(uniq.map(async (p) => {
    const st = await withTimeout(fileStat(p), 2000, null);
    if (st) found.push({ path: p, channel: channelOf(p), size: st.size, mtime: st.mtimeMs });
  }));
  return found.sort((a, b) => b.mtime - a.mtime);
}
function allowedLog(p) {
  if (typeof p !== 'string' || !p || p.length > 1024 || !path.isAbsolute(p)) return false;
  return path.basename(p).toLowerCase() === 'game.log' || settings.logFiles.some((f) => samePath(f, p));
}
async function chooseLog() {
  const found = await findLogs().catch(() => []);
  const def = found[0]?.path || (IS_WIN ? 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log' : app.getPath('home'));
  const r = await dialog.showOpenDialog(win, {
    title: 'Choisis le fichier Game.log de Star Citizen',
    defaultPath: def,
    buttonLabel: 'Utiliser ce journal',
    filters: [{ name: 'Journal Star Citizen (Game.log)', extensions: ['log'] }, { name: 'Tous les fichiers', extensions: ['*'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths?.[0]) return null;
  const p = r.filePaths[0];
  settings.logFiles = [p, ...settings.logFiles.filter((f) => !samePath(f, p))].slice(0, 5);
  saveSettings();
  const st = await fileStat(p);
  return { path: p, channel: channelOf(p), size: st?.size || 0, mtime: st?.mtimeMs || 0 };
}
async function statLog(p) {
  if (!allowedLog(p)) return { ok: false, code: 'EACCES' };
  try {
    const st = await fsp.stat(p);
    return { ok: true, size: st.size, mtime: st.mtimeMs };
  } catch (e) { return { ok: false, code: e.code || 'ERR' }; }
}
async function readLog(p, start, end) {
  if (!allowedLog(p)) return { ok: false, code: 'EACCES' };
  start = Math.max(0, Math.floor(Number(start) || 0));
  end = Math.floor(Number(end) || 0);
  if (!(end > start)) return { ok: true, text: '' };
  end = Math.min(end, start + 64 * 1024 * 1024);
  let fh;
  try {
    fh = await fsp.open(p, 'r'); // lecture seule, partagée avec le jeu qui écrit dedans
    const buf = Buffer.alloc(end - start);
    const { bytesRead } = await fh.read(buf, 0, end - start, start);
    return { ok: true, text: buf.toString('utf8', 0, bytesRead) };
  } catch (e) {
    return { ok: false, code: e.code || 'ERR' };
  } finally { await fh?.close().catch(() => {}); }
}

// ---------------------------------------------------------------- échanges avec le site
function registerIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, async (e, ...args) => {
    if (!trustedUrl(e.senderFrame?.url || '')) throw new Error('Origine refusée');
    return fn(...args);
  });
  handle('desk:info', () => prefs());
  handle('desk:set', (k, v) => { if (k === 'closeToTray' || k === 'openAtLogin') setPref(k, v); return prefs(); });
  handle('desk:notify', (o) => notify(String(o?.title || 'SARK MAGELAN').slice(0, 120), String(o?.body || '').slice(0, 400), typeof o?.tab === 'string' ? o.tab.slice(0, 40) : 'notifications'));
  handle('desk:badge', (n) => setBadge(n));
  handle('desk:retry', () => loadSite());
  handle('desk:update-check', () => checkUpdates(false));
  handle('desk:update-install', () => installUpdate());
  handle('desk:update-download', () => { if (manualUpdate?.url) shell.openExternal(manualUpdate.url); });
  handle('log:find', () => findLogs());
  handle('log:choose', () => chooseLog());
  handle('log:stat', (p) => statLog(p));
  handle('log:read', (p, a, b) => readLog(p, a, b));
  handle('log:show', (p) => { if (allowedLog(p)) shell.showItemInFolder(p); });
}

// ---------------------------------------------------------------- mises à jour de l'appli
const newer = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};
function setupUpdates() {
  if (!app.isPackaged) return;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { console.error('electron-updater', e); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (e) => { lastUpdateError = String(e?.message || e).split('\n')[0].slice(0, 200); downloading = null; sendState(); });
  autoUpdater.on('update-available', () => { downloading = 0; lastUpdateError = ''; sendState(); });
  autoUpdater.on('download-progress', (pr) => { downloading = Math.floor(pr.percent || 0); sendState(); });
  autoUpdater.on('update-downloaded', (info) => {
    downloading = null;
    updateReady = info.version;
    updateTray();
    sendState();
    notify('Mise à jour de l\'appli prête', `La version ${info.version} s'installera à la fermeture. Clique ici pour redémarrer maintenant.`, null, installUpdate);
  });
  setTimeout(() => checkUpdates(false), 8000);
  setInterval(() => checkUpdates(false), 4 * 3600 * 1000);
}
async function checkUpdates(fromTray) {
  const tell = (msg) => { if (fromTray) notify('Mises à jour', msg, null); };
  if (updateReady) { tell(`La version ${updateReady} est prête : redémarre l'appli pour l'installer.`); return { ok: true, version: updateReady, ready: true }; }
  if (!autoUpdater) { tell('Les mises à jour automatiques ne marchent que dans l\'appli installée.'); return { ok: false, error: 'Appli non installée (mode test)' }; }
  try {
    const r = await autoUpdater.checkForUpdates();
    const v = r?.updateInfo?.version;
    const isNew = !!v && newer(v, app.getVersion());
    manualUpdate = null;
    tell(isNew ? `Version ${v} trouvée : téléchargement en cours…` : `L'appli est à jour (${app.getVersion()}). Les nouveautés du site arrivent sans mise à jour.`);
    return { ok: true, version: v || app.getVersion(), available: isNew, downloading };
  } catch (e) {
    lastUpdateError = String(e?.message || e).split('\n')[0].slice(0, 200);
    // plan B : on demande directement à GitHub s'il y a une version plus récente
    try {
      const res = await net.fetch('https://api.github.com/repos/Kulo220/SARKMAGELAN/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
      const j = await res.json();
      const v = String(j.tag_name || '').replace(/^v/i, '');
      const exe = (j.assets || []).find((a) => /\.exe$/i.test(a.name));
      if (v && exe && newer(v, app.getVersion())) {
        manualUpdate = { version: v, url: exe.browser_download_url };
        sendState();
        tell(`Version ${v} disponible : ouvre « Mon appli » pour la télécharger.`);
        return { ok: true, version: v, available: true, manual: true };
      }
      tell(`L'appli est à jour (${app.getVersion()}).`);
      return { ok: true, version: app.getVersion(), available: false };
    } catch {
      tell(`Vérification impossible : ${lastUpdateError}`);
      return { ok: false, error: lastUpdateError };
    }
  }
}
function installUpdate() {
  if (!autoUpdater || !updateReady) return;
  quitting = true;
  autoUpdater.quitAndInstall(true, true);
}
