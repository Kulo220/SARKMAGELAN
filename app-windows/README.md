# SARK MAGELAN — application Windows

Application de bureau (Electron) qui affiche le site de l'orga dans sa propre fenêtre et ajoute ce qu'un navigateur ne sait pas faire :

- **Synchro du jeu automatique** : l'appli trouve `Game.log` toute seule (dossiers d'installation courants sur tous les disques, journal du lanceur RSI), même dans `Program Files`. Plus besoin de `sark-synchro-jeu.bat`.
- **Notifications Windows** et pastille sur l'icône de la barre des tâches.
- **Icône près de l'horloge** : fermer la fenêtre garde l'appli ouverte pour que la synchro continue (réglable), lancement possible au démarrage de Windows.
- **Toujours à jour** : le site est chargé en ligne, donc chaque modification du site arrive aussi dans l'appli. L'appli elle-même se met à jour toute seule depuis GitHub Releases.
- **Détection de Star Citizen** (1.1) : statut « en jeu », synchro activée toute seule au lancement du jeu, résumé de session à la fermeture (durée, missions, argent noté, achats/ventes) et historique des sessions.
- **Saisie rapide** (1.1) : raccourci global (Ctrl+Alt+G par défaut) qui ouvre une petite fenêtre par-dessus le jeu pour noter le montant d'une mission (ou d'un run de missions).
- **Overlay** (1.1) : mini panneau semi-transparent toujours au premier plan (chrono, argent noté, achats/ventes, missions à noter), affiché tout seul quand le jeu tourne (Ctrl+Alt+O), déplaçable.
- **Notifications à boutons** (1.1) : accepter/refuser une location, valider une fiche de paie, voter pour la cagnotte depuis la notification Windows ; rappel 15 min avant une session avec « Lancer le jeu ».
- **Menu de l'icône** (1.1) : solde, prochaine session, temps de jeu, raccourcis (noter un gain, overlay, RSI Launcher, bons plans).
- **Mode hors ligne** (1.1) : sans internet, les gains (formulaire, saisie rapide, page hors ligne) sont gardés sur le PC et envoyés au retour du réseau.
- **Lecture des récompenses à l'écran** (1.1, expérimental, désactivé par défaut) : capture juste après « Contract Complete », lecture du montant (Tesseract, hors ligne), proposé à valider. Les captures restent en mémoire.

## Installer

Sur le site : menu → « 💻 Installer l'appli Windows », ou directement
<https://github.com/Kulo220/SARKMAGELAN/releases/latest/download/SARK-MAGELAN-Setup.exe>.

L'installateur n'est pas signé (certificat payant) : Windows SmartScreen affiche « Windows a protégé votre ordinateur » → « Informations complémentaires » → « Exécuter quand même ».

## Publier une nouvelle version

1. Modifier le code dans ce dossier.
2. Augmenter `"version"` dans `package.json` (ex : 1.0.0 → 1.0.1).
3. Pousser sur `main` : GitHub Actions fabrique `SARK-MAGELAN-Setup.exe` sur une machine Windows et crée la release `v1.0.1`. Les applis déjà installées la téléchargent toutes seules.

Une modification qui ne touche que le site n'a pas besoin de nouvelle version de l'appli.

## Fichiers

| Fichier | Rôle |
|---|---|
| `main.js` | Fenêtre, barre de titre intégrée, zone de notification, lecture de `Game.log`, mises à jour |
| `preload.js` | Pont limité entre le site et l'appli (`window.sarkDesktop`) |
| `offline.html` | Page affichée quand le site est injoignable (réessaie toute seule, permet de noter un gain hors ligne) |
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
npm start                       # lance l'appli sur le site en ligne
SARK_URL=http://localhost:8000/ npm start   # sur une copie locale du site
npm run dist                    # fabrique l'installateur (sous Windows)
```

Sécurité : le site n'a accès qu'aux fonctions de `preload.js` (pas de Node.js) ; l'appli ne lit que des fichiers `Game.log` (ou ceux choisis à la main) et n'ouvre dans sa fenêtre que le site de l'orga — les autres liens s'ouvrent dans le navigateur.
