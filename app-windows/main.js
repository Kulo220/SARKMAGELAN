'use strict';
// =====================================================================
//  SARK MAGELAN — application Windows
//
//  La console de bord de l'orga : depuis la 1.3, une interface propre à
//  l'appli (dossier ui/) qui parle directement à la base, sans charger le site.
//  Plus ce qu'un navigateur ne sait pas faire :
//   - lire Game.log de Star Citizen directement, même dans Program Files
//   - notifications Windows et pastille sur l'icône de la barre des tâches
//   - icône près de l'horloge : l'appli continue de synchroniser pendant qu'on joue
//   - mise à jour automatique de l'appli elle-même (GitHub Releases)
//   - détection de Star Citizen, résumé de session, rappels de sessions
//   - saisie rapide (raccourci global) et overlay par-dessus le jeu
//   - notifications avec boutons, mode hors ligne, lecture des récompenses (OCR)
// =====================================================================
const {
  app, BrowserWindow, Menu, Tray, Notification, ipcMain, dialog, shell, session, nativeImage, screen, clipboard, net, globalShortcut, protocol,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { watchGame, findLauncher } = require('./lib/game');
const { createTools } = require('./lib/tools');
const { createQueue } = require('./lib/offline');

// l'interface de la console est servie depuis le dossier ui/ par un protocole propre à l'appli
// (en développement seulement, SARK_UI_DIR permet de servir une copie de test)
const UI_DIR = !app.isPackaged && process.env.SARK_UI_DIR ? path.resolve(process.env.SARK_UI_DIR) : path.join(__dirname, 'ui');
const APP_ORIGIN = 'sark://app';
const APP_URL = `${APP_ORIGIN}/index.html`;
protocol.registerSchemesAsPrivileged([{
  scheme: 'sark', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
}]);
const APP_ID = 'fr.sarkmagelan.app';
const BG = '#070b12';
const TITLEBAR_H = 44; // barre de commande de la console (1.2)
const SYMBOL = '#d8c7a6'; // couleur des boutons réduire / agrandir / fermer
const START_HIDDEN = process.argv.includes('--hidden'); // lancé avec Windows : directement dans la zone de notification
const IS_WIN = process.platform === 'win32';
const asset = (f) => path.join(__dirname, 'assets', f);

if (!app.isPackaged && process.env.SARK_USERDATA) app.setPath('userData', process.env.SARK_USERDATA);
app.setAppUserModelId(APP_ID); // nécessaire aux notifications Windows
app.commandLine.appendSwitch('lang', 'fr-FR'); // dates et heures en français (jj/mm/aaaa, 24 h), quelle que soit la langue de Windows

// ---------------------------------------------------------------- réglages
const settings = {
  closeToTray: true, bounds: null, maximized: false, zoom: 0, trayHint: false, logFiles: [],
  autoSync: true, overlayAuto: true, overlayCorner: 'top-right', overlayBounds: null,
  quickKey: 'Control+Alt+G', overlayKey: 'Control+Alt+O', reminders: true, ocr: false, launcherPath: null,
};
// réglages modifiables depuis la console (« Mon appli »), avec leurs valeurs possibles
const KEYS_QUICK = ['Control+Alt+G', 'Control+Shift+G', 'Alt+G', 'F9', ''];
const KEYS_OVERLAY = ['Control+Alt+O', 'Control+Shift+O', 'Alt+O', 'F10', ''];
const CORNERS = ['top-right', 'top-left', 'bottom-right', 'bottom-left', 'custom'];
const PREFS = {
  closeToTray: 'bool', autoSync: 'bool', overlayAuto: 'bool', reminders: 'bool', ocr: 'bool',
  quickKey: KEYS_QUICK, overlayKey: KEYS_OVERLAY, overlayCorner: CORNERS,
};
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
const actionNotifs = new Map(); // notifications à boutons : gardées 12 h (clic possible depuis le centre de notifications)
let game = null; // surveillance de StarCitizen.exe
let tools = null; // saisie rapide + overlay
let queue = null; // gains hors ligne
let trayInfo = {}; // solde, prochaine session… envoyés par la console
let quickContext = { ready: false }; // missions en attente, objectifs… envoyés par la console
let overlayData = {}; // chiffres de la session envoyés par la console
const shortcutOk = { quick: true, overlay: true };
const pendingQuick = new Map(); // saisies rapides en cours de traitement par la console
let quickSeq = 0;
const DEV_GAME = !app.isPackaged ? process.env.SARK_FAKE_GAME : null;
const DEV_OCR = !app.isPackaged ? process.env.SARK_OCR_IMAGE : null;
const TEST = !app.isPackaged && process.env.SARK_TEST === '1';
if (TEST) global.__sark = { notifs: [], menus: [] };

// ---------------------------------------------------------------- une seule fenêtre à la fois
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(ready);
}
app.on('before-quit', () => { quitting = true; saveSettings(true); tools?.destroy(); });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());

// ---------------------------------------------------------------- adresses de confiance
function isAppUrl(u) {
  try { const x = new URL(u); return x.protocol === 'sark:' && x.host === 'app'; } catch { return false; }
}
const trustedUrl = (u) => isAppUrl(u);
const trustedOrigin = (o) => o === APP_ORIGIN;
function openOutside(url) {
  if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url).catch(() => {});
}

// ---------------------------------------------------------------- démarrage
async function ready() {
  loadSettings();
  Menu.setApplicationMenu(null);
  protocol.handle('sark', serveUi);

  const ALLOWED = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);
  const ses = session.defaultSession;
  // agent ordinaire (sans « Electron » ni le nom de l'appli) : certains serveurs d'images et d'API refusent les applis
  ses.setUserAgent(ses.getUserAgent().replace(/\s+(Electron|sark-magelan|SARK[ _-]?MAGELAN)\/\S+/gi, ''));
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(ALLOWED.has(perm) && trustedUrl(details?.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((_wc, perm, origin) => ALLOWED.has(perm) && trustedOrigin(origin));

  queue = createQueue(path.join(app.getPath('userData'), 'offline-queue.json'));
  tools = createTools({
    dir: __dirname, settings, saveSettings,
    getQuickContext: () => ({ ...quickContext, ready: consoleReady(), online: net.isOnline(), offline: queue.count() }),
    getOverlayData: () => ({ ...overlayData, quickKey: settings.quickKey, offline: queue.count(), live: !!game?.state.running, since: overlayData.since || game?.state.since || null }),
  });
  registerIpc();
  createTray();
  createSplash();
  createWindow();
  setupUpdates();
  registerShortcuts();
  game = watchGame({
    devFlag: DEV_GAME,
    everyMs: DEV_GAME ? 1500 : 10000,
    onChange: (running, since) => {
      send('desk:game', { running, since });
      tools.onGame(running);
      updateTray();
    },
  });
  if (TEST) Object.assign(global.__sark, { openQuick: () => tools.openQuick(), toggleOverlay: () => tools.toggleOverlay(), tools, queue, game, trayTemplate: () => lastTrayTemplate });
}

const isActive = () => !!(win && !win.isDestroyed() && win.isVisible() && win.isFocused() && !win.isMinimized());
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const consoleReady = () => !!(win && !win.isDestroyed() && isAppUrl(win.webContents.getURL()) && quickContext.ready);

// ---------------------------------------------------------------- fichiers de l'interface (sark://app/…)
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
async function serveUi(req) {
  let rel;
  try {
    const u = new URL(req.url);
    if (u.host !== 'app') return new Response('Introuvable', { status: 404 });
    rel = decodeURIComponent(u.pathname);
  } catch { return new Response('Adresse invalide', { status: 400 }); }
  if (rel === '/img') return serveImage(new URL(req.url).searchParams.get('u'));
  if (!rel || rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(UI_DIR, rel));
  // rien en dehors du dossier de l'interface
  if (!file.startsWith(UI_DIR + path.sep)) return new Response('Interdit', { status: 403 });
  const type = MIME[path.extname(file).toLowerCase()];
  if (!type) return new Response('Type de fichier refusé', { status: 403 });
  try {
    const body = await fsp.readFile(file);
    return new Response(body, { headers: { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' } });
  } catch { return new Response('Introuvable', { status: 404 }); }
}

// ---------------------------------------------------------------- photos (vaisseaux, objets, objectifs)
// Les photos d'UEX et du wiki passent par l'appli (sark://app/img?u=…) : elles sont téléchargées avec un
// navigateur ordinaire (certains serveurs refusent l'appli), gardées sur le PC et donc visibles hors ligne.
const IMG_MAX = 8 * 1024 * 1024;
const imgDir = () => path.join(app.getPath('userData'), 'img-cache');
const imgLoading = new Map();
function imageAllowed(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':') || !h.includes('.')) return null;
    return u;
  } catch { return null; }
}
async function serveImage(raw) {
  const u = imageAllowed(raw);
  if (!u) return new Response('Adresse refusée', { status: 400 });
  const key = crypto.createHash('sha1').update(u.href).digest('hex');
  const file = path.join(imgDir(), key);
  try {
    const [body, type] = await Promise.all([fsp.readFile(file), fsp.readFile(`${file}.type`, 'utf8')]);
    return new Response(body, { headers: { 'content-type': type, 'cache-control': 'max-age=86400', 'x-content-type-options': 'nosniff' } });
  } catch { /* pas encore sur le PC */ }
  if (!imgLoading.has(key)) {
    imgLoading.set(key, (async () => {
      const res = await net.fetch(u.href, { headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8' }, redirect: 'follow' });
      const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!res.ok || !type.startsWith('image/') || type.includes('svg')) throw new Error(`image ${res.status} ${type}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > IMG_MAX) throw new Error('image trop grande');
      try { await fsp.mkdir(imgDir(), { recursive: true }); await fsp.writeFile(file, buf); await fsp.writeFile(`${file}.type`, type); } catch { /* disque plein : on sert quand même */ }
      return { buf, type };
    })().finally(() => imgLoading.delete(key)));
  }
  try {
    const { buf, type } = await imgLoading.get(key);
    return new Response(buf, { headers: { 'content-type': type, 'cache-control': 'max-age=86400', 'x-content-type-options': 'nosniff' } });
  } catch { return new Response('Image indisponible', { status: 502 }); }
}

// ---------------------------------------------------------------- reprise des données de l'appli 1.2
// La 1.2 affichait le site : ses sessions de jeu sont dans le stockage du site, sur ce PC. Une fenêtre cachée
// ouvre une page inexistante du site (page 404 de GitHub, aucun script de l'orga) pour relire ce stockage.
let legacyRun = null;
function legacySessions() {
  if (legacyRun) return legacyRun;
  legacyRun = new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const done = (v) => { clearTimeout(timer); if (!w.isDestroyed()) w.destroy(); resolve(v); };
    const timer = setTimeout(() => done(null), 20000);
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.once('did-finish-load', async () => {
      try {
        const out = await w.webContents.executeJavaScript(`(() => {
          const r = {};
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            const m = /^sark-desk-(.+)-sessions$/.exec(k || '');
            if (m) { try { r[m[1]] = JSON.parse(localStorage.getItem(k)); } catch {} }
          }
          return r;
        })()`, true);
        done(out && typeof out === 'object' ? out : {});
      } catch { done(null); }
    });
    w.webContents.once('did-fail-load', () => done(null));
    w.loadURL('https://kulo220.github.io/SARKMAGELAN/__sark-reprise-1-2__').catch(() => done(null));
  }).finally(() => { setTimeout(() => { legacyRun = null; }, 1000); });
  return legacyRun;
}

// ---------------------------------------------------------------- raccourcis clavier globaux (même en jeu)
function registerShortcuts() {
  globalShortcut.unregisterAll();
  shortcutOk.quick = !settings.quickKey || globalShortcut.register(settings.quickKey, () => tools.openQuick());
  shortcutOk.overlay = !settings.overlayKey || globalShortcut.register(settings.overlayKey, () => tools.toggleOverlay());
}

// ---------------------------------------------------------------- RSI Launcher
async function launchGame() {
  let p = settings.launcherPath && fs.existsSync(settings.launcherPath) ? settings.launcherPath : await findLauncher();
  if (!p) {
    const r = await dialog.showOpenDialog(win?.isVisible() ? win : undefined, {
      title: 'Où est le RSI Launcher ?', buttonLabel: 'Utiliser ce programme',
      defaultPath: IS_WIN ? 'C:\\Program Files\\Roberts Space Industries' : app.getPath('home'),
      filters: [{ name: 'RSI Launcher', extensions: IS_WIN ? ['exe'] : ['*'] }], properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths?.[0]) return { ok: false, error: 'annulé' };
    p = r.filePaths[0];
  }
  settings.launcherPath = p;
  saveSettings();
  const err = await shell.openPath(p);
  if (err) { notify('RSI Launcher', `Impossible de le lancer : ${err}`, null); return { ok: false, error: err }; }
  return { ok: true };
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
    // barre de titre fondue dans la console : les boutons Windows sont dessinés par-dessus
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: BG, symbolColor: SYMBOL, height: TITLEBAR_H },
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

  win.once('ready-to-show', () => { if (!START_HIDDEN) afterSplash(showWindow); });
  setTimeout(() => { if (!START_HIDDEN && win && !shownOnce) afterSplash(showWindow); }, 8000); // au cas où la page tarde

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
  win.on('closed', () => { win = null; tools?.destroy(); });
  win.on('focus', () => win?.flashFrame(false));
  // la console sait si la fenêtre est vraiment devant toi (sinon : notifications Windows)
  const sendFocus = () => send('desk:focus', isActive());
  for (const ev of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore']) win.on(ev, sendFocus);

  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!trustedUrl(url)) { e.preventDefault(); openOutside(url); } });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) console.error('chargement de la console', code, desc, url); // -3 : navigation annulée
  });
  wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') setTimeout(reload, 1500); });
  wc.on('did-finish-load', () => { wc.setZoomLevel(settings.zoom || 0); sendState(); });
  wc.on('did-start-loading', () => { quickContext = { ready: false }; });
  wc.on('zoom-changed', (_e, dir) => zoom(dir === 'in' ? 0.5 : -0.5));
  wc.on('before-input-event', (e, input) => onKey(e, input));
  wc.on('context-menu', (_e, p) => contextMenu(p));

  loadApp();
}

// ---------------------------------------------------------------- écran de démarrage (mise sous tension)
let splash = null;
let splashAt = 0;
function createSplash() {
  if (START_HIDDEN) return;
  splash = new BrowserWindow({
    width: 480, height: 320, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    show: false, center: true, skipTaskbar: false, title: 'SARK MAGELAN', icon: asset(IS_WIN ? 'icon.ico' : 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  splash.setMenu(null);
  splash.webContents.on('will-navigate', (e) => e.preventDefault());
  splash.loadFile(path.join(__dirname, 'splash.html'));
  splash.once('ready-to-show', () => { splashAt = Date.now(); splash?.show(); });
  splash.on('closed', () => { splash = null; });
  setTimeout(() => closeSplash(), 15000); // sécurité
}
function closeSplash() {
  const s = splash;
  if (!s || s.isDestroyed()) return;
  s.webContents.executeJavaScript("document.body.classList.add('out')").catch(() => {});
  setTimeout(() => { if (!s.isDestroyed()) s.destroy(); }, 260);
}
/** la console s'affiche après au moins ~1,2 s d'écran de démarrage (le temps de la mise sous tension) */
function afterSplash(fn) {
  if (!splash || splash.isDestroyed()) return fn();
  const wait = splashAt ? Math.max(0, 1200 - (Date.now() - splashAt)) : 600;
  setTimeout(() => { fn(); closeSplash(); }, wait);
  return undefined;
}

function showWindow() {
  if (!win) { createWindow(); return; }
  if (!shownOnce && settings.maximized) win.maximize();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  shownOnce = true;
}

function loadApp() {
  if (!win) return;
  win.loadURL(APP_URL).catch(() => { /* noté par did-fail-load */ });
}
function reload(hard = false) {
  if (!win) return;
  if (!isAppUrl(win.webContents.getURL())) return loadApp();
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
let lastTrayTemplate = [];
const money = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR');
const duration = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
function goto(tab) { showWindow(); send('desk:goto', tab); }
function updateTray() {
  if (!tray) return;
  const atLogin = app.getLoginItemSettings(loginOpts()).openAtLogin;
  const info = trayInfo || {};
  const off = queue?.count() || 0;
  const g = game?.state;
  tray.setToolTip(unread ? `SARK MAGELAN — ${unread} notification${unread > 1 ? 's' : ''} non lue${unread > 1 ? 's' : ''}` : 'SARK MAGELAN');
  const head = [];
  if (info.pseudo) head.push({ label: `SARK MAGELAN — ${info.pseudo}`, enabled: false });
  if (Number.isFinite(info.balance)) head.push({ label: `💰 Solde : ${money(info.balance)} aUEC`, enabled: false });
  if (g?.running) head.push({ label: `🎮 En jeu depuis ${duration(Date.now() - g.since)}${info.sync === 'active' ? ' · synchro active' : ''}`, enabled: false });
  if (info.next) head.push({ label: `📅 ${info.next}`, click: () => goto('sessions') });
  if (unread) head.push({ label: `🔔 ${unread} notification${unread > 1 ? 's' : ''} non lue${unread > 1 ? 's' : ''}`, click: () => goto('notifications') });
  if (off) head.push({ label: `📴 ${off} gain${off > 1 ? 's' : ''} en attente d'envoi`, enabled: false });
  const key = (k) => (k ? { accelerator: k, registerAccelerator: false } : {});
  const template = [
    ...head, ...(head.length ? [{ type: 'separator' }] : []),
    { label: 'Ouvrir SARK MAGELAN', click: showWindow },
    { label: '✏ Noter un gain', click: () => tools.openQuick(), ...key(settings.quickKey) },
    { label: '🧩 Overlay en jeu', type: 'checkbox', checked: !!tools?.overlayVisible(), click: () => { tools.toggleOverlay(); updateTray(); }, ...key(settings.overlayKey) },
    { label: tools?.overlayUnlocked() ? '🔒 Verrouiller l\'overlay ici' : '✥ Déplacer l\'overlay', click: () => { if (tools.overlayUnlocked()) tools.lockOverlay(true); else tools.unlockOverlay(); updateTray(); } },
    { label: '🚀 Lancer le RSI Launcher', click: () => launchGame() },
    { label: '💡 Bons plans', click: () => goto('tips') },
    { type: 'separator' },
    ...(updateReady ? [{ label: `Redémarrer pour installer la version ${updateReady}`, click: installUpdate }, { type: 'separator' }] : []),
    { label: 'Garder l\'appli ouverte quand je ferme la fenêtre', type: 'checkbox', checked: settings.closeToTray, click: (i) => setPref('closeToTray', i.checked) },
    { label: 'Lancer au démarrage de Windows', type: 'checkbox', checked: atLogin, click: (i) => setPref('openAtLogin', i.checked) },
    { type: 'separator' },
    { label: 'Rechercher une mise à jour', click: () => checkUpdates(true) },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } },
  ];
  lastTrayTemplate = template.filter((x) => x.label).map((x) => x.label);
  tray.setContextMenu(Menu.buildFromTemplate(template));
}
setInterval(() => { if (game?.state.running) updateTray(); }, 60000); // « en jeu depuis … » à jour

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
    autoSync: settings.autoSync,
    overlayAuto: settings.overlayAuto,
    overlayCorner: settings.overlayCorner,
    overlayVisible: !!tools?.overlayVisible(),
    quickKey: settings.quickKey,
    overlayKey: settings.overlayKey,
    keysQuick: KEYS_QUICK,
    keysOverlay: KEYS_OVERLAY,
    shortcutOk: { ...shortcutOk },
    reminders: settings.reminders,
    ocr: settings.ocr,
    game: game ? { running: game.state.running, since: game.state.since } : { running: false, since: null },
    offline: queue?.count() || 0,
    focused: isActive(),
  };
}
function sendState() {
  if (win && !win.isDestroyed()) win.webContents.send('desk:state', prefs());
}
function setPref(key, value) {
  if (key === 'openAtLogin') app.setLoginItemSettings({ openAtLogin: !!value, ...loginOpts() });
  else if (PREFS[key] === 'bool') settings[key] = !!value;
  else if (Array.isArray(PREFS[key]) && PREFS[key].includes(value)) settings[key] = value;
  else return;
  saveSettings();
  if (key === 'quickKey' || key === 'overlayKey') registerShortcuts();
  if (key === 'overlayCorner') { if (value !== 'custom') settings.overlayBounds = null; tools?.placeOverlay(); }
  updateTray();
  sendState();
  tools?.sendOverlay();
}
const sendOffline = () => { send('desk:offline', queue.count()); updateTray(); tools?.sendOverlay(); };

// ---------------------------------------------------------------- notifications Windows (avec boutons)
function notify(title, body, tab, onClick, { actions = [], ref = null } = {}) {
  if (TEST) global.__sark.notifs.push({ title, body, tab, actions, ref });
  if (!Notification.isSupported()) return;
  const acts = (actions || []).slice(0, 3).map((text) => ({ type: 'button', text: String(text).slice(0, 40) }));
  const n = new Notification({ title, body, icon: asset('icon.png'), ...(acts.length ? { actions: acts } : {}) });
  if (acts.length) actionNotifs.set(n, Date.now()); else liveNotifs.add(n);
  const forget = () => (acts.length ? actionNotifs.delete(n) : liveNotifs.delete(n));
  n.on('click', () => {
    forget();
    if (onClick) return onClick();
    showWindow();
    if (tab) send('desk:goto', tab);
    return undefined;
  });
  if (acts.length) {
    n.on('action', (e, legacyIndex) => {
      const index = typeof e?.actionIndex === 'number' ? e.actionIndex : legacyIndex;
      forget();
      if (ref) send('desk:notif-action', { ref, index });
    });
  }
  n.on('close', () => { if (!acts.length) forget(); });
  n.show();
  if (liveNotifs.size > 20) liveNotifs.delete(liveNotifs.values().next().value);
  for (const [k, t] of actionNotifs) if (Date.now() - t > 12 * 3600 * 1000) actionNotifs.delete(k);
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
    return { ok: true, size: st.size, mtime: st.mtimeMs, birth: st.birthtimeMs || 0 };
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

// ---------------------------------------------------------------- échanges avec la console
// petites validations des données envoyées par l'interface
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const hhmm = (v) => (typeof v === 'string' && /^\d\d:\d\d$/.test(v) ? v : null);

function registerIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, async (e, ...args) => {
    if (!trustedUrl(e.senderFrame?.url || '')) throw new Error('Origine refusée');
    return fn(...args);
  });
  // petites fenêtres (saisie rapide / overlay)
  const toolHandle = (channel, fn) => ipcMain.handle(channel, async (e, ...args) => {
    if (!tools?.senderKind(e.senderFrame?.url || '')) throw new Error('Origine refusée');
    return fn(...args);
  });

  handle('desk:info', () => prefs());
  handle('desk:set', (k, v) => { setPref(String(k), typeof v === 'string' ? v : !!v); return prefs(); });
  handle('desk:notify', (o) => notify(
    str(o?.title, 120) || 'SARK MAGELAN', str(o?.body, 400), str(o?.tab, 40) || 'notifications', null,
    {
      actions: Array.isArray(o?.actions) ? o.actions.filter((x) => typeof x === 'string').slice(0, 3) : [],
      ref: typeof o?.ref === 'string' && /^[a-z]+:[\w.-]{1,60}$/.test(o.ref) ? o.ref : null,
    },
  ));
  handle('desk:badge', (n) => setBadge(n));
  handle('desk:retry', () => loadApp());
  handle('desk:update-check', () => checkUpdates(false));
  handle('desk:update-install', () => installUpdate());
  handle('desk:update-download', () => { if (manualUpdate?.url) shell.openExternal(manualUpdate.url); });
  handle('log:find', () => findLogs());
  handle('log:choose', () => chooseLog());
  handle('log:stat', (p) => statLog(p));
  handle('log:read', (p, a, b) => readLog(p, a, b));
  handle('log:show', (p) => { if (allowedLog(p)) shell.showItemInFolder(p); });

  // jeu, menu de l'icône, saisie rapide, overlay
  // sessions de jeu notées par l'appli 1.2 (rangées dans le stockage du site) : récupérées une fois
  handle('desk:legacySessions', () => legacySessions());
  handle('desk:game', () => (game ? { running: game.state.running, since: game.state.since } : { running: false, since: null }));
  handle('desk:launch-game', () => launchGame());
  handle('desk:tray-info', (o) => {
    trayInfo = {
      pseudo: str(o?.pseudo, 40),
      balance: o?.balance == null || !Number.isFinite(Number(o.balance)) ? null : Number(o.balance),
      next: str(o?.next, 90),
      sync: ['active', 'waiting'].includes(o?.sync) ? o.sync : null,
    };
    updateTray();
  });
  handle('desk:quick-context', (o) => {
    if (!o || !o.ready) { quickContext = { ready: false }; return; }
    quickContext = {
      ready: true,
      pseudo: str(o.pseudo, 40),
      lastTarget: str(o.lastTarget, 20),
      pending: (Array.isArray(o.pending) ? o.pending : []).slice(0, 30).map((p) => ({
        id: str(p?.id, 200), name: str(p?.name, 100), at: str(p?.at, 40), started: str(p?.started, 40) || null,
        activity: str(p?.activity, 40), ocr: num(p?.ocr) > 0 ? Math.round(num(p.ocr)) : null,
      })),
      activities: (Array.isArray(o.activities) ? o.activities : []).slice(0, 12).map((x) => ({ id: str(x?.id, 40), label: str(x?.label, 40), icon: str(x?.icon, 4) })),
      targets: (Array.isArray(o.targets) ? o.targets : []).slice(0, 60).map((x) => ({ value: str(x?.value, 20), label: str(x?.label, 100) })),
      ships: (Array.isArray(o.ships) ? o.ships : []).slice(0, 80).map((x) => ({ value: str(x?.value, 20), label: str(x?.label, 120) })).filter((x) => /^r?\d+$/.test(x.value)),
      lastShip: str(o.lastShip, 20),
    };
    tools.sendQuickContext();
  });
  handle('desk:quick-result', (id, r) => {
    const pend = pendingQuick.get(Number(id));
    if (pend) { pendingQuick.delete(Number(id)); pend({ ok: !!r?.ok, offline: !!r?.offline, error: str(r?.error, 200) }); }
  });
  handle('desk:overlay', (o) => {
    overlayData = {
      since: num(o?.since) || null, earned: num(o?.earned), buys: num(o?.buys), sells: num(o?.sells),
      pending: Math.max(0, Math.floor(num(o?.pending))), missionsDone: Math.max(0, Math.floor(num(o?.missionsDone))),
      sync: ['active', 'waiting'].includes(o?.sync) ? o.sync : null,
    };
    tools.sendOverlay();
  });
  handle('desk:quick-open', () => tools.openQuick());
  handle('desk:show', (tab) => goto(str(tab, 40) || 'today'));
  // la console accorde la barre de titre à son thème (hauteur et couleurs des boutons Windows)
  handle('desk:titlebar', (o) => {
    if (!win || win.isDestroyed() || typeof win.setTitleBarOverlay !== 'function') return false;
    const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
    const height = Math.round(Math.min(56, Math.max(28, num(o?.height) || TITLEBAR_H)));
    win.setTitleBarOverlay({ color: hex(o?.color, BG), symbolColor: hex(o?.symbolColor, SYMBOL), height });
    return true;
  });
  handle('desk:overlay-toggle', () => { tools.toggleOverlay(); updateTray(); sendState(); return tools.overlayVisible(); });
  handle('desk:overlay-move', () => { tools.unlockOverlay(); updateTray(); });
  handle('desk:ocr', async () => {
    if (!settings.ocr) return { ok: false, error: 'désactivé' };
    if (!game?.state.running && !DEV_OCR) return { ok: false, error: 'jeu non lancé' };
    const { readReward } = require('./lib/ocr');
    return readReward({ cacheDir: path.join(app.getPath('userData'), 'ocr'), devImage: DEV_OCR });
  });
  // file hors ligne
  handle('offline:add', (entry) => { const it = queue.add(entry); sendOffline(); return { ok: true, qid: it.qid, count: queue.count() }; });
  handle('offline:list', () => queue.list());
  handle('offline:done', (qids) => { const n = queue.done(qids); sendOffline(); return n; });

  toolHandle('tool:quick-context', () => ({ ...quickContext, ready: consoleReady(), online: net.isOnline(), offline: queue.count() }));
  toolHandle('tool:close', () => tools.hideQuick());
  toolHandle('tool:overlay-data', () => ({ ...overlayData, quickKey: settings.quickKey, offline: queue.count(), live: !!game?.state.running, since: overlayData.since || game?.state.since || null }));
  toolHandle('tool:overlay-lock', (locked) => { tools.lockOverlay(!!locked); updateTray(); });
  toolHandle('tool:quick-submit', async (p) => {
    const amount = Math.round(num(p?.amount));
    const task = str(p?.task, 80).trim();
    if (!(amount > 0 && amount <= 1e11) || !task) return { ok: false, error: 'Montant ou nom invalide' };
    const payload = {
      amount, task,
      activity: str(p?.activity, 40), target: str(p?.target, 20) || 'personal', ship: /^r?\d+$/.test(str(p?.ship, 20)) ? str(p.ship, 20) : '',
      missionIds: (Array.isArray(p?.missionIds) ? p.missionIds : []).slice(0, 30).map((x) => str(x, 200)),
      missions: Math.min(999, Math.max(1, Math.floor(num(p?.missions)) || 1)),
      earned_on: /^\d{4}-\d\d-\d\d$/.test(p?.earned_on || '') ? p.earned_on : null,
      started_at: hhmm(p?.started_at), ended_at: hhmm(p?.ended_at), note: str(p?.note, 140),
    };
    if (!consoleReady()) {
      // console pas prête (pas encore connecté) : on garde le gain, envoyé plus tard
      queue.add({ kind: 'quick', payload });
      sendOffline();
      return { ok: true, offline: true };
    }
    const id = ++quickSeq;
    const result = await new Promise((resolve) => {
      pendingQuick.set(id, resolve);
      send('desk:quick-submit', { id, payload });
      setTimeout(() => { if (pendingQuick.delete(id)) resolve({ ok: false, error: 'La console ne répond pas : réessaie' }); }, 20000);
    });
    return result;
  });
  if (TEST) global.__sark.fireAction = (ref, index) => send('desk:notif-action', { ref, index });
}

// ---------------------------------------------------------------- mises à jour de l'appli
// comparaison de versions, versions de test comprises (1.3.0-beta.1 < 1.3.0-beta.2 < 1.3.0)
function parseVer(v) {
  const [core, pre] = String(v || '').replace(/^v/i, '').split('-', 2);
  return { n: core.split('.').map((x) => parseInt(x, 10) || 0), pre: pre ? pre.split('.') : [] };
}
function cmpVer(a, b) {
  const x = parseVer(a);
  const y = parseVer(b);
  for (let i = 0; i < 3; i++) if ((x.n[i] || 0) !== (y.n[i] || 0)) return (x.n[i] || 0) - (y.n[i] || 0);
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) + (y.pre.length ? 1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const np = /^\d+$/.test(p);
    const nq = /^\d+$/.test(q);
    if (np && nq && Number(p) !== Number(q)) return Number(p) - Number(q);
    if (np !== nq) return np ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}
const newer = (a, b) => cmpVer(a, b) > 0;
const isPrerelease = (v) => /-/.test(String(v || ''));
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
    tell(isNew ? `Version ${v} trouvée : téléchargement en cours…` : `L'appli est à jour (${app.getVersion()}).`);
    return { ok: true, version: v || app.getVersion(), available: isNew, downloading };
  } catch (e) {
    lastUpdateError = String(e?.message || e).split('\n')[0].slice(0, 200);
    // plan B : on demande directement à GitHub s'il y a une version plus récente
    // (versions de test comprises si l'appli installée en est une)
    try {
      const beta = isPrerelease(app.getVersion());
      const res = await net.fetch(`https://api.github.com/repos/Kulo220/SARKMAGELAN/releases${beta ? '?per_page=15' : '/latest'}`, { headers: { Accept: 'application/vnd.github+json' } });
      const raw = await res.json();
      const j = beta
        ? (Array.isArray(raw) ? raw : []).filter((r) => !r.draft).sort((p, q) => cmpVer(q.tag_name, p.tag_name))[0] || {}
        : raw;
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
