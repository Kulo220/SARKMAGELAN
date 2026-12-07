'use strict';
// =====================================================================
//  EXPÉRIMENTAL : lire à l'écran le montant d'une récompense de mission.
//  Capture de l'écran principal juste après « Contract Complete », lecture
//  du texte (Tesseract, hors ligne), recherche d'un montant en aUEC.
//  Les captures restent en mémoire : rien n'est enregistré ni envoyé.
// =====================================================================
const path = require('node:path');
const { desktopCapturer, screen, nativeImage } = require('electron');

let worker = null;
let workerReady = null;
let idleTimer = null;
let chain = Promise.resolve();
let queued = 0;

async function getWorker(cacheDir) {
  if (worker) return worker;
  if (!workerReady) {
    workerReady = (async () => {
      const Tesseract = require('tesseract.js');
      const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
      const w = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
        langPath, gzip: true, cachePath: cacheDir, cacheMethod: 'none', logger: () => {}, errorHandler: () => {},
      });
      await w.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT });
      worker = w;
      return w;
    })().catch((e) => { workerReady = null; throw e; });
  }
  return workerReady;
}
function scheduleIdle() {
  clearTimeout(idleTimer);
  // la lecture prend ~100 Mo de mémoire : on la libère après 5 min sans mission
  idleTimer = setTimeout(async () => {
    const w = worker;
    worker = null; workerReady = null;
    try { await w?.terminate(); } catch { /* déjà arrêté */ }
  }, 5 * 60000);
}

async function captureScreen(devImage) {
  if (devImage) return nativeImage.createFromPath(devImage);
  const d = screen.getPrimaryDisplay();
  const width = Math.round(d.size.width * d.scaleFactor);
  const height = Math.round(d.size.height * d.scaleFactor);
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } });
  const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
  return src?.thumbnail || null;
}

/** Garde le haut de l'écran (bandeaux et notifications) et prépare l'image pour la lecture */
function prepare(img, mode) {
  const size = img.getSize();
  let im = img.crop({ x: 0, y: 0, width: size.width, height: Math.round(size.height * 0.62) });
  if (size.width > 2200) im = im.resize({ width: 1920, quality: 'best' });
  if (mode === 'raw') return im.toPNG();
  const { width, height } = im.getSize();
  const bmp = im.toBitmap(); // BGRA
  const out = Buffer.alloc(bmp.length);
  for (let i = 0; i < bmp.length; i += 4) {
    const l = 0.114 * bmp[i] + 0.587 * bmp[i + 1] + 0.299 * bmp[i + 2];
    // texte clair du HUD sur fond sombre -> texte noir sur fond blanc
    const v = l > 150 ? 0 : 255;
    out[i] = v; out[i + 1] = v; out[i + 2] = v; out[i + 3] = 255;
  }
  return nativeImage.createFromBitmap(out, { width, height }).toPNG();
}

const KEYWORDS = /reward|r[ée]compense|received|re[çc]u|paid|pay[ée]|payment|paiement|funds|transfer|bonus|contract|contrat|mission|complete|termin/i;
/** Meilleur montant trouvé dans le texte lu (ou null) */
function findReward(text) {
  let best = null;
  for (const raw of String(text || '').split(/\n+/)) {
    const line = raw.replace(/[|]/g, ' ');
    const kw = KEYWORDS.test(line);
    for (const m of line.matchAll(/(\+)?\s*(?:¤|a?UEC)?\s*(\d{1,3}(?:[ ,.  ]\d{3})+|\d{3,8})(?![\d:])\s*(a?UEC|¤)?/gi)) {
      const n = Number(m[2].replace(/[ ,.  ]/g, ''));
      if (!(n >= 100 && n <= 50e6)) continue;
      const currency = /a?uec|¤/i.test(m[0]);
      const score = (currency ? 3 : 0) + (kw ? 2 : 0) + (m[1] ? 1 : 0);
      if (score < 2) continue;
      if (!best || score > best.score || (score === best.score && n > best.amount)) best = { amount: n, score, line: line.trim().slice(0, 90) };
    }
  }
  return best;
}

async function readOnce(cacheDir, devImage) {
  const img = await captureScreen(devImage);
  if (!img || img.isEmpty()) return null;
  const w = await getWorker(cacheDir);
  for (const mode of ['contrast', 'raw']) {
    const { data } = await w.recognize(prepare(img, mode)); // eslint-disable-line no-await-in-loop
    const hit = findReward(data?.text);
    if (hit) return { ...hit, mode };
  }
  return null;
}

/**
 * Cherche le montant de la récompense à l'écran : 2 captures à ~2 s d'intervalle.
 * Une seule lecture à la fois ; les demandes en trop sont ignorées.
 */
function readReward({ cacheDir, devImage, delays = [400, 2200] }) {
  if (queued >= 2) return Promise.resolve({ ok: false, error: 'occupé' });
  queued += 1;
  const run = chain.then(async () => {
    try {
      for (const d of delays) {
        await new Promise((r) => setTimeout(r, d)); // eslint-disable-line no-await-in-loop
        const hit = await readOnce(cacheDir, devImage); // eslint-disable-line no-await-in-loop
        if (hit) return { ok: true, ...hit };
      }
      return { ok: false, error: 'aucun montant lu' };
    } catch (e) {
      return { ok: false, error: e.message };
    } finally {
      queued -= 1;
      scheduleIdle();
    }
  });
  chain = run.catch(() => {});
  return run;
}

module.exports = { readReward, findReward };
