# Étape 3a — Formes de salles, salles rondes, piliers et types de portes : conception

## 1. Intention

L'étape 3 apporte la variété des plans : des salles qui ne sont plus toutes rectangulaires, des portes de plusieurs sortes, des piliers. Elle est découpée en deux plans successifs (validé par l'utilisateur) :

- **3a (ce document)** : préparation du générateur aux formes non rectangulaires (dettes de l'étape 1), formes variées, nombre imposé de salles rondes, piliers choisis au clic, types de portes en pourcentage et retouche au clic.
- **3b (plus tard)** : complexe de grottes et mode mixte grottes + salles, avec portes de grotte optionnelles. L'aspect des grottes se jugeant à l'œil, 3b commencera par un prototype jetable montré à l'utilisateur.

Pourquoi : l'utilisateur veut « un donjon tout prêt en un clic, ou personnalisé à volonté ». La génération automatique donne un plan complet (formes, types de portes) ; les retouches au clic (piliers, type d'une porte) permettent de l'adapter à une scène sans toucher au plan.

Point d'arrêt : comme à l'étape 2, les nouvelles formes et les symboles de portes n'ont pas été prototypés. Une fois leur rendu en place, et avant de construire les retouches au clic, des images d'exemple (chaque forme, chaque type de porte, dans les quatre styles) sont montrées à l'utilisateur pour validation.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Mode de formes « Rectangulaires » (actuel) et « Variées » (rectangles, rondes, octogonales, en L, en croix).
- Nombre de salles rondes imposé, dans les deux modes.
- Piliers dans une ou plusieurs salles, ajoutés/retirés au clic dans l'aperçu, présents dans tous les styles et exports.
- Types de portes : normale, verrouillée, secrète, herse, arche ; pourcentages par type ; retouche d'une porte au clic.
- Dettes de l'étape 1 réglées avant tout ajout (§4).

**Non-objectifs (3a)**
- Grottes, complexe de grottes, mode mixte, portes de grotte → 3b.
- Clés, portes verrouillées liées à la progression (« la clé est dans la salle 7 »), boss → étape 4.
- Mobilier et décor de thème → étape 5. Les piliers ne sont pas du décor de thème : ils sont choisis par l'utilisateur.
- Édition libre du plan (déplacer une salle, dessiner un mur).

**Anti-objectifs**
- Qu'ajouter des piliers ou changer une porte modifie le reste du plan.
- Une salle ronde dessinée en escalier « pixel », ou des blancs entre un mur courbe et les hachures.
- Une porte secrète tirée automatiquement sur le seul chemin vers une salle.
- Casser les liens de l'étape 2 sans prévenir (voir §7).

## 3. Approches considérées

| Approche | Principe | Pour | Contre |
|---|---|---|---|
| **A. Générateur en cases, dessin à la vraie forme** ✅ (choisie) | Chaque salle connaît ses cases (occupation, collisions, portes, couloirs, invariants) et son contour exact (cercle, pans à 45°…) ; le rendu trace le contour exact. | Générateur et contrôles inchangés dans leur principe ; aspect des plans OSR (salle ronde bien ronde sur la grille). | Rendu à ajuster aux formes ; portes des salles rondes à placer là où le cercle touche la grille. |
| B. Tout en cases, contours en escalier | Rien ne change au rendu, qui suit déjà tout ensemble de cases. | Le plus simple. | Salles rondes crénelées, jure avec le style encré. Écartée. |
| C. Géométrie vectorielle partout | Polygones dans le générateur. | Précision. | Réécriture du générateur, des collisions et des contrôles. Écartée. |

## 4. Préparation du générateur (dettes de l'étape 1)

À faire en premier. Les points 2 à 4 ne changent aucun plan produit (empreintes `hashDungeon` identiques avant/après sur un jeu de seeds) ; le point 1 change volontairement des plans :

1. **Validation des portes unifiée** : la croissance (`layout.ts`) autorise deux portes côte à côte, les boucles (`loops.ts`, `doorIsFree`) l'interdisent. Une seule règle, `FloorMap.canPlaceDoor`, utilisée partout : **la plus stricte** (pas de porte 4-adjacente à une autre porte, hors portes de la même connexion) — choix du concepteur : deux portes collées sont laides et ambiguës sur un plan. Des plans de croissance changent donc : `GENERATOR_VERSION` passe à 2 (voir §7.4). Cette étape se fait dans une tâche isolée, après les points 2 à 4, pour que le reste du refactor soit vérifié à empreinte constante.
2. **Code spécifique aux rectangles isolé** derrière une abstraction de forme de salle : cases occupées, emplacements de porte possibles par côté, centre du cartouche. Concernés aujourd'hui : `wallCell`, `rectBeyond`, `DraftRoom.rect`, `firstDirect`/`rectOf` dans `loops.ts`, `finalize.ts`, et côté rendu/export `rectCells(room.shape.rect)` dans `render/geometry.ts`, `parts/doors.ts`, `parts/labels.ts`, `export/pages.ts`.
3. **Tests de mutation** commités pour `checkInvariants` (chaque invariant cassé volontairement est détecté).
4. `generate()` valide ou normalise ses paramètres aux bornes.

## 5. Formes de salles

### 5.1 Modes

Paramètre de génération « Formes des salles » : **Rectangulaires** (défaut, comportement actuel) ou **Variées**. (3b ajoutera « Complexe de grottes » et « Mixte ».)

En mode Variées, chaque nouvelle salle tire sa forme. Proportions (choix du concepteur, ajustables au point d'arrêt) : rectangle 50 %, ronde 15 %, octogonale 15 %, en L 10 %, en croix 10 %. La salle d'entrée peut prendre n'importe quelle forme.

### 5.2 Formes (dans des cases)

Toutes les formes s'inscrivent dans un rectangle englobant de cases ; une case est « de la salle » si elle fait partie de la forme selon les règles ci-dessous. Tailles (choix du concepteur) :

- **Rectangle** : 3 à 8 de côté (actuel).
- **Ronde** : diamètre impair d = 7 ou 9 cases (décision au point d'arrêt : plus de 5 ; impair pour qu'une porte tombe au milieu de chaque côté). Contour exact : cercle de rayon d/2 centré sur le rectangle englobant d×d, donc tangent au bord extérieur des cases du milieu de chaque côté. Cases de la salle (occupation, collisions) : celles dont le centre est dans ce cercle. Les morceaux de ces cases qui dépassent du cercle sont dessinés comme de la roche ; le sol et la grille sont découpés au cercle.
- **Octogonale** : carré de 5 à 9 ; les coins sont retirés en escalier (triangles de k cases, k ≈ un tiers du côté) pour l'occupation ; le contour exact est la diagonale qui passe par les coins extérieurs des marches, et la moitié de case coupée est dessinée comme de la roche.
- **En L** : rectangle englobant de 5 à 8 ; une encoche rectangulaire retirée dans un coin (chaque bras ≥ 2 cases de large).
- **En croix** : rectangle englobant de 5 à 9 ; quatre encoches retirées aux coins (bras ≥ 3 cases de large).

Les règles du générateur restent celles de l'étape 1 sur les cases : une case de mur entre deux espaces (voisinage 8), couloirs d'une case.

**Formes impossibles à poser** (choix du concepteur) : la forme est tirée à chaque essai de placement, avant l'essai. Le nombre de salles prime : en mode Variées, un essai raté retire une nouvelle forme au suivant. Pour les salles rondes imposées (§5.4), une salle ronde « due » est tentée sur la moitié des essais d'un parent ; si elle échoue, l'essai continue avec une autre forme et la ronde reste due pour la salle suivante. Les salles rondes sont donc au mieux, avec avertissement si le compte n'est pas atteint.

### 5.3 Portes sur les formes

Chaque forme fournit ses **emplacements de porte** : cases de mur adjacentes (4-voisinage) à une case de la salle, avec la direction sortante sur un axe. Une porte n'est posée que sur un mur droit :
- rectangle : tout le long des côtés, hors coins (actuel) ;
- ronde : les cases du milieu de chaque côté du rectangle englobant, là où le cercle touche la grille ;
- octogonale : les côtés droits (pas les pans coupés) ;
- L et croix : les côtés droits extérieurs des bras.

### 5.4 Salles rondes en nombre imposé

Paramètre « Salles rondes » : **Auto** ou un **nombre N** (0 à nombre de salles). Disponible dans les deux modes.
- Auto : 0 en mode Rectangulaires ; tirage selon les proportions en mode Variées.
- N : exactement N salles rondes, les autres salles suivant le mode (rectangles, ou formes variées hors ronde). Les salles rondes sont réparties dans l'ordre de croissance, pas toutes au début. Si moins de N peuvent être posées, avertissement (« N salles rondes demandées, M posées »), comme pour les salles manquantes.

### 5.5 Dessin des formes

- Le contour dessiné suit la vraie forme : vrai cercle pour la ronde, pans à 45° pour l'octogone, angles droits ailleurs. Les murs gardent le tremblé du style.
- Le sol (aplat blanc) et la grille sont découpés à la vraie forme.
- Entre le mur courbe ou oblique et les cases de roche voisines, il ne reste aucun blanc : la roche (hachures, aplat de Sobre, bleu du Plan bleu, roche grisée) va jusqu'au mur.
- Distances et poches de roche (étape 2) continuent d'être calculées sur les cases.
- Cartouche : au centre du rectangle englobant si cette case est dans la salle, sinon sur la case de la salle la plus proche de ce centre (cas du L).
- Pages de salle (export) et filtres de sol utilisent les cases de la salle au lieu du rectangle.

## 6. Piliers

- **Sélection** : un clic sur une salle dans l'aperçu ajoute des piliers, un second clic les retire. Plusieurs salles possibles. Curseur « main » et info-bulle au survol (« Ajouter des piliers » / « Retirer les piliers »).
- **Salle trop petite** : en dessous de 5×5 (rectangle englobant), le clic ne fait rien et l'info-bulle dit « Salle trop petite pour des piliers ».
- **Disposition automatique** (déterministe, sans aléa) :
  - rectangle et formes à angles droits : une rangée de piliers le long du grand axe si le petit côté vaut 5 ou 6, deux rangées au-delà ; piliers sur les centres de cases, un toutes les 2 cases, à 1 case des murs ;
  - ronde et octogonale : un cercle de piliers à mi-chemin entre le centre et le mur, 6 ou 8 selon la taille ;
  - jamais sur une case de cartouche, ni sur une case adjacente à une porte.
- **Dessin** : petit carré ou disque plein (environ 0,5 case), couleur d'encre du style (bleu foncé pour le Plan bleu), dans tous les styles et tous les exports.
- **Lien** : la sélection va dans l'URL (`pil=3,7`). Elle ne fait pas partie de la génération : même seed et mêmes réglages donnent le même plan, piliers ou non.
- **Effacement** : la sélection est vidée quand le plan change (seed, nombre de salles, connexion, couloirs, entrée, boucles, formes, salles rondes). Changer le style, la grille ou les pourcentages de portes la conserve. Un identifiant invalide dans l'URL (salle inexistante ou trop petite) est ignoré sans erreur.

## 7. Portes

### 7.1 Types et symboles

Normale (actuel), **verrouillée**, **secrète**, **herse**, **arche** (passage ouvert sans battant). Symboles dans la convention des plans OSR (choix du concepteur, validés au point d'arrêt) :
- verrouillée : la porte normale avec une petite marque de serrure (trou de serrure ou cadenas stylisé) ;
- secrète : le mur dessiné continu à travers l'ouverture, avec une lettre « S » à cheval sur le mur ;
- herse : barreaux (rangée de points ou traits serrés) en travers de l'ouverture ;
- arche : ouverture sans battant, deux petits montants seulement.

La porte extérieure d'entrée reste toujours normale (avec sa flèche).

### 7.2 Pourcentages

Quatre réglages de génération : % verrouillées, % secrètes, % herses, % arches ; 0 % chacun par défaut (toutes normales, comme aujourd'hui) ; somme limitée à 100 % (l'interface empêche de dépasser) ; le reste est normal.
- Les types sont tirés **après** le plan, sur un sous-flux aléatoire dédié (`fork('doorKinds')`) : changer un pourcentage ne déplace aucune salle. Les types tirés font partie du `Dungeon` généré (`Door.kind`, couverts par `hashDungeon`) ; les retouches (§6, §7.3) n'en font pas partie : elles sont appliquées par-dessus, au rendu et à l'export.
- Le pourcentage s'applique au nombre total de portes intérieures (porte extérieure exclue), arrondi.
- Les portes **secrètes** ne sont tirées que parmi les portes des connexions de boucle (jamais le seul chemin vers une salle). Si les boucles n'en offrent pas assez, on en pose le maximum et un avertissement l'indique (« N portes secrètes demandées, M possibles »).
- Les deux portes d'un couloir sont tirées indépendamment.

### 7.3 Retouche au clic

- Un clic sur une porte dans l'aperçu fait tourner son type : normale → verrouillée → secrète → herse → arche → normale. Info-bulle au survol avec le type actuel.
- En retouche, toute porte intérieure peut devenir secrète, même sur le seul chemin : c'est le choix du MJ. La porte extérieure n'est pas cliquable.
- Les retouches vont dans l'URL (`dk=12:s,15:l`, lettres n/l/s/p/a) et priment sur le tirage des pourcentages. Mêmes règles d'effacement que les piliers (§6) ; changer les pourcentages ne les efface pas.

### 7.4 Liens existants

L'unification des règles de portes (§4.1) change des plans : `GENERATOR_VERSION` passe à 2, et le mécanisme d'avertissement existant (choix de l'utilisateur à l'étape 1) prévient à l'ouverture d'un ancien lien. Au-delà, les tirages nouveaux (formes, salles rondes, types de portes) utilisent des sous-flux dédiés : en mode Rectangulaires, sans salles rondes et à 0 % de chaque type, le plan ne dépend que des flux existants (une empreinte de référence par seed est fixée par un test après §4.1).

## 8. Interface et URL

Section génération, après « Taux de boucles » :
- « Formes des salles » : liste Rectangulaires / Variées.
- « Salles rondes » : case Auto + nombre (même présentation que « Nombre de couloirs »).
- Sous-section « Portes » : quatre curseurs 0–100 % (Verrouillées, Secrètes, Herses, Arches) ; la valeur maximale d'un curseur est réduite pour que la somme reste ≤ 100 %.

Aperçu : salles et portes cliquables (§6, §7.3). Une ligne d'aide sous l'aperçu : « Cliquez une salle pour ajouter des piliers, une porte pour changer son type. »

Nouvelles clés d'URL :

| Clé | Valeurs | Défaut | Nature |
|---|---|---|---|
| `shapes` | `rect`, `varied` | `rect` | génération |
| `round` | `auto` ou entier ≥ 0 | `auto` | génération |
| `dl`, `ds`, `dp`, `da` | entiers 0–100 (somme ≤ 100, sinon ramenés proportionnellement) | 0 | génération (types de portes) |
| `pil` | liste d'identifiants de salle | vide | retouche |
| `dk` | liste `id:lettre` | vide | retouche |

Valeurs invalides : défaut, sans erreur, comme à l'étape 2. Tout texte visible via `t()`.

## 9. Contraintes

- Stack, déterminisme et règles de l'étape 2 inchangés : même `(params, retouches, options de rendu)` ⇒ SVG identique octet pour octet ; nombres à 2 décimales au plus ; `src/core`, `src/gen`, `src/render`, `src/export/pages.ts` sans DOM.
- Aucune dépendance nouvelle.
- Performances : 60 salles en mode Variées avec piliers dans 10 salles restent sous les cibles de l'étape 2 (aperçu < 150 ms de rendu, page PDF < 1 s).
- Les exports (PDF, PNG, SVG) montrent formes, piliers et types de portes tels qu'à l'écran.

**Aperçu et exports** : les zones cliquables (attributs `data-room`, `data-door` ou calque dédié) ne sont produites que pour l'aperçu, via une option de `renderLevel` (`interactive`, fausse par défaut) ; les SVG exportés n'en contiennent pas. Le déterminisme s'entend à options égales.

## 10. Laissé au concepteur

Représentation interne des formes (union `RoomShape` étendue, fonctions par forme), façon exacte de combler l'espace entre mur courbe et roche, dessin précis des symboles de portes et des piliers, gestion des clics dans le SVG de l'aperçu (attributs `data-*` ou calque de zones cliquables), découpage en tâches. Les proportions de formes et tailles (§5) sont des choix du concepteur, révisables au point d'arrêt.
