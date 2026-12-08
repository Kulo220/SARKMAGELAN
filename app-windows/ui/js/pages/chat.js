// Chat de l'orga : messages des 7 derniers jours en temps réel (effacés ensuite par la base),
// envoi gardé si la base est injoignable, suppression de ses messages (officiers : tous)
import { useState, useEffect, useRef, useLayoutEffect } from 'preact/hooks';
import { html } from '../lib/html.js';
import { data, user, isOfficer, toast, missing, markChatSeen } from '../lib/store.js';
import { reloadSoon } from '../lib/db.js';
import { run } from '../lib/outbox.js';
import { Panel, Empty, Who, Icon } from '../ui/kit.js';

const DAYS = 7;
const uid = () => user.value?.id;
function chatTime(iso) {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })} ${hm}`;
}
const dayLabel = (iso) => {
  const d = new Date(iso);
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d.toDateString() === new Date().toDateString()) return 'Aujourd\'hui';
  if (d.toDateString() === y.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
};

async function removeMsg(m) {
  const r = await run({ t: 'delete', table: 'chat_messages', match: { id: m.id }, label: 'message supprimé' });
  if (!r.ok) { toast(r.error?.message || 'Suppression impossible', true); return; }
  reloadSoon(300);
}

export function Chat() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef(null);
  const input = useRef(null);
  const nearBottom = useRef(true);
  const limit = Date.now() - DAYS * 86400000;
  const msgs = data.chat.value.filter((m) => new Date(m.created_at).getTime() >= limit)
    .slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const last = msgs.length ? msgs[msgs.length - 1].id : null;
  // page ouverte : tout est lu ; on reste en bas de la conversation si on y était
  useEffect(() => { markChatSeen(); }, [last]);
  useLayoutEffect(() => { const el = list.current; if (el && nearBottom.current) el.scrollTop = el.scrollHeight; }, [last, msgs.length]);
  useEffect(() => { setTimeout(() => input.current?.focus(), 60); }, []);
  const onScroll = (e) => { const el = e.currentTarget; nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };

  const send = async (e) => {
    e?.preventDefault();
    const body = text.trim().slice(0, 500);
    if (!body || busy) return;
    setBusy(true);
    setText('');
    nearBottom.current = true;
    const r = await run({ t: 'insert', table: 'chat_messages', row: { author_id: uid(), body }, label: 'message du chat' });
    setBusy(false);
    if (!r.ok) {
      setText(body);
      toast(/chat_messages|relation|schema cache/i.test(String(r.error?.message)) ? 'Lance le script SQL « base complète » pour activer le chat.' : r.error?.message || 'Envoi impossible', true);
      return;
    }
    if (r.offline) toast('Message gardé : envoyé dès que la base répond');
    reloadSoon(300);
    input.current?.focus();
  };
  if (missing.value.chat_messages) return html`<div class="page"><${Empty}>Lance le script SQL « base complète » pour activer le chat.<//></div>`;

  // fil de la conversation : séparateur par jour, messages groupés (même auteur à moins de 5 min)
  const items = [];
  let prevAuthor = null;
  let prevTime = 0;
  let prevDay = '';
  for (const m of msgs) {
    const t = new Date(m.created_at).getTime();
    const day = new Date(m.created_at).toDateString();
    const newDay = day !== prevDay;
    const grouped = !newDay && m.author_id === prevAuthor && t - prevTime < 5 * 60000;
    prevAuthor = m.author_id; prevTime = t; prevDay = day;
    const mine = m.author_id === uid();
    const canDel = (mine || isOfficer.value) && !m._pending;
    if (newDay) items.push(html`<li key=${`d${day}`} class="chat-day"><span>${dayLabel(m.created_at)}</span></li>`);
    items.push(html`<li key=${m.id} class=${`chat-msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''} ${m._pending ? 'pending' : ''}`}>
      ${grouped ? null : html`<div class="chat-meta"><${Who} id=${m.author_id} /><time title=${new Date(m.created_at).toLocaleString('fr-FR')}>${chatTime(m.created_at)}</time></div>`}
      <div class="chat-line">
        <div class="chat-body">${m.body}</div>
        ${m._pending ? html`<small class="muted">en attente d'envoi</small>` : null}
        ${canDel ? html`<button type="button" class="ic-btn chat-del" title="Supprimer ce message" onClick=${() => removeMsg(m)}><${Icon} name="close" size=${14} /></button>` : null}
      </div>
    </li>`);
  }
  return html`<div class="page chat">
    <div class="home-head"><div><h1>Chat de l'orga</h1><p class="muted">Les messages restent ${DAYS} jours puis sont effacés. Entrée pour envoyer, Maj + Entrée pour aller à la ligne.</p></div></div>
    <${Panel} class="chat-box">
      <ol class="chat-list" ref=${list} onScroll=${onScroll} aria-live="polite">
        ${items.length ? items : html`<li class="chat-empty">Aucun message ces ${DAYS} derniers jours. Lance la discussion !</li>`}
      </ol>
      <form class="chat-form" onSubmit=${send}>
        <textarea ref=${input} rows="2" maxlength="500" placeholder="Écris un message…" aria-label="Message" value=${text}
          onInput=${(e) => setText(e.currentTarget.value)}
          onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}></textarea>
        <button type="submit" class="btn btn-primary" disabled=${busy || !text.trim()}>Envoyer</button>
      </form>
    <//>
  </div>`;
}
