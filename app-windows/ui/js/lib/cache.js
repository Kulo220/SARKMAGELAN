// Copie locale des données (IndexedDB) : la console s'ouvre tout de suite, même sans réseau.
// Une copie par compte, effacée à la déconnexion.
const NAME = 'sark-console';
let dbp = null;
function open() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('snap');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
export async function readSnapshot(uid) {
  try {
    const db = await open();
    return await new Promise((res) => {
      const q = db.transaction('snap').objectStore('snap').get(uid);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => res(null);
    });
  } catch { return null; }
}
export async function writeSnapshot(uid, snap) {
  try {
    const db = await open();
    await new Promise((res, rej) => {
      const tx = db.transaction('snap', 'readwrite');
      tx.objectStore('snap').put(snap, uid);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  } catch (e) { console.warn('copie locale', e); }
}
export async function clearSnapshots() {
  try {
    const db = await open();
    await new Promise((res) => { const tx = db.transaction('snap', 'readwrite'); tx.objectStore('snap').clear(); tx.oncomplete = res; tx.onerror = res; });
  } catch { /* rien à effacer */ }
}
