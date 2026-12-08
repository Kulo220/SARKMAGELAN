// Page pas encore refaite dans la nouvelle interface : lien vers la même page du site
import { html } from '../lib/html.js';
import { Icon } from '../ui/kit.js';

const SITE = 'https://kulo220.github.io/SARKMAGELAN/';
const WHAT = {
  goals: 'les projets du groupe, les objectifs perso, la cagnotte et ses votes',
  sessions: 'les sorties prévues, les inscriptions et le planning',
  stats: 'les graphiques et camemberts de l\'orga',
  tips: 'les bons plans pour gagner de l\'argent vite, avec leurs votes',
  patchnotes: 'les nouveautés de Star Citizen',
  members: 'la liste des membres et leurs grades',
  profile: 'les fiches des joueurs',
  fleet: 'la flotte de l\'orga, la rentabilité et les locations',
  history: 'tout l\'historique des tâches et des actions',
  ships: 'le catalogue des vaisseaux',
  mining: 'le planificateur de minage',
  salvage: 'les outils de salvage',
  trade: 'les routes de commerce',
  payout: 'le partage des gains d\'une session',
  equipment: 'l\'équipement',
  admin: 'l\'administration de l\'orga',
};
export function Soon({ page }) {
  return html`<div class="page soon">
    <section class="pn soon-box">
      <span class="soon-ic"><${Icon} name=${page.icon} size=${34} /></span>
      <h2>${page.label} arrive dans une prochaine version de test</h2>
      <p class="muted">Cette version de test de la 1.3 refait l'appli page par page, sans passer par le site. En attendant, ${WHAT[page.id] || 'cette page'} ${page.id === 'goals' || page.id === 'sessions' || page.id === 'stats' || page.id === 'tips' || page.id === 'patchnotes' ? 'sont' : 'est'} toujours sur le site, avec ton compte habituel.</p>
      <p><button type="button" class="btn btn-primary" onClick=${() => window.open(`${SITE}#${page.site || page.id}`, '_blank')}><${Icon} name="external" size=${16} /> Ouvrir « ${page.label} » sur le site</button></p>
    </section>
  </div>`;
}
