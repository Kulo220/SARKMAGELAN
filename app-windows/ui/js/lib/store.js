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
  rental_requests: 'rentals', payrolls: 'payrolls', money_tips: 'tips', tip_votes: 'tipVotes', chat_messages: 'chat',
};
export const data = Object.fromEntries(Object.values(TABLES).map((k) => [k, signal([])]));
export const missing = signal({}); // tables absentes (base pas à jour)

export const me = computed(() => data.profiles.value.find((p) => p.id === user.value?.id) || {});
export const isOfficer = computed(() => ['officer', 'admin'].includes(me.value.role));
export const isAdmin = computed(() => me.value.role === 'admin');
export const pseudo = (id) => data.profiles.value.find((p) => p.id === id)?.pseudo ?? '???';
// page Profils : membre affiché (null = moi) ; edit = ouvrir directement « Modifier mon profil »
export const profileView = signal({ id: null, edit: false, focus: null });
export function openProfile(id = null, { edit = false, focus = null } = {}) {
  profileView.value = { id, edit, focus };
  route.value = 'profile';
}
export const unread = computed(() => data.notifications.value.filter((n) => !n.read_at && n.user_id === user.value?.id).length);
// chat : messages des autres arrivés depuis la dernière visite de la page Chat (mémorisée sur ce PC)
export const chatSeen = signal((() => { try { return localStorage.getItem('chat-seen') || ''; } catch { return ''; } })());
export function markChatSeen() {
  // heure de la base (pas celle du PC) : les messages en attente d'envoi ne comptent pas
  const last = data.chat.value.reduce((m, x) => (!x._pending && String(x.created_at) > m ? String(x.created_at) : m), '');
  if (last && last > chatSeen.value) {
    chatSeen.value = last;
    try { localStorage.setItem('chat-seen', last); } catch { /* indisponible */ }
  }
}
export const chatUnread = computed(() => {
  const since = Date.now() - 7 * 86400000;
  return data.chat.value.filter((x) => x.author_id !== user.value?.id && String(x.created_at) > chatSeen.value && new Date(x.created_at).getTime() >= since).length;
});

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
export function askAmount({ title, text = '', ok = 'Valider', max = null, slider = null, allowZero = false }) {
  return new Promise((resolve) => {
    const prev = modal.value;
    if (prev?.resolve) prev.resolve(false);
    // allowZero : un champ vide ou 0 renvoie 0 (ex. retirer un prix) ; Annuler renvoie toujours null
    modal.value = { amount: true, title, text, ok, max, slider, allowZero, resolve: (v) => resolve(v === 0 ? (allowZero ? 0 : null) : v || null) };
  });
}

/** demande un texte ; renvoie la chaîne saisie (vide permis si min = 0) ou null si on annule */
export function askText({ title, text = '', ok = 'Valider', label = 'Texte', value = '', placeholder = '', min = 1 }) {
  return new Promise((resolve) => {
    const prev = modal.value;
    if (prev?.resolve) prev.resolve(false);
    modal.value = { textAsk: true, title, text, ok, label, value, placeholder, min, resolve: (v) => resolve(typeof v === 'string' ? v : null) };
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
// ---------------------------------------------------------------- objectif pré-rempli (depuis Vaisseaux, Minage…)
export const goalDraft = signal(null); // { kind, ship, mode, ore, scu, sell, target, title }
export function openGoalDraft(d) {
  goalDraft.value = { ...d, seq: ++draftSeq };
  route.value = 'goals';
}
