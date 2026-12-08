// Cadre de la console : barre de commande, rail de navigation, palette (Ctrl+K),
// messages, fenêtres, bandeau hors ligne
import { useState, useEffect, useRef } from 'preact/hooks';
import { useSignal } from '@preact/signals';
import { html } from '../lib/html.js';
import {
  route, user, me, unread, chatUnread, toasts, modal, closeModal, ask, online, fresh, lastSync, syncError, isOfficer, homeTab, offlineSession, theme, setTheme,
} from '../lib/store.js';
import { patchNew } from '../lib/patches.js';
import { signOut, loadAll, reconnect, canReconnect } from '../lib/db.js';
import { pendingOps, flushing } from '../lib/outbox.js';
import { bridge } from '../lib/bridge.js';
import { prefs, game, offlineCount, openQuick, toggleOverlay, launchGame } from '../lib/desk.js';
import { sync } from '../lib/logsync.js';
import { myPendingDonations, myPendingVotes, unansweredEvents, mainGrade } from '../lib/rules.js';
import { norm, keyLabel, store, fmt, parseAmount } from '../lib/util.js';
import { Icon } from './kit.js';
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
export function Bar({ title }) {
  const p = prefs.value;
  const n = unread.value;
  const c = route.value === 'chat' ? 0 : chatUnread.value;
  return html`<header class="bar">
    <div class="bar-brand"><img src="assets/logo.svg" alt="" /><span>SARK MAGELAN</span></div>
    <span class="bar-sep" aria-hidden="true"></span>
    <h1 class="bar-title">${title}</h1>
    <span class="bar-fill"></span>
    ${bridge ? html`<div class="bar-actions">
      <button type="button" class="bar-ic" onClick=${openQuick} title=${`Noter un gain${p.quickKey ? ` (${keyLabel(p.quickKey)})` : ''}`}><${Icon} name="pencil" size=${18} /></button>
      <button type="button" class="bar-ic" onClick=${toggleOverlay} aria-pressed=${!!p.overlayVisible} title=${`Overlay en jeu${p.overlayKey ? ` (${keyLabel(p.overlayKey)})` : ''}`}><${Icon} name="layers" size=${18} /></button>
      <button type="button" class="bar-ic" onClick=${launchGame} title="Lancer Star Citizen"><${Icon} name="play" size=${18} /></button>
    </div>` : null}
    <${StatusPill} />
    ${p.update ? html`<button type="button" class="bar-update" onClick=${() => bridge.installUpdate()} title="La nouvelle version est téléchargée">Redémarrer pour la ${p.update}</button>` : null}
    <div class="bar-user">
      <button type="button" class="bar-ic" onClick=${() => go('chat')} title=${c ? `Chat de l'orga : ${c} nouveau${c > 1 ? 'x' : ''} message${c > 1 ? 's' : ''}` : 'Chat de l\'orga'}>
        <${Icon} name="chat" size=${18} />${c ? html`<span class="badge">${c > 99 ? '99+' : c}</span>` : null}
      </button>
      <button type="button" class="bar-ic" onClick=${() => go('notifications')} title=${n ? `${n} notification${n > 1 ? 's' : ''} non lue${n > 1 ? 's' : ''}` : 'Notifications'}>
        <${Icon} name="bell" size=${18} />${n ? html`<span class="badge">${n > 99 ? '99+' : n}</span>` : null}
      </button>
    </div>
  </header>`;
}
/** barre réduite de l'écran de connexion (garde la place des boutons Windows) */
export const LoginBar = () => html`<header class="bar"><div class="bar-brand"><img src="assets/logo.svg" alt="" /><span>SARK MAGELAN</span></div><span class="bar-fill"></span></header>`;

// ---------------------------------------------------------------- menu latéral : panneau de verre repliable,
// sous-menus flottants, repère rouge sur l'élément survolé, thème clair / sombre, carte du profil
function badgeFor(id) {
  if (id === 'notifications') return unread.value;
  if (id === 'home') return myPendingDonations().length;
  if (id === 'goals') return myPendingVotes();
  if (id === 'sessions') return unansweredEvents();
  if (id === 'chat') return route.value === 'chat' ? 0 : chatUnread.value;
  if (id === 'patchnotes') return patchNew.value && route.value !== 'patchnotes' ? 1 : 0;
  return 0;
}
const GROUP_TONE = { orga: 'green', tools: 'blue' };
const SB_NARROW = 820;
const ROLE = { admin: 'Admin', officer: 'Officier' };
export function Rail({ onSearch }) {
  const [pref, setPref] = useState(() => store.raw('sark-sb-open', '1') !== '0');
  // fenêtre étroite : le menu se replie tout seul pour laisser la place aux pages (le choix de l'utilisateur est gardé)
  const [narrow, setNarrow] = useState(() => window.innerWidth < SB_NARROW);
  const open = pref && !narrow;
  const [fly, setFly] = useState(null); // { kind: 'tip' | 'group', top, label, n, group }
  const [mark, setMark] = useState(null); // position du repère rouge
  const sbRef = useRef(null);
  const timer = useRef(0);
  const cur = route.value;
  useEffect(() => { document.documentElement.classList.toggle('sb-closed', !open); setFly(null); }, [open]);
  useEffect(() => { store.setRaw('sark-sb-open', pref ? '1' : '0'); }, [pref]);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < SB_NARROW);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const posOf = (el) => {
    const r = el.getBoundingClientRect();
    const s = sbRef.current.getBoundingClientRect();
    return { top: r.top - s.top, h: r.height, max: s.height };
  };
  const markActive = () => {
    const el = sbRef.current?.querySelector('.sb-item.on');
    if (!el) { setMark(null); return; }
    const p = posOf(el);
    setMark(p.top + p.h / 2);
  };
  useEffect(() => { const t = setTimeout(markActive, 30); return () => clearTimeout(t); }, [cur, open]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && fly) { setFly(null); markActive(); } };
    window.addEventListener('resize', markActive);
    document.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('resize', markActive); document.removeEventListener('keydown', onKey); };
  });
  const hold = () => clearTimeout(timer.current);
  const leave = () => { clearTimeout(timer.current); timer.current = setTimeout(() => { setFly(null); markActive(); }, 200); };
  const show = (e, label, n = 0, group = null) => {
    hold();
    const p = posOf(e.currentTarget);
    setMark(p.top + p.h / 2);
    if (group) {
      const h = 52 + group.items.length * 38;
      setFly({ kind: 'group', group, top: Math.max(8, Math.min(p.top - 8, p.max - h - 8)) });
    } else if (!open) setFly({ kind: 'tip', label, n, top: p.top + p.h / 2 });
    else setFly(null);
  };
  const pick = (id) => { setFly(null); go(id); };
  // fonction (pas un composant) : les boutons ne sont pas recréés à chaque survol
  const item = (it) => {
    const n = badgeFor(it.id);
    const on = cur === it.id;
    return html`<button type="button" key=${it.id} class=${`sb-item ${on ? 'on' : ''}`} aria-current=${on ? 'page' : null} title=${it.label}
      onMouseEnter=${(e) => show(e, it.title || it.label, n)} onMouseLeave=${leave} onFocus=${(e) => show(e, it.title || it.label, n)} onBlur=${leave} onClick=${() => pick(it.id)}>
      <span class="sb-ic"><${Icon} name=${it.icon} size=${18} /></span><span class="sb-l">${it.label}</span>
      ${n ? html`<span class="badge">${n > 99 ? '99+' : n}</span>` : null}
    </button>`;
  };
  const main = NAV.filter((x) => !x.group && !x.officer);
  const groups = NAV.filter((x) => x.group);
  const extra = [pageById('settings'), ...NAV.filter((x) => x.officer && isOfficer.value)];
  const p = me.value;
  const g = mainGrade(user.value?.id);
  const isLight = theme.value === 'light';
  return html`<nav class="rail sb" ref=${sbRef} aria-label="Pages">
    <div class="sb-head">
      <span class="sb-logo"><img src="assets/logo.svg" alt="" /></span>
      <span class="sb-name">SARK MAGELAN</span>
      <button type="button" class="sb-toggle" hidden=${narrow} aria-expanded=${open} title=${open ? 'Replier le menu' : 'Déplier le menu'} onClick=${() => setPref(!open)}>
        <${Icon} name="chevron" size=${14} class=${open ? 'flip' : ''} />
      </button>
    </div>
    <button type="button" class="sb-search" onClick=${onSearch} onMouseEnter=${(e) => show(e, 'Rechercher · Ctrl K')} onMouseLeave=${leave} title="Aller à une page ou une action (Ctrl+K)">
      <${Icon} name="search" size=${16} /><span class="sb-l">Rechercher…</span><kbd class="sb-l">Ctrl K</kbd>
    </button>
    <div class="sb-scroll" onScroll=${() => { setFly(null); markActive(); }}>
      <p class="sb-label">Menu</p>
      ${main.map(item)}
      <hr class="sb-sep" />
      ${extra.map(item)}
      <p class="sb-label">Groupes</p>
      ${groups.map((gr) => {
        const active = gr.items.some((x) => x.id === cur);
        const isOpen = fly?.kind === 'group' && fly.group.group === gr.group;
        const gn = gr.items.reduce((s, x) => s + badgeFor(x.id), 0);
        return html`<button type="button" key=${gr.group} class=${`sb-item sb-group ${active ? 'on' : ''} ${isOpen ? 'hover' : ''}`} aria-haspopup="menu" aria-expanded=${isOpen} title=${gr.label}
          onMouseEnter=${(e) => show(e, gr.label, 0, gr)} onMouseLeave=${leave}
          onClick=${(e) => (isOpen ? setFly(null) : show(e, gr.label, 0, gr))}>
          <span class=${`sb-ic sb-tone ${GROUP_TONE[gr.group] || ''}`}><${Icon} name=${gr.icon} size=${14} /></span><span class="sb-l">${gr.label}</span>
          ${gn ? html`<span class="badge">${gn > 99 ? '99+' : gn}</span>` : null}
          <span class="sb-chev sb-l"><${Icon} name="chevron" size=${14} /></span>
        </button>`;
      })}
    </div>
    <div class="sb-foot">
      ${open ? html`<div class="sb-theme" role="group" aria-label="Thème">
          <button type="button" class=${isLight ? 'on' : ''} aria-pressed=${isLight} onClick=${() => setTheme('light')}><${Icon} name="sun" size=${15} /> Clair</button>
          <button type="button" class=${!isLight ? 'on' : ''} aria-pressed=${!isLight} onClick=${() => setTheme('dark')}><${Icon} name="moon" size=${15} /> Sombre</button>
        </div>`
        : html`<button type="button" class="sb-item" title=${isLight ? 'Passer au thème sombre' : 'Passer au thème clair'}
            onMouseEnter=${(e) => show(e, isLight ? 'Thème sombre' : 'Thème clair')} onMouseLeave=${leave} onClick=${() => setTheme(isLight ? 'dark' : 'light')}>
            <span class="sb-ic"><${Icon} name=${isLight ? 'moon' : 'sun'} size=${18} /></span></button>`}
      <div class="sb-profile">
        <button type="button" class="sb-me" onClick=${() => go('settings')} title="Mon compte et l'appli"
          onMouseEnter=${(e) => show(e, p.pseudo || 'Mon compte')} onMouseLeave=${leave}>
          <span class="sb-avatar">${String(p.pseudo || '?').slice(0, 2).toUpperCase()}</span>
          <span class="sb-who sb-l"><strong>${p.pseudo || '…'}</strong><small>${[ROLE[p.role], g ? `${g.spec.icon} ${g.name}` : 'Membre'].filter(Boolean).join(' · ')}</small></span>
        </button>
        <button type="button" class="sb-logout sb-l" title="Se déconnecter" onClick=${async () => { if (await ask({ title: 'Se déconnecter ?', text: 'Il faudra entrer à nouveau ton pseudo et ton mot de passe.', ok: 'Se déconnecter' })) signOut(); }}><${Icon} name="logout" size=${17} /></button>
      </div>
    </div>
    ${mark != null ? html`<span class="sb-mark" style=${`top:${mark - 11}px`} aria-hidden="true"></span>` : null}
    ${fly?.kind === 'tip' ? html`<div class="sb-fly tip" style=${`top:${fly.top}px`} role="tooltip">${fly.label}${fly.n ? html` <span class="badge">${fly.n}</span>` : null}</div>` : null}
    ${fly?.kind === 'group' ? html`<div class="sb-fly menu" style=${`top:${fly.top}px`} role="menu" onMouseEnter=${hold} onMouseLeave=${leave}>
      <p class="sb-fly-h">${fly.group.label}</p>
      ${fly.group.items.map((x) => html`<button type="button" role="menuitem" key=${x.id} class=${cur === x.id ? 'on' : ''} onClick=${() => pick(x.id)} onBlur=${leave} onFocus=${hold}>
        <${Icon} name=${x.icon} size=${16} /><span>${x.label}</span>${x.soon ? html`<small>bientôt</small>` : null}${badgeFor(x.id) ? html`<span class="badge">${badgeFor(x.id)}</span>` : null}
      </button>`)}
    </div>` : null}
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
    if (m.allowZero && (!v.trim() || n === 0)) { answer(0); return; }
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
function TextBody({ m, answer }) {
  const [v, setV] = useState(m.value || '');
  const [err, setErr] = useState('');
  const submit = (e) => {
    e.preventDefault();
    const t = v.trim();
    if (t.length < (m.min ?? 1)) { setErr(m.min > 1 ? `${m.min} caractères minimum` : 'Ce champ est vide'); return; }
    answer(t);
  };
  return html`<form onSubmit=${submit}>
    ${m.text ? html`<p class="modal-text">${m.text}</p>` : null}
    <label class="f">${m.label}<input type="text" data-autofocus placeholder=${m.placeholder} value=${v} onInput=${(e) => { setV(e.currentTarget.value); setErr(''); }} /></label>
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
        </div>` : m.amount ? html`<${AmountBody} m=${m} answer=${answer} />` : m.textAsk ? html`<${TextBody} m=${m} answer=${answer} />` : m.body()}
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
