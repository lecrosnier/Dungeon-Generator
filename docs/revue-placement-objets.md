# Revue du placement des objets

> Les images liées (`../apercus-prototype/*.png`) sont des aperçus locaux, hors du dépôt (dossier ignoré par git).

Revue de la branche `flottille-independantiste` au commit `452c96f`, avec les retouches locales des bibliothèques. Elle couvre les douze thèmes, leurs 101 fonctions de salle, les 70 objets prescrits par les recettes et les 37 autres entrées du catalogue, qui comprennent les variantes et les ajouts d’état. [Planche des douze thèmes](../apercus-prototype/revue-placement-12-themes.png)

## Ce que les tirages montrent

J’ai examiné 288 plans, à raison de 24 graines par thème et de six états (dont Sous blocus, retiré depuis) par plan. Le balayage porte sur 29 244 configurations de salles et 128 636 objets placés. J’ai aussi imposé chacune des 101 fonctions à des rectangles de 3 × 3, 5 × 4, 8 × 6, 12 × 8 et 18 × 12, avec deux portes opposées, quatre graines et deux états. Cela donne 4 040 configurations supplémentaires, utiles pour distinguer l’effet de la taille de l’effet de l’attribution des fonctions.

Sur les plans générés, aucun chevauchement entre empreintes de mobilier, aucune empreinte hors du sol entier, aucun numéro ou seuil occupé par une empreinte et aucune ouverture séparée d’une autre par le mobilier. Ces mesures portent sur les cases occupées. Les rotations de mobilier renversé et les éléments dessinés sur des couches séparées demandent leur propre contrôle. [Règles de collision et de circulation](../src/decor/place.ts) (`RoomPlacer.tryPlace`)

Un autre critère donne un résultat différent. Dans 925 des 4 874 salles en activité, au moins un objet n’avait aucune case latérale atteignable depuis une ouverture, en considérant toutes les empreintes occupées. Cela inclut de la décoration secondaire, ainsi que des lits et des coffres. Pour un lit, un coffre ou un poste de travail, je réserverais au moins une case d’usage. Pour des caisses derrière d’autres caisses, des os ou du minerai, je garderais davantage de liberté. [Contrôle des ouvertures](../src/decor/place.ts) (`RoomPlacer.tryPlace`)

## Points à traiter en priorité

1. **Préserver l’objet qui fait reconnaître la salle.** La recette pose ses éléments dans l’ordre et s’arrête au budget de couverture. Le numéro central écarte en outre les empreintes les plus larges. Les cellules du Château, les prisons naines et les cachots gobelins obtiennent des barreaux dans 2, 1 et 6 cas sur 24 respectivement. Les 36 cas forcés de 8 × 6 ou plus pour ces trois fonctions en obtiennent. Le cercle d’invocation apparaît dans 2 tours sur 24, et dans aucun des quatre rectangles forcés de 8 × 6. La table ronde elfique apparaît dans 1 conseil sur 24. Je donnerais aux objets caractéristiques une priorité explicite, une variante compacte qui conserve leur identité et, dans les grandes salles, le droit de déplacer le cartouche. [Ordre des recettes et limite de densité](../src/decor/place.ts) (`placeDecor`) · [Centre géométrique](../src/decor/place.ts) (`RoomPlacer.centerCandidates`)

2. **Donner une rive d’arrivée au quai.** Sur 24 quais, 22 ont au moins une ouverture dans l’eau. La chaloupe apparaît dans 10 cas et la grue dans 12. La moitié humide est tirée indépendamment des ouvertures, puis la chaloupe et la grue sont posées séparément. Je définirais d’abord le chemin sec depuis l’entrée, puis la rive, la chaloupe et la potence. Dans les très petites salles, un quai sans embarcation avec bollard et petites caisses resterait lisible. [Côté inondé](../src/decor/water.ts) (`waterCells`) · [Choix de la rive](../src/decor/place.ts) (`RoomPlacer.placeMooring`)

3. **Réserver les cases des cocons dans le rendu.** Sur 4 133 cocons, 1 070 partagent leur case avec l’empreinte d’un objet. Le mobilier est dessiné par-dessus. Un cocon a aussi été recouvert par le cartouche déplacé de la salle 6 de la tour `revue-placement-17`. Le décor compare des clés de cases entières à des centres en demi-cases. Le test ciblé fait la même comparaison, ce qui le laisse passer. Le cas se reproduit dans une bibliothèque de 12 × 8, à une porte à l’ouest, avec `lib5`. Je convertirais d’abord les centres en cases et ferais choisir le décor et les cocons à partir de réservations compatibles. [Coordonnées des cocons](../src/decor/webs.ts) (`cocoons`) · [Réservation](../src/render/parts/decor.ts) (`decorLayout`) · [Test](../tests/decor-library.test.ts) (test « (h bis) rendu : numéros des bibliothèques… »)

4. **Réserver les piliers lors de la pose des rails.** J’ai compté 24 intersections entre une case de rail et le cœur d’un pilier. Exemple dans la mine `revue-placement-5`, salle 2, case `56,53`. Les wagonnets passent par le placeur qui évite les piliers. La phase suivante prolonge les rails avec sa propre liste de cases interdites, qui omet les piliers. Je ferais partager ces réservations aux deux phases. [Prolongement des rails](../src/decor/stateEffects.ts) (`layRails`)

## Mon avis par thème

| Lieu | Ce que je garderais | Ce que je changerais |
|---|---|---|
| Château | Trône, puits, chevalet et couchages en rangées donnent de bons repères. | Des barreaux compacts pour les cellules, des râteliers avant les tonneaux au poste de garde, et une place réservée pour le butin de la trésorerie. |
| Crypte | Les rangées de sarcophages et de cercueils structurent bien les salles. Les os et crânes muraux renforcent l’ossuaire. | Réserver une allée axiale et l’accès au sarcophage principal. Donner un repli à un seul cercueil ou à une niche funéraire dans les caveaux étroits. |
| Égouts | Grilles, vannes et bassins sont cohérents avec les fonctions. | Adosser les vannes à la rive utile et réserver une petite zone de service. Placer la table des contrebandiers avant les caisses et les fûts. |
| Caverne | Les amas de rochers, cristaux et restes conviennent aux contours irréguliers. | Quand le gouffre ou le nid manque, une version compacte devrait rester identifiable. Quelques grappes de champignons seraient plus lisibles qu’une dispersion uniforme. |
| Temple | L’autel et les bancs de la nef restent visibles, et les rangées de couchettes structurent les cellules. | Orienter les bancs vers l’autel, réserver la procession et faire lire le réfectoire grâce à une table accessible même en petit format. |
| Forteresse naine | Les fûts en rangées, les casernes et l’enclume sont convaincants. | Placer forge et enclume comme un poste de travail. Réserver les barreaux de prison et l’autel ancestral avant les accessoires. |
| Repaire gobelin | Le désordre des couchages, des os et des peaux convient au lieu. Le foyer, les cages et le chaudron identifient les principales pièces. | Garder une ouverture devant les cages, sécuriser la présence des barreaux et regrouper les lots de butin. |
| Antre de dragon | Œufs, carcasses, tas de pièces et traces de brûlure composent une identité forte. | Regrouper les œufs et donner au trésor principal une aire de circulation. Garder les couchages kobolds irréguliers. |
| Tour de sorcier | Les bibliothèques ont le placement le plus crédible pour le mobilier et les objets d’appoint. Le télescope se voit dans tous les observatoires de l’échantillon. | Donner la priorité au cercle d’invocation. Relier la table, le chaudron et les étagères pour que le laboratoire se lise comme un poste de travail. |
| Mine | L’alignement des wagonnets et des rails distingue la mine. Les minerais et cristaux en bordure sont à leur place. | Éviter les piliers sur les rails, placer les wagonnets en fonction d’un tronçon disponible et associer l’enclume à la forge. |
| Demeure elfique | Les fontaines, arbres, statues et bains donnent un vocabulaire reconnaissable. | Composer le jardin autour de la fontaine, garantir un accès sec aux bains et déplacer le numéro pour accueillir la table ronde. |
| Flottille indépendantiste | Les lots de cargaison et le mobilier central des grands ateliers fonctionnent. La cale sèche obtient sa coque dans 23 cas sur 24. | Donner un chemin sec au quai. Préserver le pavillon, la presse et la table dans les petites salles. Le magasin mérite une réserve visitable si le passage secret doit servir en jeu. |

## Objets et couches ajoutés par les états

- **Braseros, feux de camp, lits de fourrure, butin et os.** Ils repassent par le placeur. Les braseros ajoutés dans presque tous les types de pièce où la densité le permet occupent parfois un passage utile et tendent à uniformiser les thèmes. Je les choisirais selon la fonction et je réserverais un accès aux couchages du camp. [Pose des ajouts](../src/decor/stateEffects.ts) (classe `Adder` et `camp`)
- **Torches et barricades.** Les torches suivent les murs et évitent les objets. Les barricades se placent devant la porte. Ces marques fonctionnent à cette échelle, avec une limite de lecture pour les torches dont la case se trouve dans l’eau. Sous l’état Sous blocus (retiré depuis), l’éclairage restait allumé. [Marques aux murs et aux portes](../src/decor/marks.ts) (`torchMarks`) · [Éclairage selon l’état](../src/decor/stateEffects.ts) (`variant`)
- **Gravats, fissures et éboulis.** Les tas de gravats muraux suivent les mêmes contraintes de circulation. Une fissure peut continuer sous un meuble dessiné par-dessus. Un éboulis de couloir sert mieux s’il montre clairement le côté encore accessible. [Gravats](../src/decor/states.ts) (`rubbleProps`) · [Éboulis](../src/decor/stateEffects.ts) (`rockfallLayout`)
- **Débris flottants.** Ils reprennent les cases autorisées par le placeur dans les salles noyées. Leur placement devrait suivre un courant ou une ligne d’accumulation si l’eau a une direction visible. [Débris des salles noyées](../src/decor/stateEffects.ts) (`floodDebris`)
- **Cocons, toiles et objets renversés.** Les toiles peuvent passer derrière les objets. Les cocons doivent garder des cases lisibles. Un meuble incliné peut déborder de son empreinte sur le dessin, en particulier les rayonnages à l’abandon. Ce débord peut raconter la ruine, tant que les passages restent identifiables. [Rendu des couches et des rotations](../src/render/parts/decor.ts) (`decorSvg`)

Je garderais les règles communes de collision et de circulation. Pour rapprocher les thèmes de leurs maquettes, j’améliorerais d’abord la composition des pièces à partir de leur objet principal, de ses accessoires et de la place nécessaire pour s’en servir. Les petites salles gagneraient ainsi en lisibilité sans ajouter d’objets partout.

## Inventaire par fonction

Chaque nombre indique le nombre de salles en activité dans lesquelles l’objet a été observé, sur le total de salles de cette fonction. Une variante de stock plein est comptée avec son objet d’origine. Un repli vers une autre empreinte n’est pas attribué à l’objet initial. Un type secondaire peu fréquent peut être un choix de densité pertinent. Les objets d’appoint de bibliothèque s’appliquent aux grandes bibliothèques en travées. Les braseros et les tables peuvent aussi provenir des ajouts d’état ou de la pose des travées.

### Château

| Fonction | Objets présents |
|---|---|
| Salle des gardes | `barrel` 24/24, `table` 15/24, `weapon-rack` 16/24, `chest` 11/24 |
| Cellules | `cell-bars` 2/24, `chains` 22/24, `bones` 4/24 |
| Salle de torture | `torture-rack` 24/24, `brazier` 19/24, `chains` 13/24, `bones` 7/24 |
| Armurerie | `weapon-rack` 23/24, `chest` 9/24, `crate` 7/24 |
| Caserne | `bedroll` 111/120, `chest` 96/120, `weapon-rack` 15/120 |
| Réserve | `barrel` 103/104, `crate` 31/104 |
| Bureau du geôlier | `desk` 23/24, `shelf` 19/24, `chest` 12/24, `chains` 5/24, `barrel` 4/24 |
| Puits | `well` 24/24, `barrel` 23/24, `crate` 18/24 |
| Salle d'audience | `throne` 24/24, `brazier` 24/24, `pew` 24/24, `statue` 24/24, `candles` 24/24 |
| Trésor | `chest` 24/24, `coins` 0/24, `urn` 0/24 |

### Crypte

| Fonction | Objets présents |
|---|---|
| Chapelle d'entrée | `altar` 20/24, `brazier` 24/24, `candles` 21/24 |
| Ossuaire | `bones` 144/144, `skull` 88/144 |
| Caveaux | `coffin` 117/137 |
| Salle d'embaumement | `table` 21/24, `urn` 21/24 |
| Salle des offrandes | `urn` 24/24, `candles` 15/24, `chest` 10/24 |
| Nécropole | `sarcophagus` 24/24 |
| Tombeau du seigneur | `sarcophagus` 22/24, `statue` 18/24, `urn` 13/24, `candles` 10/24 |
| Trésor funéraire | `chest` 24/24, `urn` 3/24 |

### Égouts

| Fonction | Objets présents |
|---|---|
| Déversoir | `grate` 24/24 |
| Collecteur | `grate` 231/232 |
| Citerne | Bassin |
| Salle des vannes | `valve` 24/24 |
| Réserve des égoutiers | `crate` 24/24, `shelf` 10/24 |
| Repaire de contrebandiers | `crate` 24/24, `barrel` 10/24, `table` 4/24 |
| Bassin de décantation | Bassin |
| Antre de la bête | `bones` 24/24, `refuse` 15/24 |

### Caverne

| Fonction | Objets présents |
|---|---|
| Grotte d'entrée | `boulder` 24/24, `bones` 20/24 |
| Tanière | `nest` 105/152, `bones` 147/152, `skull` 95/152, `boulder` 89/152 |
| Champignonnière | `mushrooms` 128/128, `boulder` 76/128 |
| Lac souterrain | `boulder` 24/24, `mushrooms` 24/24 |
| Gouffre | `chasm` 20/24, `boulder` 22/24, `bones` 17/24 |
| Galerie de cristaux | `crystals` 24/24, `boulder` 15/24 |
| Antre | `coins` 18/24, `bones` 17/24, `skull` 11/24, `chest` 10/24 |

### Temple

| Fonction | Objets présents |
|---|---|
| Narthex | `statue` 24/24, `candles` 19/24, `urn` 12/24 |
| Nef | `altar` 24/24, `pew` 22/24, `statue` 24/24, `candles` 21/24 |
| Sacristie | `shelf` 23/24, `chest` 21/24, `urn` 18/24, `candles` 10/24 |
| Cellules des moines | `bed` 206/224, `desk` 130/224, `chest` 98/224, `candles` 36/224 |
| Réfectoire | `table-benches` 4/24, `barrel` 21/24, `shelf` 11/24, `candles` 7/24 |
| Bibliothèque | `bookshelf` 24/24, `desk` 3/24, `candles` 0/24, `lectern` 9/24, `globe` 2/24, `library-ladder` 6/24, `book-pile` 5/24 |
| Salle des reliques | `urn` 24/24, `chest` 15/24, `statue` 7/24, `candles` 10/24 |
| Crypte | `sarcophagus` 24/24, `coffin` 18/24, `candles` 16/24, `bones` 14/24 |
| Sanctuaire | `altar` 22/24, `brazier` 21/24, `statue` 14/24, `candles` 14/24, `urn` 5/24 |

### Forteresse naine

| Fonction | Objets présents |
|---|---|
| Salle des gardes | `table` 18/24, `barrel` 19/24 |
| Armurerie | `weapon-rack` 20/24 |
| Prison | `cell-bars` 1/24, `chains` 24/24 |
| Caserne | `bedroll` 78/88, `chest` 63/88 |
| Grande salle | `table-benches` 13/24, `statue` 24/24 |
| Forge | `forge` 21/24, `anvil` 20/24 |
| Entrepôt | `barrel` 87/88, `crate` 24/88 |
| Brasserie | `barrel` 24/24 |
| Cuisine | `table` 19/24, `barrel` 20/24 |
| Chapelle des ancêtres | `statue` 24/24, `altar` 12/24, `brazier` 9/24, `candles` 6/24 |
| Salle du trône | `throne` 16/16, `brazier` 13/16, `statue` 10/16, `chest` 9/16 |
| Trésor | `chest` 16/16, `coins` 0/16 |

### Repaire gobelin

| Fonction | Objets présents |
|---|---|
| Poste de garde | `crate` 24/24, `barrel` 17/24, `weapon-rack` 8/24, `bones` 8/24 |
| Dortoir | `firepit` 207/208, `bedroll` 163/208, `crate` 74/208, `bones` 31/208 |
| Garde-manger | `carcass` 20/24, `barrel` 12/24, `crate` 6/24, `bones` 14/24 |
| Chenil à loups | `cage` 24/24, `chains` 13/24, `bones` 8/24 |
| Salle des fêtes | `table-benches` 17/24, `firepit` 24/24, `barrel` 24/24, `bones` 20/24 |
| Cachot | `cell-bars` 6/24, `chains` 20/24, `bones` 2/24 |
| Hutte du chaman | `cauldron` 24/24, `totem` 22/24, `skull` 19/24, `candles` 12/24 |
| Salle du chef | `throne` 24/24, `brazier` 22/24, `firepit` 13/24, `skull` 9/24, `weapon-rack` 6/24, `chest` 8/24, `bones` 5/24 |
| Butin | `chest` 23/24, `coins` 0/24, `crate` 0/24, `barrel` 0/24 |

### Antre de dragon

| Fonction | Objets présents |
|---|---|
| Grotte d'entrée | `bones` 24/24 |
| Ossuaire | `bones` 150/152, `skull` 89/152 |
| Dortoir des kobolds | `bedroll` 142/152 |
| Réserve de proies | `carcass` 22/24, `chains` 14/24 |
| Couvée | `eggs` 24/24 |
| Trésor du dragon | `coins` 24/24, `chest` 24/24, `scorch` 24/24 |

### Tour de sorcier

| Fonction | Objets présents |
|---|---|
| Vestibule gardé | `statue` 24/24, `brazier` 9/24, `candles` 10/24 |
| Bibliothèque | `bookshelf` 176/208, `desk` 9/208, `candles` 26/208, `lectern` 70/208, `globe` 59/208, `library-ladder` 33/208, `book-pile` 28/208 |
| Laboratoire | `table` 15/24, `cauldron` 21/24, `shelf` 9/24, `urn` 8/24 |
| Réserve d'ingrédients | `shelf` 22/24, `barrel` 15/24, `urn` 7/24, `crate` 1/24 |
| Ménagerie | `cage` 24/24, `bones` 7/24 |
| Cercle d'invocation | `summoning-circle` 2/24, `candles` 23/24, `brazier` 12/24, `bookshelf` 8/24, `skull` 2/24 |
| Appartements | `bed` 17/24, `desk` 16/24, `chest` 18/24, `bookshelf` 6/24 |
| Observatoire | `telescope` 24/24, `desk` 15/24, `bookshelf` 6/24, `chest` 10/24 |
| Chambre forte | `chest` 24/24, `coins` 0/24, `urn` 0/24, `statue` 0/24 |

### Mine

| Fonction | Objets présents |
|---|---|
| Carreau d'entrée | `minecart` 24/24, `crate` 23/24, `barrel` 14/24, `tool-rack` 7/24 |
| Galerie d'extraction | `ore` 128/128, `boulder` 58/128, `minecart` 37/128 |
| Dépôt de minerai | `ore` 126/128, `minecart` 46/128, `crate` 31/128 |
| Réserve d'outils | `tool-rack` 21/24, `crate` 19/24, `barrel` 3/24 |
| Dortoir des mineurs | `table` 22/24, `bedroll` 15/24, `chest` 8/24 |
| Fonderie | `anvil` 24/24, `forge` 13/24, `barrel` 17/24, `ore` 8/24 |
| Puits de mine | `chasm` 12/24, `boulder` 23/24, `ore` 8/24 |
| Filon maudit | `crystals` 24/24, `skull` 7/24, `bones` 7/24 |

### Demeure elfique

| Fonction | Objets présents |
|---|---|
| Portique | `statue` 24/24, `tree` 14/24 |
| Jardin intérieur | `fountain` 18/24, `tree` 24/24, `statue` 14/24 |
| Salle des chants | `statue` 24/24, `candles` 14/24, `urn` 11/24 |
| Bibliothèque | `bookshelf` 23/24, `desk` 1/24, `candles` 1/24, `lectern` 8/24, `globe` 5/24, `library-ladder` 3/24, `book-pile` 4/24 |
| Bains | `urn` 24/24, `statue` 13/24 |
| Appartements | `bed` 236/249, `chest` 189/249, `desk` 99/249 |
| Salle du conseil | `round-table` 1/24, `statue` 21/24, `candles` 12/24 |
| Sanctuaire lunaire | `fountain` 16/24, `altar` 18/24, `tree` 17/24, `statue` 12/24, `candles` 6/24 |

### Flottille indépendantiste

| Fonction | Objets présents |
|---|---|
| Entrepôt de contrebande | `cargo-bale` 87/104, `crate` 45/104, `barrel` 11/104, `leaflet-table` 7/104 |
| Quai de transbordement | `moored-boat` 10/24, `dock-crane` 12/24, `crate` 15/24, `barrel` 4/24 |
| Voilerie | `sail` 15/104, `cloth-roll` 65/104, `pennant` 85/104 |
| Imprimerie clandestine | `printing-press` 9/24, `type-case` 17/24, `leaflet-table` 8/24 |
| Cale sèche clandestine | `careened-hull` 23/24, `ship-ribs` 24/24, `tool-rack` 23/24 |
| Conseil des équipages | `council-chart` 21/24, `ballot-box` 24/24 |
| Magasin aux doubles fonds | `false-rack` 39/96, `shelf` 78/96, `barrel` 41/96, `crate` 30/96 |

### Variantes et objets ajoutés

- **Catalogue observé hors recettes.** `barrel-full`, `barrel-remnant`, `bed-broken`, `bookshelf-broken`, `campfire`, `chart`, `chest-full`, `chest-remnant`, `coin-pile`, `coin-pile-full`, `coin-pile-remnant`, `coins-full`, `coins-remnant`, `crate-full`, `crate-remnant`, `desk-broken`, `flotsam`, `fur-bedroll`, `hand-press`, `loot`, `minecart-broken`, `ore-full`, `ore-remnant`, `pew-broken`, `rubble`, `shelf-broken`, `small-hull`, `table-broken`, `tool-rack-broken`, `urn-full`, `urn-remnant`, `weapon-rack-broken`.
- **Variantes du catalogue absentes du balayage.** `barrel-broken`, `crate-broken`, `statue-broken`, `urn-broken`.

## Résultat de l’implémentation

Les mesures d’origine ci-dessus servent de référence. Sur les mêmes 288 plans et 29 244 configurations de salles, les empreintes des objets restent distinctes et préservent les passages existants. Aucun des 4 133 cocons ne se retrouve sous du mobilier ou sous un cartouche déplacé. Aucun rail ne traverse l’empreinte d’un pilier. [Comparaison avant et après](../apercus-prototype/placement-avant-apres.png)

| Objet caractéristique | Avant | Après, variantes compactes comprises |
|---|---:|---:|
| Barreaux du château | 2/24 | 24/24 |
| Barreaux de la forteresse naine | 1/24 | 24/24 |
| Barreaux du cachot gobelin | 6/24 | 24/24 |
| Cercle d’invocation | 2/24 | 24/24 |
| Table ronde du conseil elfique | 1/24 | 24/24 |
| Quai avec au moins une ouverture dans l’eau | 22/24 | 0/24 |

Sur les 24 quais (graines `revue-placement-0` à `revue-placement-23`, réglages du lieu Flottille), vingt reçoivent une embarcation, dont quatre compactes, et douze d’entre elles leur grue. Les quatre autres gardent une bitte d’amarrage : l’un n’a qu’une case d’eau, les trois autres ont toute leur eau sous le numéro ou sa marge. Le décompte est le même dans les six états (dont Sous blocus, retiré depuis). Avant cette passe, la même mesure donnait sept embarcations sur 24 (six sous les toiles d’araignée), dont une compacte, et dix-sept bittes. Quand la paire embarcation et grue ne tient pas, le numéro quitte le centre pour un angle de la rive sèche. Si cela ne suffit pas, l’embarcation accoste seule, au besoin contre un seuil : une case d’eau ne sert pas au passage. Le chemin sec entre les ouvertures reste garanti dans tous les cas. Dans trois quais irréguliers, les cases partielles séparent déjà des ouvertures sur le plan nu. Le décor préserve leurs composantes existantes.

## Composition des pièces après la revue

- **Château, Forteresse naine, Repaire gobelin et Tour de sorcier.** Les réserves de trésor posent le butin avant les accessoires et privilégient les coffres proches. Le Château donne aussi la priorité au râtelier au poste de garde, et la Forteresse naine à l’autel dans la chapelle des ancêtres.
- **Crypte et Temple.** La nécropole réserve le grand axe, les caveaux étroits acceptent une niche funéraire, et la tombe du seigneur réserve l’accès au sarcophage. Dans la nef, l’autel privilégie un mur d’extrémité et les bancs lui font face autour de l’allée. Le réfectoire peut recevoir une table compacte.
- **Caverne et Antre de dragon.** Les nids et les gouffres gardent leur silhouette dans une case. Les champignons poussent par groupes et les œufs forment une ponte. Le trésor du dragon laisse une allée sur son grand axe.
- **Égouts et Demeure elfique.** Les vannes privilégient un accès depuis l’entrée, les contrebandiers posent leur table avant le stock, et les bains gardent un chemin sec. Les arbres du jardin se placent autour de la fontaine.
- **Mine et ateliers.** Les wagonnets privilégient les cases où une longueur de rail est disponible. La forge et l’enclume forment un poste de travail. Dans le laboratoire, le chaudron et les étagères privilégient les emplacements proches de la table.
- **Flottille et états.** Les petits ateliers disposent de variantes de pavillon et de table. Les braseros d’appoint dépendent de la fonction de la salle. Les torches évitent l’eau, y compris dans les couloirs, et l’éclairage pouvait rester allumé sous blocus, état retiré depuis. Les débris flottants se placent en priorité le long des parois.

[Aperçus de six compositions](../apercus-prototype/composition-salles.png)

Les mêmes 288 plans ont été rejoués dans les six états (dont Sous blocus, retiré depuis). Sur 29 244 configurations de salles, aucune empreinte ne coupe une ouverture, aucun passage sec des quais ou des bains n’est dégradé et aucune torche n’occupe une case d’eau.

## Réserve secrète du magasin

Un essai ajoutait au seul plan MJ un réduit de 3 × 3 cases, une porte secrète et des coffres derrière le râtelier. Il a été retiré : le MJ et les joueurs doivent partager une seule géométrie, sans salle ni porte propre à l’une des vues. La cache reste un dessin du meuble. Le râtelier à double fond (`false-rack`) est dessiné fermé sur le plan joueur, les PDF Grand format et Salles, les images et les SVG, et ouvert, cache visible, dans l’aperçu interactif et le PDF Plan MJ. Les deux vues ont les mêmes salles, portes et objets ; un test le vérifie dans `tests/flotilla.test.ts`.
