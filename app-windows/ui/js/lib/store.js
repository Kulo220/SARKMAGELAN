// État partagé de la console (signaux : l'affichage suit tout seul les changements)
import { signal, computed } from '@preact/signals';

export const user = signal(null); // utilisateur Supabase connecté
export const authReady = signal(false); // la session a été vérifiée au démarrage
export const loaded = signal(false); // premières données reçues
export const online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
export const route = signal('bridge');
// thème de la console : « sombre » (verre bleu nuit) ou « clair » (verre sable)
export const theme = signal((() => { try { return localStorage.getItem('sark-theme') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } })());
export function setTheme(t) {
  theme.value = t === 'light' ? 'light' : 'dark';
  try { localStorage.setItem('sark-theme', theme.value); } catch { /* indisponible */ }
}
export const lastSync = signal(0); // dernier chargement complet réussi (ms)
export const fresh = signal(false); // données reçues du réseau depuis le lancement (sinon : copie locale)
export const syncError = signal('');
export const offlineSession = signal(false); // connecté sans la base (mot de passe vérifié sur ce PC)
export const live = signal(false); // vraie session avec la base (les envois sont possibles)

/** une table de la base = un signal contenant un tableau (remplacé à chaque changement) */
export const TABLES = {
  profiles: 'profiles', goals: 'goals', gains: 'gains', fleet: 'fleet', goal_contributions: 'contribs',
  events: 'events', event_rsvps: 'rsvps', seasons: 'seasons', activity: 'activity', treasury: 'treasury',
  allocations: 'allocations', allocation_votes: 'allocVotes', notifications: 'notifications',
  rental_requests: 'rentals', payrolls: 'payrolls', money_tips: 'tips', tip_votes: 'tipVotes',
};
export const data = Object.fromEntries(Object.values(TABLES).map((k) => [k, signal([])]));
export const missing = signal({}); // tables absentes (base pas à jour)

export const me = computed(() => data.profiles.value.find((p) => p.id === user.value?.id) || {});
export const isOfficer = computed(() => ['officer', 'admin'].includes(me.value.role));
export const isAdmin = computed(() => me.value.role === 'admin');
export const pseudo = (id) => data.profiles.value.find((p) => p.id === id)?.pseudo ?? '???';
export const unread = computed(() => data.notifications.value.filter((n) => !n.read_at && n.user_id === user.value?.id).length);

// ---------------------------------------------------------------- messages éphémères
export const toasts = signal([]);
let toastId = 0;
export function toast(msg, isError = false) {
  const id = ++toastId;
  toasts.value = [...toasts.value.slice(-3), { id, msg, err: !!isError }];
  setTimeout(() => { toasts.value = toasts.value.filter((t) => t.id !== id); }, isError ? 6000 : 3800);
}

// ---------------------------------------------------------------- fenêtres (modales)
export const modal = signal(null); // { title, body: () => vnode, wide } ou { ask: true, … }
export const openModal = (m) => { modal.value = m; };
export const closeModal = () => {
  const m = modal.value;
  modal.value = null;
  if (m?.resolve) m.resolve(false);
};
/** question oui / non dans une fenêtre de la console ; renvoie une promesse (true = oui) */
export function ask({ title, text = '', ok = 'Valider', cancel = 'Annuler', danger = false }) {
  return new Promise((resolve) => {
    const prev = modal.value;
    if (prev?.resolve) prev.resolve(false);
    modal.value = { ask: true, title, text, ok, cancel, danger, resolve };
  });
}

/** demande un montant (aUEC) ; renvoie le nombre ou null. max = plafond, slider = curseur jusqu'à cette valeur */
export function askAmount({ title, text = '', ok = 'Valider', max = null, slider = null }) {
  return new Promise((resolve) => {
    const prev = modal.value;
    if (prev?.resolve) prev.resolve(false);
    modal.value = { amount: true, title, text, ok, max, slider, resolve: (v) => resolve(v || null) };
  });
}

// ---------------------------------------------------------------- formulaire de gain pré-rempli (mission terminée, run…)
export const gainDraft = signal(null); // { task, activity, note, missions, date, start, end, amount, seq }
let draftSeq = 0;
// onglet de l'accueil : vue d'ensemble, classement, formulaire
export const homeTab = signal((() => { try { return localStorage.getItem('home-tab') || 'overview'; } catch { return 'overview'; } })());
export function prefillGain(d) {
  gainDraft.value = { ...d, seq: ++draftSeq };
  homeTab.value = 'form';
  route.value = 'home';
}
