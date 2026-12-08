# SARK MAGELAN — application Windows

Application de bureau (Electron) de l'orga, avec **sa propre interface** (« console de bord »). Depuis la **1.3** (en test), elle ne charge plus le site : son interface (dossier `ui/`) parle directement à la base de l'orga. Elle ajoute ce qu'un navigateur ne sait pas faire :

- **Synchro du jeu automatique** : l'appli trouve `Game.log` toute seule (dossiers d'installation courants sur tous les disques, journal du lanceur RSI), même dans `Program Files`. Plus besoin de `sark-synchro-jeu.bat`.
- **Notifications Windows** et pastille sur l'icône de la barre des tâches.
- **Icône près de l'horloge** : fermer la fenêtre garde l'appli ouverte pour que la synchro continue (réglable), lancement possible au démarrage de Windows.
- **Toujours à jour** : l'appli se met à jour toute seule depuis GitHub Releases. Depuis la 1.3, chaque nouveauté est faite à la fois sur le site et dans l'appli.
- **Ouverture immédiate, même hors ligne** (1.3) : une copie locale des données (IndexedDB) s'affiche tout de suite au lancement, puis la base envoie les changements en temps réel.
- **Détection de Star Citizen** (1.1) : statut « en jeu », synchro activée toute seule au lancement du jeu, résumé de session à la fermeture (durée, missions, argent noté, achats/ventes) et historique des sessions.
- **Saisie rapide** (1.1) : raccourci global (Ctrl+Alt+G par défaut) qui ouvre une petite fenêtre par-dessus le jeu pour noter le montant d'une mission (ou d'un run de missions).
- **Overlay** (1.1) : mini panneau semi-transparent toujours au premier plan (chrono, argent noté, achats/ventes, missions à noter), affiché tout seul quand le jeu tourne (Ctrl+Alt+O), déplaçable.
- **Notifications à boutons** (1.1) : accepter/refuser une location, valider une fiche de paie, voter pour la cagnotte depuis la notification Windows ; rappel 15 min avant une session avec « Lancer le jeu ».
- **Menu de l'icône** (1.1) : solde, prochaine session, temps de jeu, raccourcis (noter un gain, overlay, RSI Launcher, bons plans).
- **Mode hors ligne** (1.3) : la base est copiée sur le PC à chaque lancement et au moins une fois par jour. Sans internet ou si la base est en panne, on peut se connecter hors ligne (le mot de passe est vérifié avec une empreinte PBKDF2 gardée sur le PC, jamais le mot de passe lui-même) et la console affiche cette copie. **Toutes les actions** (gains, dons, réponses aux sessions, votes, locations, achats et ventes du jeu) sont gardées dans la file `offline-queue.json`, affichées tout de suite et envoyées dans l'ordre au retour de la connexion.
- **Se souvenir de moi** (1.3) : connexion automatique au lancement, même hors ligne ; sinon la session dure le temps que l'appli est ouverte.
- **Lecture des récompenses à l'écran** (1.1, expérimental, désactivé par défaut) : capture juste après « Contract Complete », lecture du montant (Tesseract, hors ligne), proposé à valider. Les captures restent en mémoire.

## Interface de l'appli (1.2)

L'appli n'a pas le look du site : c'est une **console de bord** (coque bleu encre, panneaux d'instruments, ambre pour l'action, police Saira en plusieurs largeurs), avec une barre de commande intégrée à la fenêtre, un rail d'icônes, une page d'accueil propre à l'appli (**le Pont** : jeu en direct, session, missions à noter, compte, prochaine session, orga, dernières sessions), une palette de commandes (Ctrl+K) et un écran de démarrage.

Les fonctions restent celles du site (mêmes données, mises à jour en même temps) ; seule l'interface change. Elle est définie dans le site mais ne s'applique que dans l'appli :
`app-theme.css` (thème, toutes les règles sous `html.desktop`), `appshell.js` (barre, rail, Pont, palette), `fonts/` (Saira). Côté appli : `splash.html` (démarrage), et le même style pour la saisie rapide, l'overlay et la page hors ligne.

## Nouvelle interface (1.3)

L'interface est une application à part entière dans `ui/`, servie par l'appli sous l'adresse `sark://app/` (protocole propre à l'appli, fichiers locaux, politique de sécurité stricte : seules la base de l'orga et quelques API publiques sont joignables).

- `ui/index.html`, `ui/css/console.css` + `ui/css/glass.css` : page et thème « verre » (clair ou sombre, police Inter embarquée), menu latéral flottant repliable
- `ui/js/lib/` : accès à la base et connexion hors ligne (`db.js`, copie locale `cache.js`), boîte d'envoi des actions (`outbox.js`), règles de l'orga (`rules.js`), enregistrement des gains (`gains.js`), synchro du jeu (`logsync.js`), fonctions de l'appli Windows (`desk.js`), catalogue des vaisseaux (`ships.js`), prix du minage et du salvage (`mining.js`), patch notes (`patches.js`)
- `ui/js/ui/`, `ui/js/pages/` : cadre (barre, rail, palette Ctrl+K), graphiques (`charts.js` : courbes, anneaux, colonnes, barres) et pages
- `ui/vendor/` : bibliothèques embarquées (Preact, htm, signaux, supabase-js ; versions dans `VERSIONS.txt`)
- `ui/PARITE.md` : avancement page par page par rapport au site

Les versions de test (`1.3.0-beta.N`) sont publiées en « pré-version » : les applis 1.2 ne les reçoivent pas, celles qui ont installé une version de test reçoivent les suivantes puis la 1.3 finale. Le nom garde « beta » jusqu'au bout (la pré-version de la 1.3 a commencé à la beta.9) : electron-updater ne propose pas les versions « rc » aux applis en « beta ».

## Installer

Sur le site : menu → « 💻 Installer l'appli Windows », ou directement
<https://github.com/Kulo220/SARKMAGELAN/releases/latest/download/SARK-MAGELAN-Setup.exe>.

L'installateur n'est pas signé (certificat payant) : Windows SmartScreen affiche « Windows a protégé votre ordinateur » → « Informations complémentaires » → « Exécuter quand même ».

## Publier une nouvelle version

1. Modifier le code dans ce dossier.
2. Augmenter `"version"` dans `package.json` (ex : 1.3.0 → 1.3.1, ou 1.3.0-beta.1 → 1.3.0-beta.2 pour une version de test).
3. Pousser sur `main` : GitHub Actions fabrique `SARK-MAGELAN-Setup.exe` sur une machine Windows et crée la release (en « pré-version » si le numéro contient un tiret). Les applis déjà installées la téléchargent toutes seules.

Depuis la 1.3, une nouveauté se fait à la fois sur le site et dans l'appli.

## Fichiers

| Fichier | Rôle |
|---|---|
| `main.js` | Fenêtre, protocole `sark://app` (fichiers de `ui/`), barre de titre intégrée, zone de notification, lecture de `Game.log`, mises à jour |
| `preload.js` | Pont limité entre l'interface et Windows (`window.sarkDesktop`) |
| `ui/` | Interface de la console (1.3) : voir plus haut |
| `splash.html` | Écran de démarrage (mise sous tension de la console) |
| `quick.html`, `overlay.html`, `preload-tools.js` | Saisie rapide et overlay (petites fenêtres par-dessus le jeu) |
| `lib/game.js` | Détection de StarCitizen.exe, recherche du RSI Launcher |
| `lib/tools.js` | Fenêtres de saisie rapide et d'overlay |
| `lib/offline.js` | File d'attente des gains notés hors ligne |
| `lib/ocr.js` | Lecture du montant des récompenses à l'écran (expérimental) |
| `assets/`, `build/` | Icônes et image de l'installateur |

## Développement

```
cd app-windows
npm install
npm start                       # lance l'appli (interface de ui/)
SARK_UI_DIR=/chemin/copie npm start   # sur une copie de test de l'interface (développement seulement)
npm run dist                    # fabrique l'installateur (sous Windows)
```

Sécurité : l'interface n'a accès qu'aux fonctions de `preload.js` (pas de Node.js) ; elle ne joint que la base de l'orga et quelques API publiques (politique de sécurité de `ui/index.html`) ; l'appli ne lit que des fichiers `Game.log` (ou ceux choisis à la main) et n'ouvre dans sa fenêtre que sa propre interface — les liens s'ouvrent dans le navigateur. La clé de la base embarquée est la clé publique (« publishable ») : la sécurité vient du login et des règles de la base.
