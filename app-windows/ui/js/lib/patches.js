// Patch notes de Star Citizen (comm-links RSI recopiés par l'API du Star Citizen Wiki), comme sur le site :
// la liste se charge page par page, et l'appli prévient quand une nouvelle mise à jour sort
import { signal, effect } from '@preact/signals';
import { user, toast } from './store.js';

const API = 'https://api.star-citizen.wiki/api/comm-links';
const SEEN_KEY = 'sark-patch-seen';
export const short = (t) => String(t || '').replace(/^Star Citizen\s+/i, '');
const isPatch = (x) => /^Star Citizen Alpha\s+\d/i.test(x.title || '');
const seen = () => { try { return localStorage.getItem(SEEN_KEY); } catch { return null; } };
const setSeen = (id) => { try { localStorage.setItem(SEEN_KEY, String(id)); } catch { /* indisponible */ } };

/** liste chargée (la plus récente en premier), page courante, dernière page */
export const patches = signal({ list: [], page: 0, last: 1, loading: false, error: '' });
/** une mise à jour pas encore vue : pastille sur « Patch notes » */
export const patchNew = signal(false);

async function fetchPage(n) {
  const url = `${API}?${new URLSearchParams({ 'filter[title]': 'Star Citizen Alpha', 'page[size]': '10', 'page[number]': String(n) })}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
/** les mêmes notes existent parfois en double (canal Patch-Notes et Transmission) : une seule version */
function merge(list, items) {
  const out = list.slice();
  for (const x of items.filter(isPatch)) {
    const i = out.findIndex((y) => y.title === x.title);
    if (i < 0) out.push(x); else if (/Patch-Notes/i.test(x.rsi_url || '')) out[i] = x;
  }
  return out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}
export async function loadMorePatches(reset = false) {
  const p = reset ? { list: [], page: 0, last: 1, loading: false, error: '' } : patches.value;
  if (p.loading || p.page >= p.last) return;
  patches.value = { ...p, loading: true, error: '' };
  try {
    const j = await fetchPage(p.page + 1);
    const page = j.meta?.current_page || p.page + 1;
    patches.value = { list: merge(p.list, j.data || []), page, last: j.meta?.last_page || page, loading: false, error: '' };
  } catch (e) {
    patches.value = { ...p, loading: false, error: e.message || String(e) };
  }
}
/** la page Patch notes est ouverte : la dernière mise à jour est vue */
export function markPatchesSeen() {
  const top = patches.value.list[0];
  if (!top) return;
  setSeen(top.id);
  patchNew.value = false;
}
async function checkNew() {
  try {
    const j = await fetchPage(1);
    const latest = (j.data || []).filter(isPatch).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    if (!latest) return;
    const s = seen();
    if (!s) { setSeen(latest.id); return; } // première fois : rien à signaler
    if (String(latest.id) !== s && Number(latest.id) > Number(s)) {
      patchNew.value = true;
      toast(`🆕 Nouvelle mise à jour : ${short(latest.title)} (page Patch notes)`);
    }
  } catch { /* hors ligne : on réessaiera */ }
}
// vérifie peu après la connexion, puis toutes les 6 h
let timer = null;
effect(() => {
  if (user.value && !timer) {
    timer = setTimeout(function tick() { checkNew(); timer = setTimeout(tick, 6 * 3600 * 1000); }, 4000);
  }
  if (!user.value && timer) { clearTimeout(timer); timer = null; }
});
