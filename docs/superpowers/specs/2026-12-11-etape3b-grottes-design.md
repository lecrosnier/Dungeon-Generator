# Étape 3b — Grottes, caverne ouverte, mode mixte, portes de passage et barricades : conception

## 1. Intention

L'étape 3b ajoute les plans souterrains naturels. L'utilisateur imagine « un complexe de grottes naturelles, connectées par des boyaux, ou qui s'intersectent pour former de grandes salles », avec des « parties creusées et aménagées par des locaux (gobelins ou kobolds) ». Il garde la philosophie de 3a : un plan prêt en un clic, puis des retouches au clic sans toucher au plan.

Trois prototypes jetables ont été montrés (aperçus `apercus-prototype/etape3b-proto-*.png`). Retours de l'utilisateur :

- **Chapelet** (grottes irrégulières reliées par des boyaux sinueux, certaines fusionnées en grandes salles) : « j'aime beaucoup ».
- **Mixte** (chapelet + salles taillées reliées par des galeries droites) : « j'aime beaucoup ».
- **Caverne ouverte** : intéressante, mais la première version était trop rectangulaire. La seconde (union de grandes formes rondes, creusée de l'intérieur, avec quelques grottes isolées reliées par des boyaux) : « très bien », « la combinaison entre ce grand espace ouvert et quelques salles isolées est très bien ».
- Défaut relevé : dans un exemple, une grotte n'était pas reliée au reste. Toute salle doit être accessible.

Demandes sur les passages (validées par l'utilisateur) :
- pouvoir mettre des portes **dans les couloirs** (boyaux, galeries, et couloirs des donjons classiques), par pourcentage à la génération et au clic ;
- une porte doit **réellement boucher** le passage ; un passage trop large est scellé par une **barricade** (mur en bois) ;
- au clic, la rotation d'un emplacement de passage comprend « aucune porte » (passage ouvert) ;
- l'**entrée** du donjon doit exister dans les grottes.

Approche retenue par l'utilisateur : **A, grottes dans le générateur actuel, sur la grille de cases** (§3).

Point d'arrêt : une fois le dessin des grottes en place (chapelet, caverne, mixte, dans les quatre styles) et avant les portes de passage, barricades et clics, des images sont montrées à l'utilisateur pour validation.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Trois nouveaux modes dans « Formes des salles » : **Grottes** (chapelet), **Caverne** (caverne ouverte + grottes isolées), **Mixte** (grottes + salles taillées).
- Contours de grotte lisses et organiques, dans les quatre styles et tous les exports.
- Portes de passage : emplacements dans les couloirs et à la bouche des boyaux ; pourcentage à la génération ; rotation au clic incluant « aucune » et « barricade ».
- Une porte bouche toujours tout le passage (porte + barricade si le passage fait plus d'une case).
- Entrée du donjon dans tous les modes.
- Toute salle accessible depuis l'entrée (invariant existant, étendu).
- Grandes salles (salle de boss) en nombre choisi, dans tous les modes (§5.7).

**Non-objectifs (3b)**
- Style symétrique (temple, manoir) et donjons multi-niveaux avec escaliers cohérents : annoncés par l'utilisateur pour plus tard. 3b ne doit pas les empêcher (positions absolues en cases, pas d'hypothèse « un seul niveau » nouvelle).
- Eau, gouffres, stalagmites décoratives, décor de thème → étape 5.
- Clés liées à la progression → étape 4.
- Édition libre du plan.

**Anti-objectifs**
- Une salle inaccessible, ou une porte à côté de laquelle on peut passer.
- Que retoucher une porte de passage modifie le plan.
- Que les plans Rectangulaires et Variées existants changent (même seed ⇒ même plan, même rendu).
- Des grottes qui « sentent la grille » : escaliers de cases visibles dans les contours.

## 3. Approches considérées

| Approche | Principe | Pour | Contre |
|---|---|---|---|
| **A. Grottes sur la grille (retenue)** | Une grotte est une salle dont la forme est un ensemble de cases ; les boyaux sont des couloirs (1–2 cases de large) ; la caverne ouverte est un ensemble de zones-salles contiguës. Le dessin lisse les cases en contours arrondis. | Réutilise croissance, nombre de salles, contrôle des connexions, portes sur cases, retouches, lien, exports, pages par salle ; mode mixte quasi gratuit. Le prototype de caverne, déjà sur demi-cases, était le plus organique. | Méandres des boyaux à la case près (atténué par le lissage). |
| B. Formes libres continues | Grottes et boyaux en formes continues sans grille (prototype chapelet tel quel). | Liberté totale de forme. | Portes, largeurs de passage, numéros, pages, clics, connexions à réécrire ; mélange avec les salles taillées délicat ; ~2× plus de travail. |
| C. Générateur de grottes séparé | Nouveau pipeline complet. | — | Tout en double. Écartée d'emblée. |

## 4. Modèle

- `GenerationParams.roomShapes` : `'rect' | 'varied' | 'caves' | 'cavern' | 'mixed'`. URL `shapes=caves|cavern|mixed`.
- Nouvelle forme `RoomShape` : `{ kind: 'cave'; rect: Rect; cells: Point[] }` (cases absolues, triées y puis x, 4-connexes, sans trou intérieur d'une case isolée). `shapeCells` la renvoie telle quelle ; pas d'emplacements de porte de salle (`shapeDoorSlots` vide) : une grotte communique par ses boyaux.
- `Corridor` gagne `style: 'built' | 'cave'` (défaut `built` pour l'existant) ; un corridor `cave` peut faire 1 ou 2 cases de large et serpenter.
- `Connection.via` gagne `{ kind: 'open' }` : deux zones contiguës d'une même grotte ou caverne, sans mur ni porte entre elles.
- `DoorKind` gagne `'barricade'` (passage scellé, sans porte) et `'none'` (emplacement de passage vide). `Door` gagne `passage?: { width: number }` pour les emplacements de passage (§7) ; une porte de salle n'a pas ce champ.
- Les emplacements de passage sont des `Door` présents dans le `Level` même quand ils sont vides (`kind: 'none'`), pour avoir des identifiants stables (clics, lien `dk`).
- **Numérotation** : les emplacements de passage reçoivent des identifiants après toutes les portes existantes (porte extérieure comprise), pour que les liens `dk` de 3a restent valides.
- `GENERATOR_VERSION` : inchangée tant que les plans Rectangulaires/Variées sont identiques ; si l'ajout des emplacements de passage aux couloirs existants change le `Level`, les empreintes de régression `hashDungeon` sont mises à jour mais le tracé et le rendu restent identiques (le concepteur choisit s'il faut passer à 3 ; à justifier).
- Nouveaux tirages sur des sous-flux dédiés : `fork('caves')` (formes de grotte, caverne), `fork('passages')` (portes de passage). Aucun tirage supplémentaire dans `layout`, `kinds`, `loops`, `shapes`, `doorKinds` pour les modes existants.

## 5. Génération des grottes

### 5.1 Grottes (chapelet)
- Croissance depuis l'entrée, comme aujourd'hui, mais chaque salle est une grotte : forme de base ronde ou elliptique déformée (rayon ≈ 2,5–5,5 cases, ellipse 0,8–1,25, bord bruité par quelques harmoniques), rasterisée en cases (case gardée si son centre est dedans).
- Liaison parent → enfant : un **boyau** (corridor `cave`) sinueux de 1 à 2 cases de large, longueur ≈ 3–8 cases, qui part de la paroi du parent et atteint la paroi de l'enfant.
- **Fusion** : ≈ 22 % des enfants naissent en chevauchant leur parent (centres à 0,55–0,75 × somme des rayons). Les deux restent deux salles numérotées, reliées par une connexion `open` ; le dessin ne trace aucun mur entre elles (le contour suit la frontière sol/roche). L'utilisateur n'a pas objecté aux deux numéros dans une grande salle fusionnée (prototype).
- Boucles : quelques boyaux supplémentaires entre grottes proches, selon « Taux de boucles ».
- Règle d'espacement : une case de roche au moins entre deux espaces non reliés (grottes, boyaux), comme la règle actuelle d'une case de mur.

### 5.2 Caverne
- Forme globale : union de cercles déformés (rayons ≈ 6–12 cases ; environ 10 cercles pour ≈ 15 zones, le nombre croît avec le nombre de zones) qui se chevauchent (chaîne : chaque cercle centré à 0,5–0,7 × somme des rayons d'un cercle précédent).
- Intérieur creusé par automate cellulaire à la **demi-case** (remplissage initial ≈ 46 % de roche, 6 itérations, règle « roche si ≥ 5 voisins sur 9 »), roche forcée hors de l'union de cercles ; seule la plus grande composante de vide est gardée. Les piliers de roche naturels restent.
- La caverne est ramenée en cases (une case est du sol si au moins 2 de ses 4 demi-cases le sont) puis **découpée en zones** numérotées : graines aux maxima de distance à la roche, espacées d'au moins ≈ 9 cases, partage des cases par croissance simultanée depuis les graines. Chaque zone est une salle `cave` ; les zones voisines sont reliées par des connexions `open`. Le nombre de zones découle de la taille de la caverne.
- Grottes isolées : 3–6 grottes (forme 5.1) hors de la caverne, chacune reliée par un boyau qui est **prolongé jusqu'à toucher le sol de la caverne** (correction du défaut du prototype).
- « Nombre de salles » : nombre total visé (zones + grottes isolées), il a priorité. Grottes isolées : min(6, max(0, ⌊total/5⌋)), au moins 1 dès 6 salles ; le reste en zones. Le nombre de cercles et leurs rayons **croissent avec le nombre de zones voulu** (l'espacement de ≈ 9 cases entre zones impose environ 10 cercles pour ≈ 15 zones ; au-delà on ajoute des cercles), pour atteindre jusqu'à 60 salles. Écart ⇒ avertissement `rooms-short` existant (choix du concepteur).

### 5.3 Mixte
- Chapelet (5.1) où ≈ 35 % des salles (choix du concepteur, valeur fixe en 3b) sont des **salles taillées** des formes Variées de 3a (rectangle, ronde, octogone, L, croix).
- Entre deux grottes : boyau. Dès qu'une salle taillée est concernée : **galerie** (corridor `built`, 1 case, droite ou coudée, comme les couloirs actuels) avec porte de salle normale côté salle taillée (types tirés par `doorMix`) ; côté grotte, la galerie débouche librement.
- Le « Nombre de salles rondes » de 3a s'applique aux salles taillées.

### 5.4 Entrée
- Tous les modes de grotte : la salle d'entrée est une grotte (ou une zone de caverne) placée selon le réglage « Entrée » existant ; un court boyau sort jusqu'au bord, marqué de la flèche d'entrée actuelle.
- La porte extérieure (`outside: true`) de ces modes est aussi un emplacement de passage (`passage` renseigné, `kind: 'none'` par défaut) : elle devient cliquable et suit la rotation de passage (§7.4), uniquement dans les modes de grotte (choix du concepteur). Dans Rectangulaires et Variées, la porte extérieure reste non cliquable comme en 3a.

### 5.5 Réglages existants dans les modes de grotte (choix du concepteur)
- « Connexion préférée » et « Nombre de couloirs » sont grisés et ignorés en Grottes, Caverne et Mixte (les liaisons sont des boyaux ou des galeries selon §5.1–5.3) ; l'avertissement `corridors-off` n'y est jamais émis. « Taux de boucles » et « Nombre de salles » s'appliquent.

### 5.6 Invariants (étendus)
- Toute salle est accessible depuis l'entrée par les connexions (directes, couloir, open).
- Les cases d'une grotte, d'un boyau et des zones sont disjointes ; une case de roche au moins sépare deux espaces non reliés.
- Chaque emplacement de passage traverse exactement le passage, d'une paroi à l'autre (§7.1).
- Tests de mutation pour chaque nouvel invariant, comme en 3a.

### 5.7 Grandes salles (tous les modes, demande utilisateur)
- Réglage « Grandes salles » : nombre 0–3 (défaut 0, URL `big`) et taille **grande** (≈ 10–14 cases de côté) ou **très grande** (≈ 15–20 cases) (défaut grande, URL `bigs=l|xl`).
- Forme selon le mode :
  - Rectangulaires : grand rectangle ;
  - Variées et salles taillées du Mixte : rectangle, octogone, croix ou ronde ; seules les grandes salles rondes dépassent 9 cases (diamètres impairs 11–15 pour grande, 17–19 pour très grande) ;
  - Grottes : très grande grotte (forme 5.1 à l'échelle) ;
  - Caverne : grande grotte isolée reliée par un boyau.
- Placement loin de l'entrée (fin de parcours : parmi les dernières salles posées par la croissance, sur une branche profonde ; le concepteur précise la règle). Elles comptent dans « Nombre de salles », qui garde la priorité.
- Impossible à loger ⇒ nouvel avertissement `big-short` (placées / demandées), sur le modèle de `round-short`.
- Piliers au clic : disponibles dans les grandes salles taillées ; pas dans les grandes grottes.
- Tirages : sous-flux dédié `fork('big')` ; avec `big=0`, aucun tirage, plans existants inchangés.
- Le modèle n'a pas besoin de marquer la salle comme « boss » en 3b ; l'étape 4 pourra s'appuyer sur la taille ou un rôle ajouté plus tard.

## 6. Dessin des grottes

- Les cases de grotte, de boyau et de zone forment un champ de sol ; le contour est obtenu par **marching squares sur un champ lissé** (flou sur les cases, échantillonné à ≤ 0,25 case), puis légèrement bruité pour l'aspect « encre ». Les murs encrés, le sol, la grille et la roche hachurée suivent ce contour, dans les quatre styles (épaisseurs de mur existantes).
- Un boyau de 1 case reste au moins ≈ 0,8 case de large une fois dessiné.
- Les cases de sol partiellement hors du contour dessiné sont traitées comme les cases partielles des salles rondes de 3a (dessinées en roche, grille coupée au contour).
- **Autour d'un emplacement de passage occupé** (porte ou barricade, y compris la porte d'entrée d'une grotte), **le contour suit les bords de case** sur une case de part et d'autre (jambages droits), pour que porte et barricade bouchent exactement l'ouverture. Un emplacement vide garde le contour organique ; le contour change donc localement au clic (décision R6).
- Les salles taillées (mode mixte) et les galeries gardent le dessin actuel ; la jonction galerie–grotte se fait sans marche visible.
- Les numéros des zones et des grottes sont posés au point le plus éloigné de la roche.
- **Limite de zone** (décision utilisateur, option A) : entre deux salles reliées par une connexion `open` (zones de caverne, grottes fusionnées), une fine ligne pointillée, plus légère que la grille, suit la frontière de cases (lissée comme les murs), sur le plan comme sur les pages. Option « Limites de zone » du panneau « Rendu » : Discrètes (défaut) ou Marquées, URL `zb=1` (décision R5). Elle s'arrête aux parois.
- Export « une salle par page » : une zone ou une grotte fusionnée a sa page ; le cadrage et le masque suivent ses cases, et sa limite pointillée y est dessinée là où le sol continue.
- Déterminisme : même entrée ⇒ SVG identique, nombres à 2 décimales.
- Piliers (3a) : non proposés dans les grottes et zones (elles ont leurs piliers naturels) ; toujours proposés dans les salles taillées.

## 7. Portes de passage et barricades

### 7.1 Emplacements
- **Couloirs `built`** (donjons classiques et galeries du mixte) : **un emplacement par segment droit** d'au moins 3 cases, sur sa case du milieu (pas sur une case voisine d'une porte de salle ni d'un coude). Largeur 1. Choix du concepteur : un emplacement par segment suffit et garde l'aperçu lisible.
- **Boyaux** : un emplacement à chaque bouche (là où le boyau rejoint une grotte ou la caverne) et un au point le plus étroit ; largeur = largeur du boyau à cet endroit (1 ou 2), mesurée perpendiculairement.
- Entre zones `open` : pas d'emplacement (trop large).
- Deux emplacements ne sont jamais adjacents.

### 7.2 Dessin
- Largeur 1 : la porte seule, avec le symbole de son type (3a).
- Largeur 2 et plus : la porte occupe une case, une **barricade** de planches comble le reste d'une paroi à l'autre.
- Type `barricade` : planches sur toute la largeur, sans porte.
- Type `none` : rien n'est dessiné.
- Planches : traits épais irréguliers en travers, distincts du mur encré, adaptés à chaque style.

### 7.3 Génération
- Nouveau réglage « Portes de passage » (pourcentage 0–100, défaut 0, URL `pd`) : part des **boyaux et couloirs** qui reçoivent une porte, sur un de leurs emplacements (bouche de préférence pour un boyau, milieu pour un couloir). Le type suit `doorMix` ; une arche tirée sur un passage (boyau, couloir ou galerie) devient normale : aucune arche sur un emplacement de passage (décision R3). La barricade seule n'est pas générée (clic seulement).
- Dans les modes de grotte, défaut 0 : les grottes restent ouvertes (décision antérieure : portes de grotte désactivées par défaut, activables).
- Tirages dans `fork('passages')`.

### 7.4 Retouche au clic
- Clic sur un emplacement de passage : aucune → normale → verrouillée → secrète → herse → barricade → aucune.
- Clic sur une porte de salle : cycle 3a inchangé (normale → verrouillée → secrète → herse → arche).
- Dans l'aperçu interactif, un emplacement vide est signalé au survol (zone cliquable, info-bulle « Ajouter une porte »).
- Lien : clé `dk` existante, lettres étendues : `x` (aucune), `b` (barricade) en plus de `n l s p a`. Une entrée `dk` égale au type généré est conservée quand elle est lue depuis l'URL (comme en 3a) ; seul un clic qui revient au type généré la retire.

## 8. Interface et URL

- « Formes des salles » : Rectangulaires, Variées, Grottes, Caverne, Mixte.
- « Portes de passage » : curseur 0–100 %, dans la sous-section « Portes » de 3a.
- « Grandes salles » : nombre (0–3) et taille (Grande / Très grande ; grisée à 0 grande salle).
- « Limites de zone » (panneau « Rendu ») : Discrètes / Marquées.
- Aide de l'aperçu : mentionner le clic sur un passage.
- URL : `shapes=caves|cavern|mixed`, `pd=<0–100>`, `big=<0–3>`, `bigs=l|xl`, `zb=1` (limites de zone marquées ; omis par défaut), lettres `dk` étendues. Valeurs invalides ignorées (défauts), sans erreur.
- Effacement des retouches : `pd` ne change pas le plan (disposition), comme `doorMix`, mais une porte posée change localement le contour dessiné (jambages droits, R6) ; il est exclu de la clé de génération, et le changer garde les retouches.

## 9. Contraintes

- Aucune dépendance ajoutée. Pas d'accès au DOM dans `src/core`, `src/gen`, `src/render`, `src/export/pages.ts`, `src/export/clip.ts`.
- Rectangulaires et Variées : même seed ⇒ même plan et même rendu octet pour octet qu'en 3a, pour le rendu statique et les exports. L'aperçu interactif peut gagner les zones cliquables des nouveaux emplacements de passage.
- Performance : caverne de 40 zones + 6 grottes isolées : génération < 300 ms et `renderLevel` < 300 ms en Node ; page PDF < 1 s.
- Tout texte visible via `t()` ; identifiants en anglais, textes en français ; commits en français.

## 10. Laissé au concepteur

- Bruit exact des formes de grotte, noyau de lissage, amplitude du tremblé.
- Mesure de la largeur d'un boyau et choix du point le plus étroit.
- Dessin précis des planches de barricade dans chaque style.
- Décision sur `GENERATOR_VERSION` (§4), avec justification.
- Découpage en tâches, avec le point d'arrêt visuel après le dessin des grottes.
