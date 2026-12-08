// =====================================================================
//  SARK MAGELAN — console de bord (appli Windows 1.3)
//  Interface propre à l'appli : elle parle directement à la base de l'orga
//  (Supabase), sans charger le site.
// =====================================================================
import { useState, useEffect } from 'preact/hooks';
import { html, render } from './lib/html.js';
import { effect } from '@preact/signals';
import { user, authReady, loaded, route, theme } from './lib/store.js';
import { startAuth } from './lib/db.js';
import { initDesk } from './lib/desk.js';
import { Bar, LoginBar, Rail, Palette, Toasts, ModalHost, Banner } from './ui/shell.js';
import { pageById } from './pages/index.js';
import { Soon } from './pages/soon.js';
import { Login } from './pages/login.js';

document.documentElement.classList.add('desk');
// thème appliqué tout de suite (et à chaque changement)
effect(() => { document.documentElement.dataset.theme = theme.value; });
// dernière page ouverte (sauf au lancement de l'appli : on arrive sur le Pont)
try { if (sessionStorage.getItem('sark-route')) route.value = sessionStorage.getItem('sark-route'); } catch { /* indisponible */ }

function Console() {
  const [palette, setPalette] = useState(false);
  const page = pageById(route.value);
  useEffect(() => {
    try { sessionStorage.setItem('sark-route', page.id); } catch { /* indisponible */ }
    document.title = `${page.title || page.label} · SARK MAGELAN`;
    document.querySelector('.content')?.scrollTo(0, 0);
  }, [page.id]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const Comp = page.comp;
  return html`
    <${Bar} title=${page.title || page.label} />
    <${Rail} onSearch=${() => setPalette(true)} />
    <main class="content" id="content">
      <${Banner} />
      <div class="page-wrap" key=${page.id}>
        ${!loaded.value ? html`<div class="boot"><span class="boot-light"></span><p>Chargement des données de l'orga…</p></div>`
          : Comp ? html`<${Comp} />` : html`<${Soon} page=${page} />`}
      </div>
    </main>
    <${Palette} open=${palette} onClose=${() => setPalette(false)} />`;
}

function App() {
  if (!authReady.value) return html`<${LoginBar} /><div class="boot full"><span class="boot-light"></span></div>`;
  return html`
    ${user.value ? html`<${Console} />` : html`<${LoginBar} /><${Login} />`}
    <${Toasts} />
    <${ModalHost} />`;
}

startAuth();
initDesk();
render(html`<${App} />`, document.getElementById('app'));
