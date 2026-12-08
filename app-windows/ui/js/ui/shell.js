// Cadre de la console : barre de commande, rail de navigation, palette (Ctrl+K),
// messages, fenêtres, bandeau hors ligne
import { useState, useEffect, useRef } from 'preact/hooks';
import { useSignal } from '@preact/signals';
import { html } from '../lib/html.js';
import {
  route, user, me, unread, toasts, modal, closeModal, ask, online, fresh, lastSync, syncError, isOfficer, homeTab, offlineSession,
} from '../lib/store.js';
import { signOut, loadAll, reconnect, canReconnect } from '../lib/db.js';
import { pendingOps, flushing } from '../lib/outbox.js';
import { bridge } from '../lib/bridge.js';
import { prefs, game, offlineCount, openQuick, toggleOverlay, launchGame } from '../lib/desk.js';
import { sync } from '../lib/logsync.js';
import { myPendingDonations, myPendingVotes, unansweredEvents } from '../lib/rules.js';
import { norm, keyLabel, store, fmt, parseAmount } from '../lib/util.js';
import { Icon, Grade } from './kit.js';
import { NAV, pageById } from '../pages/index.js';

const go = (id) => { route.value = id; };

// ---------------------------------------------------------------- barre de commande (fondue avec les boutons Windows)
function StatusPill() {
  const g = game.value;
  const s = sync.value;
  let text = '';
  let cls = '';
  if (g.running) { text = s.running && !s.waiting ? 'En jeu, synchro active' : 'En jeu'; cls = 'live'; }
  else if (s.running) text = s.waiting ? 'En attente du jeu' : 'Synchro du jeu active';
  if (!text) return null;
  return html`<button type="button" class=${`pill ${cls}`} onClick=${() => go('journal')} title="Ouvrir le journal de bord">${text}</button>`;
}
export function Bar({ title, onSearch }) {
  const p = prefs.value;
  const n = unread.value;
  return html`<header class="bar">
    <div class="bar-brand"><img src="assets/logo.svg" alt="" /><span>SARK MAGELAN</span></div>
    <span class="bar-sep" aria-hidden="true"></span>
    <h1 class="bar-title">${title}</h1>
    <span class="bar-fill"></span>
    <button type="button" class="bar-search" onClick=${onSearch} title="Aller à une page ou lancer une action (Ctrl+K)">
      <${Icon} name="search" size=${16} /><span>Aller à une page ou une action</span><kbd>Ctrl K</kbd>
    </button>
    ${bridge ? html`<div class="bar-actions">
      <button type="button" class="bar-ic" onClick=${openQuick} title=${`Noter un gain${p.quickKey ? ` (${keyLabel(p.quickKey)})` : ''}`}><${Icon} name="pencil" size=${18} /></button>
      <button type="button" class="bar-ic" onClick=${toggleOverlay} aria-pressed=${!!p.overlayVisible} title=${`Overlay en jeu${p.overlayKey ? ` (${keyLabel(p.overlayKey)})` : ''}`}><${Icon} name="layers" size=${18} /></button>
      <button type="button" class="bar-ic" onClick=${launchGame} title="Lancer Star Citizen"><${Icon} name="play" size=${18} /></button>
    </div>` : null}
    <${StatusPill} />
    ${p.update ? html`<button type="button" class="bar-update" onClick=${() => bridge.installUpdate()} title="La nouvelle version est téléchargée">Redémarrer pour la ${p.update}</button>` : null}
    <div class="bar-user">
      <button type="button" class="bar-ic" onClick=${() => go('notifications')} title=${n ? `${n} notification${n > 1 ? 's' : ''} non lue${n > 1 ? 's' : ''}` : 'Notifications'}>
        <${Icon} name="bell" size=${18} />${n ? html`<span class="badge">${n > 99 ? '99+' : n}</span>` : null}
      </button>
      <button type="button" class="bar-me" onClick=${() => go('settings')} title="Mon compte et l'appli">${me.value.pseudo || '…'}<${Grade} id=${user.value?.id} /></button>
      <button type="button" class="bar-ic" title="Se déconnecter" onClick=${async () => { if (await ask({ title: 'Se déconnecter ?', text: 'Il faudra entrer à nouveau ton pseudo et ton mot de passe.', ok: 'Se déconnecter' })) signOut(); }}><${Icon} name="power" size=${17} /></button>
    </div>
  </header>`;
}
/** barre réduite de l'écran de connexion (garde la place des boutons Windows) */
export const LoginBar = () => html`<header class="bar"><div class="bar-brand"><img src="assets/logo.svg" alt="" /><span>SARK MAGELAN</span></div><span class="bar-fill"></span></header>`;

// ---------------------------------------------------------------- rail de navigation
function badgeFor(id) {
  if (id === 'notifications') return unread.value;
  if (id === 'home') return myPendingDonations().length;
  if (id === 'goals') return myPendingVotes();
  if (id === 'sessions') return unansweredEvents();
  return 0;
}
function NavItem({ item, sub = false }) {
  const n = badgeFor(item.id);
  const on = route.value === item.id;
  return html`<button type="button" class=${`nav ${on ? 'on' : ''} ${sub ? 'sub' : ''}`} aria-current=${on ? 'page' : null} onClick=${() => go(item.id)} title=${item.label}>
    <span class="nav-ic"><${Icon} name=${item.icon} size=${sub ? 17 : 20} /></span>
    <span class="nav-l">${item.label}</span>
    ${item.soon ? html`<span class="nav-soon" title="Arrive dans une prochaine version de test">bientôt</span>` : null}
    ${n ? html`<span class="badge">${n > 99 ? '99+' : n}</span>` : null}
  </button>`;
}
export function Rail() {
  const [pinned, setPinned] = useState(() => store.raw('sark-rail-pinned') === '1');
  const [open, setOpen] = useState(() => store.get('sark-rail-groups', { orga: false, tools: false }));
  useEffect(() => { document.documentElement.classList.toggle('rail-pinned', pinned); store.setRaw('sark-rail-pinned', pinned ? '1' : '0'); }, [pinned]);
  const toggle = (g) => { const next = { ...open, [g]: !open[g] }; setOpen(next); store.set('sark-rail-groups', next); };
  const cur = route.value;
  return html`<nav class="rail" aria-label="Pages">
    <div class="rail-list">
      ${NAV.map((it) => {
        if (it.officer && !isOfficer.value) return null;
        if (!it.group) return html`<${NavItem} key=${it.id} item=${it} />`;
        const active = it.items.some((x) => x.id === cur);
        const isOpen = open[it.group] || active;
        return html`<div class=${`nav-group ${active ? 'active' : ''}`} key=${it.group}>
          <button type="button" class="nav" aria-expanded=${isOpen} onClick=${() => toggle(it.group)} title=${it.label}>
            <span class="nav-ic"><${Icon} name=${it.icon} /></span><span class="nav-l">${it.label}</span>
            <span class="nav-chev"><${Icon} name="chevron" size=${14} /></span>
          </button>
          ${isOpen ? html`<div class="nav-sub">${it.items.map((x) => html`<${NavItem} key=${x.id} item=${x} sub />`)}</div>` : null}
        </div>`;
      })}
    </div>
    <div class="rail-foot">
      <${NavItem} item=${pageById('settings')} />
      <button type="button" class="nav pin" aria-pressed=${pinned} onClick=${() => setPinned(!pinned)} title="Garder le menu ouvert">
        <span class="nav-ic"><${Icon} name="pin" /></span><span class="nav-l">Garder le menu ouvert</span>
      </button>
    </div>
  </nav>`;
}

// ---------------------------------------------------------------- palette de commandes (Ctrl+K)
function paletteItems() {
  const items = [];
  const add = (label, icon, kind, run, when = true) => { if (when) items.push({ label, icon, kind, run }); };
  for (const it of NAV.flatMap((x) => (x.group ? x.items : [x]))) {
    if (it.officer && !isOfficer.value) continue;
    add(it.title || it.label, it.icon, it.soon ? 'Page (bientôt)' : 'Page', () => go(it.id));
  }
  add('Mon appli et mon compte', 'monitor', 'Page', () => go('settings'));
  add('Noter un gain', 'pencil', 'Action', () => openQuick(), !!bridge);
  add('Noter un gain dans le formulaire', 'pencil', 'Action', () => { homeTab.value = 'form'; go('home'); setTimeout(() => document.getElementById('gf-amount')?.focus(), 80); });
  add('Afficher ou masquer l\'overlay', 'layers', 'Action', () => toggleOverlay(), !!bridge);
  add('Lancer Star Citizen', 'play', 'Action', () => launchGame(), !!bridge);
  add('Synchro du jeu', 'logbook', 'Action', () => go('journal'));
  add('Actualiser les données', 'reload', 'Action', () => loadAll().catch(() => {}));
  add('Rechercher une mise à jour de l\'appli', 'reload', 'Action', () => { go('settings'); }, !!bridge);
  return items;
}
export function Palette({ open, onClose }) {
  const q = useSignal('');
  const idx = useSignal(0);
  const input = useRef(null);
  const items = open ? paletteItems() : [];
  const list = q.value.trim() ? items.filter((x) => norm(x.label).includes(norm(q.value).trim())) : items;
  useEffect(() => { if (open) { q.value = ''; idx.value = 0; setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => { document.querySelector('.cp-list li.on')?.scrollIntoView({ block: 'nearest' }); });
  if (!open) return null;
  const run = (i) => { const it = list[i]; if (!it) return; onClose(); it.run(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); idx.value = Math.min(idx.value + 1, Math.max(0, list.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); idx.value = Math.max(idx.value - 1, 0); }
    if (e.key === 'Enter') { e.preventDefault(); run(idx.value); }
  };
  return html`<div class="cp" onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="cp-box" role="dialog" aria-modal="true" aria-label="Aller à une page ou lancer une action">
      <div class="cp-input"><${Icon} name="search" size=${18} />
        <input ref=${input} type="text" value=${q.value} placeholder="Aller à une page ou lancer une action" autocomplete="off" spellcheck=${false}
          aria-label="Rechercher" onInput=${(e) => { q.value = e.currentTarget.value; idx.value = 0; }} onKeyDown=${onKey} />
      </div>
      <ul class="cp-list" role="listbox">
        ${list.length ? list.map((x, i) => html`<li key=${x.label} role="option" class=${i === idx.value ? 'on' : ''} aria-selected=${i === idx.value}
            onMouseMove=${() => { idx.value = i; }} onClick=${() => run(i)}><${Icon} name=${x.icon} size=${18} /><span>${x.label}</span><span class="cp-kind">${x.kind}</span></li>`)
          : html`<li class="cp-empty">Rien ne correspond. Essaie « flotte », « minage » ou « noter ».</li>`}
      </ul>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- messages, fenêtres, bandeaux
export function Toasts() {
  return html`<div class="toasts" role="status" aria-live="polite">
    ${toasts.value.map((t) => html`<div key=${t.id} class=${`toast ${t.err ? 'err' : ''}`}>${t.msg}</div>`)}
  </div>`;
}
function AmountBody({ m, answer }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  const n = parseAmount(v);
  const submit = (e) => {
    e.preventDefault();
    if (!(n > 0)) { setErr('Montant invalide (ex : 250k, 1,5M)'); return; }
    if (m.max != null && n > m.max) { setErr(`Maximum : ${fmt(m.max)} aUEC`); return; }
    answer(n);
  };
  const top = m.slider || m.max || 0;
  return html`<form onSubmit=${submit}>
    ${m.text ? html`<p class="modal-text">${m.text}</p>` : null}
    <label class="f">Montant (aUEC)<input type="text" inputmode="decimal" data-autofocus placeholder="ex : 250k, 1,5M" value=${v} onInput=${(e) => { setV(e.currentTarget.value); setErr(''); }} /></label>
    ${top > 0 ? html`<input type="range" class="amount-range" min="0" max=${top} step=${Math.max(1, Math.round(top / 200))} value=${Math.min(top, n > 0 ? n : 0)}
      aria-label="Choisir le montant" onInput=${(e) => setV(fmt(Number(e.currentTarget.value)))} />
      <div class="amount-scale"><span>0</span><span>${fmt(top)} aUEC</span></div>` : null}
    ${err ? html`<p class="error">${err}</p>` : null}
    <div class="modal-actions"><button type="button" class="btn btn-ghost" onClick=${() => answer(null)}>Annuler</button><button type="submit" class="btn btn-primary">${m.ok}</button></div>
  </form>`;
}
export function ModalHost() {
  const m = modal.value;
  const box = useRef(null);
  useEffect(() => {
    if (!m) return undefined;
    const prev = document.activeElement;
    setTimeout(() => box.current?.querySelector('[data-autofocus], input, select, textarea, button.btn-primary, button')?.focus(), 0);
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); closeModal(); } };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [m]);
  if (!m) return null;
  const answer = (v) => { modal.value = null; m.resolve?.(v); };
  return html`<div class="modal" onMouseDown=${(e) => { if (e.target === e.currentTarget) closeModal(); }}>
    <div class=${`modal-box ${m.wide ? 'wide' : ''}`} ref=${box} role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <button type="button" class="modal-x" onClick=${closeModal} title="Fermer"><${Icon} name="close" size=${18} /></button>
      <h2 id="modal-title">${m.title}</h2>
      ${m.ask ? html`
        ${m.text ? html`<p class="modal-text">${m.text}</p>` : null}
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" onClick=${() => answer(false)}>${m.cancel}</button>
          <button type="button" class=${`btn ${m.danger ? 'btn-danger' : 'btn-primary'}`} onClick=${() => answer(true)}>${m.ok}</button>
        </div>` : m.amount ? html`<${AmountBody} m=${m} answer=${answer} />` : m.body()}
    </div>
  </div>`;
}
export function Banner() {
  const off = !online.value;
  const n = pendingOps.value.length;
  const t = lastSync.value ? new Date(lastSync.value).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const waiting = n ? ` ${n} action${n > 1 ? 's' : ''} en attente d'envoi.` : '';
  if (offlineSession.value) {
    return html`<div class="banner off"><${Icon} name="wifi" size=${18} />
      <span><strong>Mode hors ligne</strong> : données du ${t || '…'}. Tout ce que tu fais est gardé sur ce PC et envoyé dès que la connexion revient.${waiting}</span>
      ${!off ? html`<button type="button" class="btn btn-sm" onClick=${async () => { if (!(await reconnect()) && !canReconnect()) signOut(); }}>${canReconnect() ? 'Se reconnecter' : 'Se reconnecter (mot de passe)'}</button>` : null}</div>`;
  }
  if (off) {
    return html`<div class="banner off"><${Icon} name="wifi" size=${18} />
      <span>Pas de connexion${t ? ` : tu vois les données du ${t}` : ''}. Tout ce que tu fais est gardé sur ce PC et envoyé dès que la connexion revient.${waiting}</span></div>`;
  }
  if (n) return html`<div class="banner"><span>${flushing.value ? 'Envoi' : 'En attente d\'envoi'} de ${n} action${n > 1 ? 's' : ''} faite${n > 1 ? 's' : ''} hors ligne…</span></div>`;
  if (syncError.value && !fresh.value) {
    return html`<div class="banner off"><span>Base de l'orga injoignable${t ? ` : tu vois la copie du ${t}` : ''} (${syncError.value}). Tes actions sont gardées et envoyées dès qu'elle répond.</span>
      <button type="button" class="btn btn-sm" onClick=${() => loadAll().catch(() => {})}>Réessayer</button></div>`;
  }
  return null;
}
