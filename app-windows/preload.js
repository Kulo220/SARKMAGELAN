'use strict';
// Pont entre le site et l'appli : le site n'a accès qu'à ces quelques fonctions,
// jamais à Node.js ni au disque en général (seulement aux fichiers Game.log).
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('sarkDesktop', {
  isDesktop: true,
  platform: process.platform,
  info: () => call('desk:info'),
  setPref: (key, value) => call('desk:set', String(key), !!value),
  notify: (title, body, tab) => call('desk:notify', { title: String(title || ''), body: String(body || ''), tab: tab ? String(tab) : 'notifications' }),
  setBadge: (n) => call('desk:badge', Number(n) || 0),
  retry: () => call('desk:retry'),
  checkUpdate: () => call('desk:update-check'),
  installUpdate: () => call('desk:update-install'),
  downloadUpdate: () => call('desk:update-download'),
  onGoto: (cb) => { ipcRenderer.on('desk:goto', (_e, tab) => cb(String(tab))); },
  onState: (cb) => { ipcRenderer.on('desk:state', (_e, st) => cb(st)); },
  gameLog: {
    find: () => call('log:find'),
    choose: () => call('log:choose'),
    stat: (p) => call('log:stat', String(p)),
    read: (p, start, end) => call('log:read', String(p), Number(start), Number(end)),
    showInFolder: (p) => call('log:show', String(p)),
  },
});
