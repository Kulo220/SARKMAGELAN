// Photo d'un vaisseau, partout dans l'appli : la photo enregistrée, sinon celle du catalogue UEX,
// sinon celle du Star Citizen Wiki (3 recherches à la fois, gardées sur le PC), sinon une fusée
import { useState, useEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { cachedShips, wikiImage } from '../lib/ships.js';
import { safeUrl, imgSrc } from '../lib/rules.js';
import { store } from '../lib/util.js';

const KEY = 'ship-wiki-photos-v2';
const photos = store.get(KEY, {});
const queue = [];
const waiting = new Map();
let active = 0;
let saveTimer = null;
export function wikiPhoto(name) {
  if (!name) return Promise.resolve('');
  if (name in photos) return Promise.resolve(photos[name]);
  if (!waiting.has(name)) waiting.set(name, new Promise((resolve) => { queue.push({ name, resolve }); pump(); }));
  return waiting.get(name);
}
function pump() {
  while (active < 3 && queue.length) {
    const { name, resolve } = queue.shift();
    active++;
    wikiImage(name).then((u) => {
      waiting.delete(name);
      if (u === null) { resolve(''); return; } // wiki injoignable : on réessaiera plus tard
      photos[name] = safeUrl(u);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => store.set(KEY, photos), 800);
      resolve(photos[name]);
    }).finally(() => { active--; pump(); });
  }
}
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
/** fiche du catalogue d'après l'id UEX ou le nom (complet ou court) */
function catalogEntry(shipId, name) {
  const list = cachedShips();
  if (!list) return null;
  if (shipId) { const s = list.find((x) => x.id === Number(shipId)); if (s) return s; }
  const n = norm(name);
  return n ? list.find((x) => norm(x.full) === n) || list.find((x) => norm(x.name) === n) || null : null;
}
/** url : photo enregistrée · shipId / name : pour retrouver le vaisseau · empty : à afficher sans photo */
export function ShipPic({ url, shipId = null, name = '', empty = null }) {
  const entry = catalogEntry(shipId, name);
  const direct = [...new Set([safeUrl(url), safeUrl(entry?.photo)].filter(Boolean))];
  // nom pour le wiki : le nom court du catalogue, sinon le nom sans le fabricant devant
  const wikiName = entry?.name || String(name || '').replace(/^(Aegis|Anvil|Argo|Banu|Crusader|Drake|Esperia|Gatac|Greycat|Kruger|MISC|Mirai|Origin|RSI|Roberts Space Industries|Tumbril|Aopoa|Consolidated Outland|C\.O\.|Musashi Industrial|Vanduul)\s+/i, '');
  const [i, setI] = useState(0); // étape : 0..direct.length-1 = photos directes, puis le wiki
  const [wiki, setWiki] = useState(() => photos[wikiName] || '');
  const key = `${url}|${shipId}|${name}`;
  useEffect(() => { setI(0); setWiki(photos[wikiName] || ''); }, [key]);
  const onWiki = i >= direct.length;
  useEffect(() => {
    if (!onWiki || wiki || !wikiName || !navigator.onLine || wikiName in photos) return undefined;
    let alive = true;
    wikiPhoto(wikiName).then((u) => { if (alive && u) setWiki(u); });
    return () => { alive = false; };
  }, [onWiki, wikiName, wiki]);
  const src = onWiki ? (wiki && i === direct.length ? wiki : '') : direct[i];
  return src ? html`<img src=${imgSrc(src)} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${() => setI(i + 1)} />` : (empty || html`<span class="sh-rocket">🚀</span>`);
}
