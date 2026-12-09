'use strict';
// Pont entre la console (interface de l'appli) et Windows : l'interface n'a accès
// qu'à ces quelques fonctions, jamais à Node.js ni au disque en général
// (seulement aux fichiers Game.log).
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const on = (channel) => (cb) => { ipcRenderer.on(channel, (_e, d) => cb(d)); };

contextBridge.exposeInMainWorld('sarkDesktop', {
  isDesktop: true,
  platform: process.platform,
  features: ['game', 'quick', 'overlay', 'actions', 'tray', 'offline', 'ocr', 'launcher'],
  info: () => call('desk:info'),
  setPref: (key, value) => call('desk:set', String(key), typeof value === 'string' ? value : !!value),
  notify: (title, body, tab, opts) => call('desk:notify', {
    title: String(title || ''), body: String(body || ''), tab: tab ? String(tab) : 'notifications',
    actions: Array.isArray(opts?.actions) ? opts.actions.map(String) : [], ref: opts?.ref ? String(opts.ref) : null,
  }),
  setBadge: (n) => call('desk:badge', Number(n) || 0),
  retry: () => call('desk:retry'),
  checkUpdate: () => call('desk:update-check'),
  installUpdate: () => call('desk:update-install'),
  downloadUpdate: () => call('desk:update-download'),
  onGoto: (cb) => { ipcRenderer.on('desk:goto', (_e, tab) => cb(String(tab))); },
  onState: on('desk:state'),
  onFocus: on('desk:focus'),
  // Star Citizen
  game: () => call('desk:game'),
  legacySessions: () => call('desk:legacySessions'),
  onGame: on('desk:game'),
  launchGame: () => call('desk:launch-game'),
  ocrReward: () => call('desk:ocr'),
  // menu de l'icône, saisie rapide, overlay
  setTrayInfo: (info) => call('desk:tray-info', info),
  setQuickContext: (ctx) => call('desk:quick-context', ctx),
  onQuickSubmit: on('desk:quick-submit'),
  quickResult: (id, result) => call('desk:quick-result', Number(id), result),
  setOverlay: (data) => call('desk:overlay', data),
  openQuick: () => call('desk:quick-open'),
  show: (tab) => call('desk:show', String(tab || '')),
  setTitlebar: (o) => call('desk:titlebar', { height: Number(o?.height) || 0, color: String(o?.color || ''), symbolColor: String(o?.symbolColor || '') }),
  toggleOverlay: () => call('desk:overlay-toggle'),
  moveOverlay: () => call('desk:overlay-move'),
  onNotifAction: on('desk:notif-action'),
  // gains notés hors ligne
  offline: {
    add: (entry) => call('offline:add', entry),
    list: () => call('offline:list'),
    done: (qids) => call('offline:done', Array.isArray(qids) ? qids.map(String) : []),
  },
  onOffline: on('desk:offline'),
  gameLog: {
    find: () => call('log:find'),
    choose: () => call('log:choose'),
    stat: (p) => call('log:stat', String(p)),
    read: (p, start, end) => call('log:read', String(p), Number(start), Number(end)),
    showInFolder: (p) => call('log:show', String(p)),
  },
});
