'use strict';
// =====================================================================
//  Star Citizen : le jeu tourne-t-il ? + lancement du RSI Launcher
// =====================================================================
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const IS_WIN = process.platform === 'win32';

/**
 * Vrai si StarCitizen.exe tourne. En développement, SARK_FAKE_GAME = chemin d'un
 * fichier témoin : le « jeu » tourne tant que ce fichier existe.
 */
function isGameRunning(devFlag) {
  if (devFlag) return Promise.resolve(fs.existsSync(devFlag));
  if (!IS_WIN) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', 'IMAGENAME eq StarCitizen.exe', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 8000 },
      (err, out) => resolve(!err && /starcitizen\.exe/i.test(String(out))));
  });
}

/** Surveille le jeu toutes les `everyMs` ms et appelle onChange(running, since) à chaque changement */
function watchGame({ everyMs = 10000, devFlag, onChange }) {
  const state = { running: false, since: null };
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const running = await isGameRunning(devFlag);
      if (running !== state.running) {
        state.running = running;
        state.since = running ? Date.now() : null;
        onChange(state.running, state.since);
      }
    } finally { busy = false; }
  };
  tick();
  const timer = setInterval(tick, everyMs);
  return { state, stop: () => clearInterval(timer), tick };
}

async function exists(p) {
  try { return (await fsp.stat(p)).isFile(); } catch { return false; }
}

/** Cherche « RSI Launcher.exe » aux emplacements habituels (tous les disques) */
async function findLauncher(extra = []) {
  const list = [...extra];
  if (IS_WIN) {
    if (process.env.LOCALAPPDATA) list.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'rsi-launcher', 'RSI Launcher.exe'));
    for (const l of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      list.push(
        `${l}:\\Program Files\\Roberts Space Industries\\RSI Launcher\\RSI Launcher.exe`,
        `${l}:\\Roberts Space Industries\\RSI Launcher\\RSI Launcher.exe`,
        `${l}:\\Games\\Roberts Space Industries\\RSI Launcher\\RSI Launcher.exe`,
        `${l}:\\Jeux\\Roberts Space Industries\\RSI Launcher\\RSI Launcher.exe`,
      );
    }
  }
  for (const p of list) if (p && await exists(p)) return p; // eslint-disable-line no-await-in-loop
  return null;
}

module.exports = { isGameRunning, watchGame, findLauncher };
