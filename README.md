# SARK MAGELAN — Tracker

Site privé du groupe SARK MAGELAN (Star Citizen) :

- **Aujourd'hui** : ajout des gains en aUEC, total du jour, classement (jour / 7 jours / mois / total)
- **Objectifs** : vaisseaux à acheter (image et prix en jeu récupérés automatiquement) ou montant libre, avec barre de progression et contributeurs
- **Minage** : tier list des minerais selon le meilleur prix de vente, où vendre et où raffiner (bonus de rendement)
- **Historique** : tous les gains, filtrables par joueur

Accès réservé aux membres (connexion par email et mot de passe, inscriptions fermées).

## Structure

| Fichier | Rôle |
|---|---|
| `index.html` | Page unique du site |
| `style.css` | Thème |
| `app.js` | Connexion, gains, objectifs, historique |
| `mining.js` | Onglet Minage (données UEX Corp) |
| `config.js` | URL et clé publique (anon) Supabase, nom du groupe |

Site 100 % statique, hébergé sur GitHub Pages (branche `main`, dossier racine). Aucune compilation.

## Configuration

Renseigner `SUPABASE_URL` et `SUPABASE_ANON_KEY` dans `config.js`.
La clé **anon** est publique par conception ; ne jamais mettre la clé `service_role` dans ce dépôt.

## Crédits

- Données vaisseaux : [api.star-citizen.wiki](https://api.star-citizen.wiki)
- Prix et minage : [UEX Corp](https://uexcorp.space)

Site de fans non officiel, non affilié à Cloud Imperium Games. Star Citizen® est une marque de Cloud Imperium Rights LLC.
