'use strict';
// =====================================================================
//  Petites fenêtres par-dessus le jeu :
//   - saisie rapide (raccourci global) pour noter un gain sans quitter le jeu
//   - overlay : mini panneau semi-transparent toujours au premier plan
// =====================================================================
const path = require('node:path');
const { BrowserWindow, screen } = require('electron');
const { pathToFileURL } = require('node:url');

function createTools({ dir, settings, saveSettings, getQuickContext, getOverlayData }) {
  const preload = path.join(dir, 'preload-tools.js');
  const QUICK_FILE = path.join(dir, 'quick.html');
  const OVERLAY_FILE = path.join(dir, 'overlay.html');
  const QUICK_URL = pathToFileURL(QUICK_FILE).href;
  const OVERLAY_URL = pathToFileURL(OVERLAY_FILE).href;
  let quick = null;
  let overlay = null;
  let overlayOn = false;
  let overlayAuto = false; // affiché automatiquement (jeu lancé) : caché automatiquement à la fermeture du jeu
  let unlocked = false;

  const webPreferences = { preload, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false };

  // ------------------------------------------------------------ saisie rapide
  function openQuick() {
    if (!quick || quick.isDestroyed()) {
      quick = new BrowserWindow({
        width: 460, height: 610, show: false, frame: false, resizable: false, maximizable: false, minimizable: false,
        alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#0b1220', title: 'Noter un gain', webPreferences,
      });
      quick.setAlwaysOnTop(true, 'screen-saver');
      quick.setMenu(null);
      quick.on('blur', () => { if (!quick.webContents.isDevToolsOpened()) quick.hide(); });
      quick.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      quick.webContents.on('will-navigate', (e) => e.preventDefault());
      quick.loadFile(QUICK_FILE);
      quick.once('ready-to-show', () => placeQuickAndShow());
      return;
    }
    placeQuickAndShow();
  }
  function placeQuickAndShow() {
    // au centre de l'écran où se trouve la souris (celui du jeu, en général)
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const [w, h] = quick.getSize();
    quick.setBounds({ x: Math.round(d.workArea.x + (d.workArea.width - w) / 2), y: Math.round(d.workArea.y + (d.workArea.height - h) / 2.6), width: w, height: h });
    quick.webContents.send('tool:context', getQuickContext());
    quick.show();
    quick.focus();
    quick.moveTop();
  }
  const hideQuick = () => { if (quick && !quick.isDestroyed()) quick.hide(); };
  const sendQuickContext = () => { if (quick && !quick.isDestroyed() && quick.isVisible()) quick.webContents.send('tool:context', getQuickContext()); };

  // ------------------------------------------------------------ overlay
  const SIZE = { width: 300, height: 196 };
  function overlayBounds() {
    const d = screen.getPrimaryDisplay();
    const a = d.workArea;
    const b = settings.overlayBounds;
    if (settings.overlayCorner === 'custom' && b && screen.getAllDisplays().some(({ workArea: w }) => b.x >= w.x - 40 && b.y >= w.y - 40 && b.x < w.x + w.width - 60 && b.y < w.y + w.height - 60)) {
      return { ...SIZE, x: b.x, y: b.y };
    }
    const m = 18;
    const corner = settings.overlayCorner || 'top-right';
    const x = corner.endsWith('left') ? a.x + m : a.x + a.width - SIZE.width - m;
    const y = corner.startsWith('bottom') ? a.y + a.height - SIZE.height - m : a.y + m + 40;
    return { ...SIZE, x, y };
  }
  function ensureOverlay() {
    if (overlay && !overlay.isDestroyed()) return overlay;
    overlay = new BrowserWindow({
      ...overlayBounds(), show: false, frame: false, transparent: true, resizable: false, movable: true, focusable: false,
      alwaysOnTop: true, skipTaskbar: true, hasShadow: false, maximizable: false, minimizable: false, fullscreenable: false,
      title: 'SARK MAGELAN — overlay', webPreferences,
    });
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    overlay.setIgnoreMouseEvents(true);
    overlay.setMenu(null);
    overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    overlay.webContents.on('will-navigate', (e) => e.preventDefault());
    overlay.on('moved', () => {
      if (!unlocked) return;
      const b = overlay.getBounds();
      settings.overlayBounds = { x: b.x, y: b.y };
      settings.overlayCorner = 'custom';
      saveSettings();
    });
    overlay.loadFile(OVERLAY_FILE);
    overlay.webContents.on('did-finish-load', () => sendOverlay());
    return overlay;
  }
  function showOverlay(auto = false) {
    const o = ensureOverlay();
    overlayOn = true;
    overlayAuto = auto;
    o.setBounds(overlayBounds());
    o.showInactive(); // sans prendre le focus du jeu
    sendOverlay();
  }
  function hideOverlay() {
    overlayOn = false;
    overlayAuto = false;
    if (unlocked) lockOverlay(true);
    if (overlay && !overlay.isDestroyed()) overlay.hide();
  }
  const toggleOverlay = () => (overlayOn ? hideOverlay() : showOverlay(false));
  function sendOverlay() {
    if (overlay && !overlay.isDestroyed() && overlayOn) overlay.webContents.send('tool:overlay', getOverlayData());
  }
  function unlockOverlay() {
    if (!overlayOn) showOverlay(false);
    unlocked = true;
    overlay.setIgnoreMouseEvents(false);
    overlay.setFocusable(true);
    overlay.webContents.send('tool:unlocked', true);
  }
  function lockOverlay(locked) {
    if (!locked) return unlockOverlay();
    unlocked = false;
    if (!overlay || overlay.isDestroyed()) return;
    overlay.setIgnoreMouseEvents(true);
    overlay.setFocusable(false);
    overlay.webContents.send('tool:unlocked', false);
    return undefined;
  }
  /** jeu lancé / fermé : affichage automatique si l'option est active */
  function onGame(running) {
    if (running && settings.overlayAuto && !overlayOn) showOverlay(true);
    if (!running && overlayOn && overlayAuto) hideOverlay();
  }
  function placeOverlay() { if (overlay && !overlay.isDestroyed() && overlayOn) overlay.setBounds(overlayBounds()); }

  function senderKind(url) {
    const u = String(url || '').split(/[?#]/)[0];
    if (u === QUICK_URL) return 'quick';
    if (u === OVERLAY_URL) return 'overlay';
    return null;
  }
  function destroy() {
    for (const w of [quick, overlay]) if (w && !w.isDestroyed()) w.destroy();
    quick = null; overlay = null;
  }

  return {
    openQuick, hideQuick, sendQuickContext,
    showOverlay, hideOverlay, toggleOverlay, sendOverlay, unlockOverlay, lockOverlay, placeOverlay, onGame,
    overlayVisible: () => overlayOn, overlayUnlocked: () => unlocked,
    senderKind, destroy,
  };
}

module.exports = { createTools };
