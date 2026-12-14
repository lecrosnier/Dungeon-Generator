# Style symétrique (bâtiments) — conception

## 1. Intention

Le générateur actuel fait pousser des salles dispersées dans la roche, reliées par des couloirs : un donjon « organique », à la manière du donjon du mage fou. L'utilisateur veut, en option, des **bâtiments construits** : temple, manoir, château.

Ce qui doit frapper les joueurs, c'est la **logique d'organisation des pièces** : on imagine un grand bâtiment, avec peu d'espace perdu entre les pièces et un agencement qui se lit. Un **vide** dans le plan devient porteur de sens : les joueurs soupçonnent une pièce cachée et cherchent. Ce vide peut aussi être une cage d'escalier, la base d'une tour ou rien du tout.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Une option « Plan symétrique » qui produit un bâtiment : une emprise découpée en pièces séparées par des murs d'une case, en miroir autour d'un axe d'entrée.
- Des vides de quatre natures : pièce secrète, cage d'escalier, massif plein, vide sans explication.
- Tout l'existant suit sans changement : types de portes, portes de passage, piliers, thèmes, états, menu de fonction, exports, lien de partage.
- Préparer le multi-niveau : le générateur accepte une emprise imposée, et les cages d'escalier sont des points d'ancrage.

**Non-objectifs (cette étape)**
- La refonte de l'interface (projet suivant, demandé par l'utilisateur).
- Le multi-niveau lui-même : les escaliers ne mènent encore nulle part.
- Les écarts à la symétrie (aile effondrée, pièce ajoutée) : réglage possible plus tard.
- Les pièces en L dans les ailes.

**Anti-objectifs**
- Un donjon symétrique qui reste un semis de salles dans la roche : ce serait l'approche B, écartée.
- Un plan où les vides sont toujours des pièces secrètes : les joueurs ne doivent jamais en être sûrs.
- Changer le rendu ou les empreintes des plans non symétriques.

## 3. Approches

- **A. Découper une emprise de bâtiment (choisie par l'utilisateur).** Une emprise (rectangle, T, croix, U) est découpée en pièces par coupes droites successives, sur une moitié, puis reflétée. Pas d'espace perdu par construction ; tout le reste de l'application suit.
- **B. Faire pousser les salles par paires en miroir.** Réutilise la croissance actuelle, mais garde les salles dispersées dans la roche avec des couloirs : symétrique, pas un bâtiment. Écartée.
- **C. Assembler des plans types tout faits.** Vite répétitif. Écartée.

Prototype jetable validé par l'utilisateur : `apercus-prototype/symetrique-proto-{1-rectangle,2-T,3-croix,4-grand-chateau}.png` (script `/tmp/claude-1000/s/938744306698/scratchpad/sym/proto.ts`, hors dépôt). Le constructeur peut s'en inspirer ; sa structure n'est pas imposée.

## 4. Paramètres, panneau, lien

- `GenerationParams` gagne :
  - `symmetric: boolean` (défaut `false`) ;
  - `footprint: 'auto' | 'rect' | 't' | 'cross' | 'u'` (défaut `'auto'`).
- URL : `sym=1` (omis si `false`) ; `emp=rect|t|croix|u` (omis si `auto`). Valeur inconnue ⇒ défaut.
- Panneau, section « Formes des salles » : une case « Plan symétrique » et un menu « Emprise » (Auto, Rectangle, En T, En croix, En U), grisé si la case est décochée.
- **Grisés et ignorés en mode symétrique :** « Connexion préférée », « Nombre de couloirs », « Salles rondes », « Grandes salles » (nombre et taille), « Portes de passage ». *(Mon choix : les galeries remplacent les couloirs et sont des salles, donc sans emplacement de passage ; la grande salle du fond est toujours une grande salle.)*
- **La case est grisée** en modes Grottes, Caverne et Mixte : un bâtiment n'a pas de sens dans la roche brute. Si `symmetric` arrive vrai avec un de ces modes (lien), il est ignoré.
- `GENERATOR_VERSION` inchangé ; les plans non symétriques sont identiques octet pour octet (le nouveau générateur a son propre flux `fork('building')`).

## 5. Génération

### 5.1 Emprise et bandes

- L'emprise est un empilement de **bandes horizontales**, du fond (nord) vers l'entrée (sud), séparées par des rangées de mur. Chaque bande a une hauteur et une demi-largeur autour de la colonne d'axe.
  - Rectangle : bande du fond + corps, même largeur.
  - En T : bande du fond large, corps plus étroit.
  - En croix : bande du fond étroite, bande du milieu large (les ailes), bande d'entrée étroite.
  - En U : bande du fond large ; deux ailes latérales qui descendent jusqu'au bord d'entrée. Entre elles, une cour non bâtie (dessinée comme l'extérieur), traversée par la galerie d'axe : un couloir muré qui va du mur d'entrée à la bande du fond et coupe la cour en deux. La porte d'entrée reste dans le mur extérieur, sur l'axe. Les murs des ailes côté cour n'ont ni porte ni fenêtre. *(Mon choix, après relecture : garde les invariants d'entrée existants.)*
- `auto` tire une emprise au hasard.
- **Dimensionnement :** la taille de l'emprise est choisie pour approcher `roomCount`. Les galeries ne comptent pas dans `roomCount` ; les pièces secrètes y comptent ; les autres vides non. *(Mon choix, conforme au prototype validé.)* Les pièces latérales vont par paires : le nombre obtenu peut différer de 1 à 3 ; on vise le plus proche sans dépasser `roomCount + 2`. S'il en manque, avertissement `rooms-short` existant.
- **Emprise imposée** : la fonction de génération accepte, en argument seulement (ni dans `GenerationParams` ni dans l'URL), une emprise sous forme de **liste de bandes** (hauteur, demi-largeur), exprimée dans le repère canonique (axe nord-sud, entrée au sud, avant la rotation de §5.5), et une liste optionnelle de **cages d'escalier imposées** (rectangles dans ce repère), conservées comme vides. Sans elle, l'emprise est tirée comme ci-dessus. *(Mon choix : les bandes gardent la découpe simple ; le multi-niveau pourra les réutiliser.)* *(Pour le multi-niveau : étages supérieurs de même emprise ou plus petits, contenus dedans, même axe ; sous-sol possiblement plus grand — règles validées par l'utilisateur.)*

### 5.2 Découpe

- La **bande du fond** porte la **grande salle** sur l'axe (`Room.big = true`, toujours). Ses côtés sont découpés.
- Les autres bandes portent la **galerie d'axe** (1 ou 3 cases de large), continue de l'entrée à la grande salle. Leurs côtés sont découpés.
- **Coupes** : sur la moitié gauche seulement, coupes droites successives (verticales ou horizontales), chaque pièce gardant au moins 3 cases de côté. Une coupe horizontale d'une bande assez haute peut devenir une **galerie transversale** d'une case (mur, couloir, mur), qui rejoint la galerie d'axe.
- **Reflet** : la moitié gauche est reflétée ; une pièce qui touche l'axe est centrée sur l'axe (une seule pièce).
- Murs d'une case entre pièces ; mur extérieur d'une case.
- **Mode Variées** : la grande salle, ou une pièce de l'axe dans une bande, peut être une **rotonde** (`round`) ou un **octogone** si elle est carrée et assez grande ; les ailes restent rectangulaires.

### 5.3 Portes

- **Galeries** : modélisées comme des salles (`Room` avec `gallery: true`). La galerie d'entrée est la salle d'entrée (n° 1). *(Mon choix : une galerie dessert beaucoup de pièces, ce que le modèle de couloir à deux bouts ne sait pas représenter ; numérotées, elles peuvent figurer dans la clé du MJ.)*
- **Arbre d'accès** : depuis la galerie d'entrée, parcours en largeur sur la moitié gauche et l'axe, galeries d'abord ; une porte par nouvelle pièce, sur le mur commun ; puis reflet. Chaque pièce est accessible.
- **Petites pièces** (moins de 16 cases) : **une seule porte**, sauf si elles sont **traversantes** (seul passage vers d'autres pièces). *(Règle de l'utilisateur.)*
- **Boucles** : selon le taux de boucles existant, portes supplémentaires entre pièces voisines, jamais sur une petite pièce ni un vide.
- **Placement** : une porte n'est jamais à moins de 3 cases d'une autre porte (sauf sur l'axe, où une porte et son reflet coïncident), ni contre un croisement de murs.
- **Entrée** : porte extérieure sur l'axe, dans le mur du bord d'entrée.
- Les **types de portes** (pourcentages, secrètes, herses, arches) s'appliquent ensuite comme aujourd'hui ; la porte d'une pièce secrète reste toujours `secret`. Les portes de passage ne s'appliquent pas (aucun couloir).

### 5.4 Vides

- 0 à 3 vides selon la taille, **toujours en paires symétriques ou sur l'axe**, pris parmi les petites pièces latérales qui ne sont pas traversantes.
- Natures, tirées au hasard :
  - **pièce secrète** : une vraie salle, à porte unique de type `secret` (y compris avec 0 % de portes secrètes demandées) ;
  - **cage d'escalier** : pas de sol ; un escalier dessiné dans le vide, entouré de son mur ;
  - **massif plein** : pas de sol ; un bloc de maçonnerie plein (base de tour, contrefort) ;
  - **vide sans explication** : pas de sol, rien de dessiné ; le vide se lit par les murs voisins.
- Modèle : `Level.features?: { kind: 'stairwell' | 'solid'; rect: Rect }[]` (absent pour les plans non symétriques). Les cages d'escalier sont les futurs points d'ancrage du multi-niveau.

### 5.5 Orientation

- La génération se fait axe nord-sud, entrée au sud, puis le plan est **tourné** pour mettre l'entrée sur le bord choisi (`edge-n`, `edge-e`, `edge-w`). Pour `center` et `edge-any`, un bord est tiré.

## 6. Rendu et décor

- Le rendu existant dessine murs, portes, salles. Les murs d'une case entre pièces apparaissent comme des murs de bâtiment (validé sur le prototype).
- Nouveaux éléments dessinés dans les 4 styles :
  - **cage d'escalier** : rectangle au papier, marches parallèles au petit côté, flèche de montée ;
  - **massif plein** : bloc d'encre plein (Plan bleu : trait clair hachuré).
- **Galeries** : pas de fonction de thème, pas de recette ; leur nom dans la légende et les pages est « Galerie » ; elles reçoivent les états (débris, gravats, toiles) comme un couloir.
- La grande salle porte `big` : elle attire les fonctions G et F du thème.
- Toutes les règles de décor existantes s'appliquent (ouvertures libres, très grandes salles, petites salles).

## 6 bis. Corrections du point d'arrêt (décisions de l'utilisateur)

- **Lits en rangées.** Nouvelle règle de pose `wall-row` : objets alignés le long des murs longs, même orientation (dos au mur), espacés d'une case, en partant d'un angle, les deux murs longs face à face avec une allée au milieu. Elle remplace `wall` pour la literie (`bedroll`, `bed`) dans toutes les fonctions de dortoir, caserne, cellules et appartements des 11 thèmes, et pour les cercueils des caveaux. **Exception voulue par l'utilisateur : le dortoir des kobolds garde un aspect désordonné** (règle `wall` actuelle). *(Mon choix : le dortoir gobelin aussi reste désordonné, pour la même raison.)* Le décor de ces salles change dans les thèmes existants ; les empreintes figées sont mises à jour avec un commentaire.
- **Cages d'escalier accessibles.** La cage d'escalier n'est plus un vide : c'est une petite salle (`Room.stairs: true`), numérotée, nommée « Escalier » dans la légende, les pages et l'info-bulle, à **une seule porte**, de préférence sur une galerie, l'escalier dessiné à l'intérieur (marches et flèche, comme la feature actuelle). Pas de fonction de thème ni de recette. Elle ne compte pas dans `roomCount`. Les cages imposées (argument de fonction) deviennent de telles salles. `Level.features` garde `solid` et `void`.
- **Pas de vide sans explication sur le pourtour** du bâtiment (il se confondrait avec l'extérieur).
- **Environnement** (option de rendu, plans symétriques seulement) : `RenderOptions.environment: 'underground' | 'grass' | 'paving' | 'dirt'`, défaut `'underground'` ; URL `env=herbe|dallage|terre` (omis pour souterrain).
  - **Souterrain** : rendu actuel, inchangé.
  - **Herbe** : hors du bâtiment, la roche est remplacée par de l'herbe (touffes éparses) avec **quelques arbres** (symbole `tree`, environ un pour 40 cases d'extérieur, jamais à moins de 2 cases du mur) ; seul un anneau d'une case de maçonnerie reste hachuré autour du bâtiment, comme un mur épais.
  - **Dallage** : un **parvis dallé de 3 cases** autour du bâtiment (joints décalés), puis de l'herbe avec quelques arbres au-delà.
  - **Terre battue** : sol de terre (petits points et cailloux épars) sur tout l'extérieur, sans arbres.
  - La cour du U et les renfoncements de façade prennent le sol extérieur.
  - Pour un plan non symétrique, l'option est ignorée (et grisée au panneau). Tirages : `fork('render').fork('exterior')`, sans toucher aux autres flux.
- Les autres propositions du point d'arrêt sont validées : angles des rotondes en maçonnerie ; la rotonde du milieu peut couper la galerie en croix ; galeries nommées « Galerie », inondées en thème égouts comme les couloirs.

## 7. Tests

- Le plan est symétrique : pour chaque salle, sa salle miroir existe (même forme reflétée) ; pour chaque porte, sa porte miroir existe (sauf pièce secrète si la porte est sur l'axe).
- Pas d'espace perdu : toute case intérieure de l'emprise est soit une salle, soit un mur, soit un vide déclaré.
- Accessibilité depuis l'entrée ; petites pièces à une porte sauf traversantes ; distance entre portes.
- Nombre de salles : écart à `roomCount` de 3 au plus sur un balayage de seeds, ou avertissement `rooms-short`.
- Emprise imposée respectée.
- Orientation : les 4 bords d'entrée.
- Plans non symétriques inchangés (empreintes de régression).
- Invariants existants (`checkInvariants`) valables pour les plans symétriques.
- URL : aller-retour `sym`, `emp`.

## 8. Point d'arrêt

Une fois le générateur et le dessin des vides faits : images des 4 emprises, en Rectangulaires et en Variées, dans 2 styles et 2 thèmes, montrées à l'utilisateur avant le panneau.

## 9. Choix faits par moi, à vérifier

- Galeries modélisées comme des salles numérotées, sans fonction de thème, nommées « Galerie ».
- Réglages grisés en mode symétrique (couloirs, connexion, salles rondes, grandes salles).
- Seuil « petite pièce » : moins de 16 cases.
- Vides : 0 à 3, toujours en paires ou sur l'axe ; la pièce secrète a toujours une porte secrète.
- Nombre de salles approché (écart ≤ 3), à cause des paires.
- Génération axe nord-sud puis rotation.
- Emprise en U : galerie d'axe murée à travers la cour, entrée dans le mur extérieur.
- Galeries hors du compte `roomCount`, pièces secrètes dedans.
- « Portes de passage » grisé en mode symétrique.
- Emprise imposée : liste de bandes dans le repère canonique, plus cages d'escalier imposées ; argument de fonction seulement.

## 10. Laissé au constructeur

Les proportions des bandes par emprise, la probabilité des galeries transversales, la loi de découpe, le dessin exact de l'escalier et du massif, dans le respect de ce qui précède et du prototype validé.

## 6 ter. Retours après la relecture finale (décisions de l'utilisateur, 2026-12-14)

- **Emprise en U : plus de long couloir central.** La galerie murée qui traversait la cour est supprimée. *(Mon choix pour la remplacer :)* la cour devient une **cour d'honneur** fermée côté entrée par un mur percé de la porte d'entrée, au milieu. C'est une salle comme les galeries (`Room.court = true`, nommée « Cour », hors `roomCount`, pas de menu de fonction, pas de décor de thème). Elle s'ouvre sur la grande salle par une porte sur l'axe, et éventuellement, en miroir, sur une pièce de chaque aile. En Souterrain, son sol est dessiné comme un sol de salle (un atrium) ; en Herbe, Dallage ou Terre battue, son sol prend la texture de l'extérieur (dallage pour Dallage, herbe sans arbres pour Herbe, terre pour Terre battue).
- **Arbres** : la plupart restent en 1×1 ; environ un sur quatre est un grand arbre de 2×2 cases (couronne plus large), toujours à au moins 2 cases du mur.
- **Crypte du temple** : ses cercueils passent en rangées (`wall-row`), comme ceux des caveaux.
- **État « À l'abandon »** : les objets en rangées (`wall-row` : lits, cercueils) y sont posés en désordre, comme la règle `wall`. Cela change le décor « à l'abandon » des salles concernées, y compris hors plan symétrique.
