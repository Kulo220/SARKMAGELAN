// Écran de connexion de la console (même pseudo et mot de passe que sur le site)
import { useState } from 'preact/hooks';
import { html } from '../lib/html.js';
import { signIn, rememberMe, offlineAccounts } from '../lib/db.js';
import { online } from '../lib/store.js';
import { store } from '../lib/util.js';

export function Login() {
  const [login, setLogin] = useState(() => store.raw('sark-last-login', ''));
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(rememberMe);
  const offline = !online.value;
  const known = offlineAccounts().length > 0;
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      await signIn(login, pass, remember);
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
      ${offline ? html`<p class="note">${known ? 'Pas de connexion : tu peux te connecter en mode hors ligne, avec les données enregistrées sur ce PC. Tes actions seront envoyées dès que la connexion revient.' : 'Pas de connexion : la toute première connexion sur ce PC a besoin d\'internet.'}</p>` : null}
      <label class="f">Pseudo<input type="text" autocomplete="username" required autofocus=${!login} value=${login} onInput=${(e) => setLogin(e.currentTarget.value)} /></label>
      <label class="f">Mot de passe<input type="password" autocomplete="current-password" required autofocus=${!!login} value=${pass} onInput=${(e) => setPass(e.currentTarget.value)} /></label>
      <label class="check"><input type="checkbox" checked=${remember} onChange=${(e) => setRemember(e.currentTarget.checked)} /> <span>Se souvenir de moi <small class="muted">(connexion automatique au lancement de l'appli, même hors ligne)</small></span></label>
      ${err ? html`<p class="error" role="alert">${err}</p>` : null}
      <button type="submit" class="btn btn-primary lg-go" disabled=${busy}>${busy ? 'Connexion…' : offline ? 'Se connecter hors ligne' : 'Se connecter'}</button>
    </form>
  </main>`;
}
