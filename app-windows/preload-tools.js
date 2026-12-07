'use strict';
// Pont des petites fenêtres (saisie rapide, overlay) : seulement ces fonctions.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('sarkTool', {
  quickContext: () => call('tool:quick-context'),
  submitQuick: (payload) => call('tool:quick-submit', payload),
  close: () => call('tool:close'),
  overlayData: () => call('tool:overlay-data'),
  overlayLock: (locked) => call('tool:overlay-lock', !!locked),
  onContext: (cb) => { ipcRenderer.on('tool:context', (_e, d) => cb(d)); },
  onOverlay: (cb) => { ipcRenderer.on('tool:overlay', (_e, d) => cb(d)); },
  onUnlocked: (cb) => { ipcRenderer.on('tool:unlocked', (_e, v) => cb(!!v)); },
});
