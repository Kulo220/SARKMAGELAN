// Petits outils partagés : nombres, dates, montants, secteurs d'activité
const nf = new Intl.NumberFormat('fr-FR');
export const fmt = (n) => nf.format(Math.round(n || 0));
export const fmtShort = (n) => (n >= 1e9 ? `${(n / 1e9).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Md`
  : n >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
  : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(Math.round(n || 0)));
export const fmtPct = (p) => `${(p >= 100 ? Math.floor(p) : Math.round(p * 10) / 10).toLocaleString('fr-FR')} %`;
export const localDate = (d = new Date()) => d.toLocaleDateString('sv-SE'); // AAAA-MM-JJ, heure locale
export const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDate(d); };
export const prettyDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
export const nowHHMM = () => new Date().toTimeString().slice(0, 5);
export const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "250k" -> 250000, "1,5M" -> 1500000, "34 398 000" -> 34398000 */
export function parseAmount(str) {
  const s = String(str ?? '').toLowerCase().replace(/[\s  ]/g, '').replace(/auec|uec|¤/g, '').replace(',', '.');
  const m = s.match(/^(\d+(?:\.\d+)?)(k|m|b)?$/);
  if (!m) return NaN;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

export function minutesBetween(start, end) {
  if (!start || !end) return null;
  const [h1, m1] = start.split(':').map(Number);
  const [h2, m2] = end.split(':').map(Number);
  let d = (h2 * 60 + m2) - (h1 * 60 + m1);
  if (d <= 0) d += 24 * 60;
  return d;
}
export const fmtDuration = (min) => {
  if (min == null) return '';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
};
export function timeAgo(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'à l\'instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (s < 172800) return `hier à ${hm}`;
  return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} à ${hm}`;
}
export const durMs = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
export const durMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
export const dateTime = (iso) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const keyLabel = (k) => (k ? k.replace('Control', 'Ctrl').split('+').join(' + ') : 'Désactivé');
export const hms = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
export const isNetErr = (e) => !navigator.onLine || /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_network/i.test(String(e?.message || e || ''));

// ---------------------------------------------------------------- secteurs et grades (mêmes valeurs que le site)
export const SPECIALTIES = [
  { id: 'Salvage', label: 'Salvage', icon: '♻', color: '#3ddc97' },
  { id: 'Minage', label: 'Minage', icon: '⛏', color: '#39c6ff' },
  { id: 'Cargo / Commerce', label: 'Cargo', icon: '📦', color: '#ffb547' },
  { id: 'Primes', label: 'Chasse de primes', icon: '⚔', color: '#ff5d6c' },
  { id: 'Missions', label: 'Missions', icon: '📜', color: '#b98cff' },
  { id: 'Récupération / Loot', label: 'Récupération', icon: '🧰', color: '#c9d6e3' },
];
export const ACTIVITIES = [...SPECIALTIES.map((s) => s.id), 'Autre'];
export const LEVELS = [
  { n: 1, name: 'Recrue', min: 0 },
  { n: 2, name: 'Apprenti', min: 1e6 },
  { n: 3, name: 'Opérateur', min: 5e6 },
  { n: 4, name: 'Confirmé', min: 15e6 },
  { n: 5, name: 'Expert', min: 40e6 },
  { n: 6, name: 'Vétéran', min: 100e6 },
  { n: 7, name: 'Maître', min: 250e6 },
  { n: 8, name: 'Légende', min: 500e6 },
];
export const specById = (id) => SPECIALTIES.find((x) => x.id === id);
export function levelFor(amount) {
  let i = LEVELS.length - 1;
  while (i > 0 && amount < LEVELS[i].min) i--;
  const cur = LEVELS[i];
  const next = LEVELS[i + 1] || null;
  const pct = next ? Math.min(100, ((amount - cur.min) / (next.min - cur.min)) * 100) : 100;
  return { ...cur, next, pct, amount };
}

/** lecture / écriture sûres du stockage local */
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* plein ou indisponible */ } },
  raw(k, d = '') { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  setRaw(k, v) { try { localStorage.setItem(k, v); } catch { /* indisponible */ } },
};
