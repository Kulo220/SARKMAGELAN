# SARK MAGELAN — Tracker

Site privé de l'organisation SARK MAGELAN (Star Citizen), réservé aux membres (connexion par pseudo et mot de passe, inscriptions fermées).

## Fonctionnalités

- **Accueil** : tâches effectuées (gains en aUEC, pour le groupe ou perso), classement jour / 7 jours / mois / saison, prochaine session, dons à confirmer
- **Objectifs** : vaisseau (achat ou location, image et prix en jeu), montant, minage (plan de raffinage), missions, salvage ; objectifs perso avec dons validés par leur créateur
- **Sessions** : sorties planifiées, réponses présent / peut-être / absent, places limitées, rappel 15 min avant
- **Calendrier** : semaine en kanban (tâches et sessions) et **synchronisation avec le jeu** (lecture du `Game.log` : achats et ventes → solde et gains, missions terminées → à noter en un clic)
- **Stats** : gains par semaine, rendement aUEC/heure par activité, par joueur, heures de jeu, jours actifs, archives des saisons
- **Orga** : membres et grades (spécialité + niveau), flotte commune, historique
- **Outils** : tous les vaisseaux, minage et salvage (avec calculateur de vente), routes commerciales, calculateur de paye, équipement
- **Admin** (officiers et admins) : comptes (création, mot de passe, blocage, rôle, solde), sauvegardes JSON / SQL, clôture de saison au wipe
- **Chat** de l'orga avec les grades, vidé automatiquement après 7 jours
- **Temps réel** : les changements des autres membres s'affichent sans recharger la page
- **Patch notes** : notes de chaque mise à jour du jeu, avec une alerte à chaque nouvelle version
- **Application Windows** (dossier `app-windows/`) : console de bord de l'orga avec sa propre interface (depuis la 1.3, en test : elle parle directement à la base, sans charger le site), synchro du jeu automatique, notifications Windows, icône près de l'horloge ; installable depuis le site (bouton « Installer l'appli Windows »)

## Structure

| Fichier | Rôle |
|---|---|
| `index.html` | Page unique du site |
| `style.css` | Mise en page et composants (couleurs en variables) |
| `site-theme.css`, `logo-atelier.svg`, `fonts/` (Archivo, Big Shoulders) | Thème « atelier » du site dans un navigateur : graphite, jaune sécurité, titres au pochoir, en mode sombre (par défaut) ou clair (bouton soleil / lune). Le menu « Style du site » (bas du menu latéral) permet aussi de revenir à l'ancien style. Choix mémorisé sur l'appareil. Sans effet dans l'appli Windows |
| `app.js` | Connexion, état, temps réel, navigation, accueil, objectifs, calendrier, profil, flotte, chat |
| `admin.js` | Page Admin : comptes, sauvegardes, saisons |
| `sessions.js` | Sessions planifiées et rappels |
| `stats.js` | Page Stats (graphiques SVG) et saisons passées |
| `trade.js` | Routes commerciales (prix UEX Corp) |
| `payout.js` | Calculateur de paye d'une session |
| `treasury.js` | Cagnotte de l'orga (dépôts, votes à l'unanimité) |
| `notify.js` | Notifications, statut en jeu, locations de vaisseaux entre membres |
| `profiles.js` | Page Profils (profil de chaque membre) |
| `logsync.js` | Synchronisation avec le `Game.log` du jeu (Chrome, Edge, Opera, Brave, ou l'appli Windows) |
| `patchnotes.js` | Page Patch notes (comm-links RSI via api.star-citizen.wiki) |
| `desktop.js` | Bouton « Installer l'appli » et réglages de l'appli Windows |
| `appshell.js`, `app-theme.css`, `fonts/` (Saira) | Interface de l'appli Windows 1.2 (console de bord posée sur le site) : sans effet dans un navigateur. La 1.3 a sa propre interface dans `app-windows/ui/` |
| `deskapp.js` | Lien avec l'appli Windows : session de jeu, saisie rapide, overlay, boutons des notifications, rappels, gains hors ligne |
| `tips.js` | Page Bons plans |
| `piecharts.js` | Accueil : vue camemberts |
| `app-windows/` | Application Windows (Electron) : voir son README |
| `mining.js` | Minage et salvage (données UEX Corp) |
| `ships.js` | Catalogue des vaisseaux (UEX Corp) |
| `equipment.js` | Équipement (api.star-citizen.wiki) |
| `config.js` | URL et clé publique Supabase, nom du groupe, domaine des identifiants |

Site 100 % statique, hébergé sur GitHub Pages (branche `main`, dossier racine). Aucune compilation.
L'installateur de l'appli Windows est fabriqué par GitHub Actions (`.github/workflows/app-windows.yml`) et publié dans **Releases**.

## Base de données

Supabase (Auth + Postgres + Realtime). Le script SQL « base complète » (tables, sécurité RLS, fonctions, temps réel) est conservé hors du dépôt ; il se relance sans risque dans le SQL Editor.
La clé publique (publishable / anon) est faite pour être dans le site ; ne jamais mettre la clé `service_role` ou secrète dans ce dépôt.

## Crédits

- Données vaisseaux et équipement : [api.star-citizen.wiki](https://api.star-citizen.wiki)
- Prix, minage et commerce : [UEX Corp](https://uexcorp.space)
- Formats du `Game.log` repérés grâce aux outils libres de la communauté (licence MIT)

Site de fans non officiel, non affilié à Cloud Imperium Games. Star Citizen® est une marque de Cloud Imperium Rights LLC.
