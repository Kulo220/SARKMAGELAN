// =====================================================================
//  Guides des métiers (Outils › Ravitaillement, Outils › Mercenaire)
//  Même fichier sur le site (guides.js) et dans l'appli (app-windows/ui/js/lib/guides.js) :
//  quand on le modifie, on copie l'un sur l'autre.
//  Infos à jour pour Star Citizen 4.8 → 4.10 ; les tier lists sont l'avis de l'orga (aucune n'est officielle).
// =====================================================================

export const GUIDES = {
  refuel: {
    title: 'Ravitaillement',
    icon: '⛽',
    intro: 'Le refueler apporte du carburant en plein espace aux vaisseaux en panne sèche ou en mission longue : de l\'hydrogène pour les moteurs et du carburant quantique pour les sauts. Tu vends le plein au prix que tu fixes, ou tu fais les contrats de ravitaillement.',
    blocks: [
      {
        h: 'Les vaisseaux du métier',
        list: [
          ['MISC Starfarer', 'Le refueler de référence : gros réservoirs (pods) et bras de ravitaillement. C\'est aussi le vaisseau utilisé par les refuelers IA des contrats.'],
          ['MISC Starfarer Gemini', 'La version militaire du Starfarer : même métier, plus solide et armée. À privilégier dans les zones dangereuses (Pyro, Nyx).'],
          ['MISC Starlite', 'Le petit refueler pour débuter, arrivé en 4.8.'],
          ['Idris, Polaris, 890 Jump', 'Ravitaillent les vaisseaux posés dans leur hangar (services de hangar, 4.8) : utile en opération de groupe.'],
        ],
      },
      {
        h: 'Ravitailler un vaisseau, étape par étape',
        steps: [
          ['Remplir les pods', 'En station, ouvre l\'appli Vehicle Maintenance Services du mobiGlas, choisis le carburant puis « Manual ». Les pods et les buses s\'achètent au commodity shop ; depuis la 4.8 les pods contiennent beaucoup plus et il y a 5 nouveaux pods et 5 nouvelles buses.'],
          ['Passer en mode opérateur', 'Dans le refueler, touche M : le mode opérateur sort ou rentre la buse. Le client ou toi pouvez alors demander l\'amarrage.'],
          ['Amarrer le client', 'Le client vise ton vaisseau, demande l\'amarrage et s\'aligne sur la buse. L\'amarrage automatique marche même réservoir vide.'],
          ['Le plein', 'Le client choisit la quantité dans Vehicle Maintenance et confirme l\'achat : le carburant coule tout seul, l\'hydrogène d\'abord puis le quantique. Le débit dépend de la buse (il ne se règle plus à la main).'],
          ['Le paiement', 'Le client paie au prix que tu as fixé, versé petit à petit pendant le plein. Dans les contrats, l\'argent est mis de côté (séquestre) et versé à la fin.'],
          ['Se détacher', 'Le client se détache (touche N par défaut) ou tu appuies sur « Abort » sur ton écran de ravitaillement.'],
        ],
      },
      {
        h: 'Les missions (contrats)',
        text: 'Depuis la 4.8, le United Wayfarers Club propose des contrats de ravitaillement dans le Contract Manager, pensés pour les pilotes de Starfarer. Plus le vaisseau à ravitailler a de gros réservoirs, plus le contrat est difficile.',
        list: [
          ['Refuel a Stranded Ship', 'Rejoindre un vaisseau IA en panne, l\'amarrer et faire le plein. Il repart en saut quantique une fois servi.'],
          ['Multi Ship Refuel', 'Plusieurs vaisseaux à sec au même endroit : un seul trajet, plusieurs pleins.'],
          ['Distress Signal Ambush', 'Le signal de détresse est un piège : des pirates IA attaquent. Les détruire rapporte un bonus ; fuir valide quand même le contrat au prix de base.'],
          ['Receive Fuel from an AI Refueler', 'Côté client : un Starfarer IA vient à toi et propose du carburant.'],
          ['Balise de ravitaillement', 'Un joueur à sec envoie une balise depuis le mobiGlas (hydrogène, quantique ou les deux) ; pour l\'instant, ce sont des refuelers IA qui y répondent.'],
        ],
      },
      {
        h: 'Conseils de l\'orga',
        list: [
          ['Le prix', 'Le ravitaillement par les PNJ coûte peu (de l\'ordre de 2 000 aUEC le plein) : difficile de vendre cher aux joueurs. Le vrai gain vient des contrats et des opérations de groupe.'],
          ['Les embuscades', 'Pour les « Distress Signal Ambush », emmène une escorte ou prends le Gemini.'],
          ['En opération', 'Un refueler qui suit la flotte permet de rester plus longtemps sur zone (minage, combat, exploration de Pyro et Nyx).'],
        ],
      },
    ],
    tiers: {
      title: 'Tier list',
      note: 'Pas de tier list officielle : c\'est l\'avis de l\'orga, d\'après le gameplay actuel. Les gains des contrats ne sont pas publiés, ce classement ne repose donc pas sur des chiffres.',
      groups: [
        {
          h: 'Vaisseaux',
          rows: [
            ['S', 'Starfarer', 'Le plus grand stock de carburant, fait tous les contrats.'],
            ['A', 'Starfarer Gemini', 'Même métier, plus sûr en zone dangereuse.'],
            ['B', 'Starlite', 'Pour débuter dans le métier.'],
            ['C', 'Idris, Polaris, 890 Jump', 'Seulement les vaisseaux posés dans leur hangar.'],
          ],
        },
        {
          h: 'Contrats',
          rows: [
            ['S', 'Multi Ship Refuel', 'Plusieurs pleins en un seul trajet.'],
            ['A', 'Refuel a Stranded Ship', 'Simple et sans risque.'],
            ['B', 'Distress Signal Ambush', 'Bonus si tu gagnes le combat, mais risqué seul.'],
          ],
        },
      ],
    },
    sources: [
      ['Star Citizen Wiki : patch 4.8 (contrats de ravitaillement)', 'https://starcitizen.tools/4.8'],
      ['RSI : guide du ravitaillement de vaisseau à vaisseau (3.17)', 'https://robertsspaceindustries.com/comm-link/transmission/18593-Alpha-317-Ship-To-Ship-Refueling'],
      ['The Impound : ravitaillement', 'https://theimpound.com/blogs/star-citizen-wiki/refueling'],
    ],
  },

  merc: {
    title: 'Mercenaire',
    icon: '🎯',
    intro: 'Les contrats « Mercenary » du Contract Manager sont les missions de combat : escorte, sécurité, et surtout les missions à pied dans les bunkers et les centres de distribution, à Stanton, Pyro et Nyx. Il n\'y a pas un rang unique : on monte en grade auprès de chaque organisation qui t\'emploie.',
    blocks: [
      {
        h: 'Bien démarrer',
        steps: [
          ['La mission d\'introduction', 'Commence par une mission d\'essai : « Security Contractor Evaluation » (Eckhart Security) ou « Exciting New Opportunities with Foxwell Enforcement ». Elles débloquent les contrats suivants.'],
          ['Contrats « Verified » d\'abord', 'Avant d\'accepter, lis l\'employeur, l\'objectif, le lieu, le délai et la faction adverse. Les contrats « Unverified » peuvent te mettre face aux autorités ou dans des zones interdites.'],
          ['Ta réputation', 'Ta progression se voit dans l\'appli Delphi du mobiGlas : chaque organisation a ses rangs, qui débloquent des contrats mieux payés.'],
          ['À plusieurs', 'Forme un groupe et partage le contrat depuis l\'onglet « Accepted » : chacun doit l\'accepter. Être à bord du vaisseau de celui qui a la mission ne suffit pas.'],
        ],
      },
      {
        h: 'Les types de missions',
        list: [
          ['Defend Site / Provide Backup', 'Aider la sécurité alliée contre des attaquants.'],
          ['Remove Illegal Occupants', 'Éliminer les ennemis désignés dans une installation ou un avant-poste.'],
          ['Assault / Elimination', 'Entrer en zone hostile et neutraliser des cibles précises.'],
          ['Facility Protection', 'Défendre un lieu ou des personnes contre des vagues d\'ennemis.'],
          ['Recovery / Investigation', 'Retrouver un objet ou une information propre à la mission.'],
          ['Opérations avancées', 'Grosses missions réservées aux mercenaires confirmés, avec plus d\'ennemis et des conditions de réputation.'],
        ],
      },
      {
        h: 'La progression chez Foxwell (bunkers)',
        text: 'L\'exemple le plus clair de montée en grade, chez Foxwell Enforcement :',
        list: [
          ['Help Protect Site', 'Rang Jr. Contractor : aider la sécurité à protéger un site.'],
          ['Sweep and Clear Location', 'Rang Contractor : nettoyer un site.'],
          ['Carefully Clear Site', 'Rang Sr. Contractor : nettoyer un site sans toucher aux civils ni à la sécurité.'],
        ],
        after: 'D\'autres employeurs ont leurs bunkers : « Defend Occupants » (microTech, après l\'évaluation), « Defend Site From Dangerous Threat » (BlacJac, à faire à plusieurs), « Defend Site and Retrieve Confidential Materials » (Hurston).',
      },
      {
        h: 'Centres de distribution',
        text: 'Les grands centres de Stanton sont sur Hurston et microTech (pas sur les lunes) : Covalex S1DC06, Dupree Industrial Manufacturing Facility et les sites Greycat sur Hurston ; Covalex S4DC05 et les microTech Logistics Depots sur microTech. Le contrat n\'autorise parfois que certaines zones : la sécurité réagit aux intrusions.',
      },
      {
        h: 'Équipement et vaisseau',
        list: [
          ['Armure', 'Moyenne pour la plupart des contrats ; lourde pour tenir une position ; légère pour des combats courts et mobiles.'],
          ['Armes', 'Un fusil que tu connais bien, une arme de poing pour les couloirs, des chargeurs de rechange.'],
          ['Soins', 'Des MedPens à portée de main, et un outil médical dont tu connais les commandes.'],
          ['Butin', 'Un sac à dos, une caisse dans le vaisseau et un multi-outil avec rayon tracteur. Laisse ton équipement rare à la maison au début.'],
          ['Vaisseau', 'N\'importe quel vaisseau de départ suffit. Avenger Titan en solo (soute et rampe), Cutlass Black pour un groupe (grande soute, mais pas de lit médical).'],
        ],
      },
      {
        h: 'Ami ou ennemi ?',
        text: 'Les uniformes de sécurité changent d\'un employeur à l\'autre et des joueurs portent du matériel récupéré : fie-toi au briefing, aux marqueurs de cible et à l\'apparence de la faction. Dans les missions d\'assistance, les gardes sont avec toi et peuvent passer dans ta ligne de tir. Dans le doute, ne tire pas.',
      },
      {
        h: 'L\'argent et la réputation',
        list: [
          ['Partage', 'Un contrat partagé divise la récompense entre les membres du groupe (elle n\'est pas multipliée), réputation comprise.'],
          ['Trois gains séparés', 'La paye du contrat, la réputation chez l\'employeur et le matériel récupéré sur place.'],
          ['Échecs', 'Échouer ou abandonner un contrat peut faire baisser ta réputation chez l\'employeur.'],
        ],
      },
      {
        h: 'Problèmes connus (4.10.3)',
        list: [
          ['Evict Illegal Occupants', 'Les cibles peuvent ne pas apparaître dans les avant-postes abandonnés.'],
          ['Repel Raid on Orison', 'Les ennemis peuvent ne jamais apparaître : à éviter, un échec peut baisser ta réputation chez Crusader Security.'],
          ['Inventaire', 'Des objets peuvent disparaître en changeant d\'armure via l\'écran de butin.'],
          ['Installations souterraines', 'Une fois tes missions de la zone rendues, tu as environ 15 minutes pour sortir avant que les gardes deviennent hostiles.'],
        ],
      },
    ],
    tiers: {
      title: 'Tier list',
      note: 'Pas de tier list officielle : c\'est l\'avis de l\'orga, classé par difficulté et rang demandé. Les gains changent à chaque patch et dépendent de ton rang : regarde la paye affichée dans le contrat.',
      groups: [
        {
          h: 'Missions de bunker',
          rows: [
            ['S', 'Carefully Clear Site · Defend Site From Dangerous Threat', 'Les plus dures : rang Sr. Contractor ou groupe conseillé.'],
            ['A', 'Sweep and Clear Location · Defend Site and Retrieve Confidential Materials', 'Rang Contractor, plus d\'ennemis.'],
            ['B', 'Help Protect Site · Defend Occupants', 'Premiers contrats après l\'évaluation.'],
            ['C', 'Missions d\'introduction', 'Security Contractor Evaluation, Exciting New Opportunities with Foxwell Enforcement.'],
          ],
        },
        {
          h: 'Vaisseau pour aller en mission',
          rows: [
            ['S', 'Cutlass Black', 'Pour un groupe et son matériel.'],
            ['A', 'Avenger Titan', 'Parfait en solo.'],
            ['B', 'Tout vaisseau de départ', 'Suffit pour les missions à pied.'],
          ],
        },
      ],
    },
    sources: [
      ['ExpCarry : guide mercenaire (4.10.3)', 'https://expcarry.com/fr/star-citizen-guide-mercenaire'],
      ['The Impound : missions de bunker', 'https://theimpound.com/blogs/guides/star-citizen-bunker-missions-guide'],
      ['Star Citizen Wiki : missions', 'https://starcitizen.tools/Missions'],
    ],
  },
};
