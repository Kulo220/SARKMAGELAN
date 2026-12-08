// Écran de connexion de la console (même pseudo et mot de passe que sur le site)
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { signIn } from '../lib/db.js';
import { store } from '../lib/util.js';

export function Login() {
  const [login, setLogin] = useState(() => store.raw('sark-last-login', ''));
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      await signIn(login, pass);
      store.setRaw('sark-last-login', login.trim());
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return html`<main class="login">
    <div class="lg-hero">
      <img src="assets/logo.svg" alt="" />
      <p class="lg-name">SARK<b>MAGELAN</b></p>
      <p class="lg-text">La console de bord de l'orga, à garder ouverte pendant que tu joues : session, missions, gains et sorties du groupe.</p>
    </div>
    <form class="lg-form" onSubmit=${submit}>
      <h1>Connexion</h1>
      <p class="muted">Même pseudo et même mot de passe que sur le site.</p>
      <label class="f">Pseudo<input type="text" autocomplete="username" required autofocus=${!login} value=${login} onInput=${(e) => setLogin(e.currentTarget.value)} /></label>
      <label class="f">Mot de passe<input type="password" autocomplete="current-password" required autofocus=${!!login} value=${pass} onInput=${(e) => setPass(e.currentTarget.value)} /></label>
      ${err ? html`<p class="error" role="alert">${err}</p>` : null}
      <button type="submit" class="btn btn-primary lg-go" disabled=${busy}>${busy ? 'Connexion…' : 'Se connecter'}</button>
    </form>
  </main>`;
}
