# Étape 5a — Thèmes de lieu, fonctions de salle, décor et états : conception

## 1. Intention

L'étape 5 habille un plan déjà généré. L'utilisateur parle de « thèmes cosmétiques ». Il veut que les salles suivent une logique : « pour une forteresse, plus elle est grande, plus il y a de pièces avec des fonctions superflues. 1 pièce, on va avoir juste une salle des gardes, 3 pièces, on a une salle des gardes, une armurerie et une prison, etc. »

Quatre maquettes jetables ont servi de base : crypte, forteresse naine, égouts inondés et antre de dragon (`apercus-prototype/etape5-maquette-*.png`). Elles montrent un même plan habillé de quatre façons.

L'utilisateur a validé les points suivants.
- **Listes de fonctions :** chaque thème a une liste ordonnée de fonctions. Un donjon de N salles prend les N premières ; au-delà, les fonctions marquées \* se répètent. Chaque fonction a une préférence de placement : E (près de l'entrée), F (au fond), G (la plus grande salle) ou P (une petite salle). Les grandes salles de l'étape 3b prennent en priorité les fonctions G et F. Les 11 listes sont en annexe (§11).
- **Thème et état séparés :** un **thème** décrit le lieu (11 thèmes). Un **état** décrit son ambiance : Classique, Épuré, À l'abandon, Toiles d'araignées. Les deux sont combinables.
- **Choix du thème :** le panneau propose Thème = Aucun ou l'un des 11 lieux, et État = l'un des 4 états. Par défaut, Aucun + Classique donne exactement le rendu actuel. Le thème et l'état sont enregistrés dans le lien.
- **Le tracé ne change jamais :** même seed, mêmes salles, mêmes couloirs. Le décor a son propre tirage aléatoire. L'eau des égouts est dessinée sans changer les passages.
- **Ce qu'on voit :** chaque salle porte les objets de sa fonction, placés selon des règles simples (le long des murs, en rangées, au centre, dans les angles). Les objets laissent libres les abords des portes et le numéro de la salle. Le nom de la fonction apparaît, par exemple « 3. Armurerie ». Les grottes et les zones de caverne reçoivent aussi des fonctions.
- **Retouche au clic :** un clic sur le numéro ouvre un menu des fonctions possibles de la salle ; le décor suit, et le choix est enregistré dans le lien. On ne déplace pas les objets un par un.
- **Densité :** une seule densité, réglée à l'œil.

**Approche retenue par l'utilisateur :** A, des fonctions attribuées au plan et des recettes de décor (§3).

**Découpage annoncé par l'utilisateur :**
- **5a (ce document)** : tout le mécanisme, les 4 thèmes des maquettes (crypte, forteresse naine, égouts inondés, antre de dragon) et les 4 états.
- **5b** : les 7 autres thèmes, qui ne seront presque plus que des recettes et des symboles.

**Point d'arrêt :** une fois le décor des 4 thèmes et des états dessiné, et avant les clics et le panneau, des images sont montrées à l'utilisateur pour validation.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Deux réglages « Thème » et « État », enregistrés dans le lien et omis à leur valeur par défaut.
- Attribution déterministe d'une fonction à chaque salle, selon la liste du thème et les préférences E, F, G et P.
- Décor dessiné dans les 4 styles et dans tous les exports, pour les 4 thèmes de 5a et les 4 états.
- Nom des fonctions sur les pages « une salle par page », dans une légende du Plan MJ et dans l'info-bulle de l'aperçu.
- Changement de fonction d'une salle par clic, enregistré dans le lien.
- Mécanisme générique : en 5b, ajouter un thème revient à écrire une liste de fonctions, des recettes et éventuellement de nouveaux symboles, sans toucher au placeur ni à l'attribution.

**Non-objectifs (5a)**
- Les 7 autres thèmes (5b).
- Déplacer ou supprimer des objets un par un, et régler la densité.
- Les effets de jeu : l'eau, les pièges et les monstres n'ont aucune règle. Le MJ interprète.
- Les clés et la progression (étape 4), le style symétrique, les donjons multi-niveaux.

**Anti-objectifs**
- Un changement de thème, d'état ou de fonction qui modifie le plan : salles, couloirs, portes, numéros.
- Un rendu différent avec Thème = Aucun et État = Classique : le SVG doit être identique octet pour octet à celui d'avant 5a.
- Un objet qui bouche une porte, cache un numéro ou déborde dans la roche.
- Le changement de fonction d'une salle qui redistribue le décor des autres salles.
- Un plan illisible une fois imprimé, avec trop d'objets ou des objets trop petits.

## 3. Approches considérées

| Approche | Principe | Pour | Contre |
|---|---|---|---|
| **A. Fonctions + recettes (retenue)** | Un tirage séparé attribue une fonction par salle. Chaque fonction a une recette (objets + règle de pose). Un placeur commun pose les objets sur les cases libres. Les objets sont des symboles dessinés dans les 4 styles. | Marche avec toutes les formes (rondes, octogones, L, croix, grottes). Les objets sont partagés entre thèmes. 5b ne demande que des données et des symboles. | Moins « composé » qu'un aménagement fait main. |
| B. Gabarits de salle tout faits | Un aménagement dessiné d'avance par fonction, collé et mis à l'échelle. | Très soigné sur un rectangle de la bonne taille. | Casse sur les formes non rectangulaires et les grottes ; beaucoup de gabarits. |
| C. Noms seuls | Les fonctions n'apparaissent qu'en texte, avec quelques objets génériques. | Rapide. | Ne donne pas le rendu des maquettes validées. |

## 4. Modèle et réglages

- **Où vivent les réglages.** Le thème et l'état ne sont **pas** des paramètres de génération : `generate()` et `GenerationParams` ne changent pas. Ce sont deux champs de plus de `RenderOptions` (`theme: ThemeId | 'none'`, `state: StateId`) : ils passent ainsi partout où le rendu passe déjà (aperçu, exports). Défauts : `theme: 'none'`, `state: 'classic'`.
- **Clés d'URL.**
  - `th=crypt|dwarf|sewer|dragon` ; 5b ajoutera `castle|cave|temple|goblin|wizard|mine|elf`. La clé est omise pour `none`.
  - `et=bare|ruined|webs` ; la clé est omise pour `classic`.
  - Une valeur inconnue revient à la valeur par défaut, comme ailleurs.
- **Identifiants de thème et d'état.**
  - `ThemeId` : les 11 identifiants ci-dessus. En 5a, seuls 4 ont des données ; le type et l'URL n'acceptent que les thèmes disponibles.
  - `StateId` : `classic | bare | ruined | webs`.
- **Fonctions de salle.** Chaque thème possède une liste ordonnée de `RoomFunction { id: string; place: Set<'E'|'F'|'G'|'P'>; repeat: boolean; recipe: Recipe }`. Les `id` sont stables, en kebab-case anglais (`guard-room`, `armory`…) ; les noms français viennent de `fr.ts` (`function.<theme>.<id>`).
- **Attribution.** `assignFunctions(level, theme, seed): Map<roomId, functionId>` est une fonction pure. Elle ne consomme aucun tirage du générateur et utilise `new Rng(seed).fork('decor').fork('functions')`. Elle n'est **pas** stockée dans `Level` : on la recalcule au rendu et aux exports, comme les retouches.
- **Retouches.** `Retouches` gagne `functions: ReadonlyMap<roomId, functionId>`, enregistrée dans l'URL sous `fn=3.armory,7.forge` (identifiant de salle, point, identifiant de fonction, séparés par des virgules). Une entrée dont la salle n'existe pas, ou dont la fonction n'appartient pas au thème courant, est ignorée.
- **Grandes salles.** `Room` gagne un champ facultatif `big?: true`, posé par le générateur sur les grandes salles (étape 3b) et absent ailleurs. Le tracé n'en dépend pas : les plans sans grande salle gardent la même empreinte. Pour ceux qui en ont, seule l'empreinte du modèle change, ni le plan ni le SVG ; `GENERATOR_VERSION` ne change pas. *(Mon choix : deviner les grandes salles à leur taille se tromperait sur les zones de caverne.)*
- **Clé du plan.** `planKey` ne change pas, car thème et état ne sont pas des paramètres du plan. Les retouches `fn` sont gardées tant que le thème ne change pas, et effacées s'il change. Changer d'état ne les touche pas. Les retouches de portes et de piliers sont gardées dans tous les cas.

## 5. Attribution des fonctions

On note N le nombre de salles (zones de caverne et grottes comprises).

1. **Liste retenue.**
   - Si N est inférieur ou égal à la longueur de la liste, on prend les N premières fonctions, dans l'ordre.
   - Sinon, on prend toute la liste, puis on complète avec les fonctions marquées \* en les parcourant en boucle dans l'ordre de la liste.
2. **Mesures de chaque salle :**
   - sa profondeur `room.depth`, c'est-à-dire sa distance à l'entrée dans le graphe ;
   - son aire, en nombre de cases de `shapeCells` ;
   - le fait d'être une grande salle (étape 3b).
3. **Affectation dans l'ordre G, F, E, P, puis le reste.** À chaque passe, on traite les fonctions portant ce marqueur, dans l'ordre de la liste. Chacune prend la meilleure salle encore libre :
   - **G** : les grandes salles d'abord, puis l'aire la plus grande. Si la fonction porte aussi F, on cherche parmi les salles du tiers le plus profond, puis l'aire la plus grande.
   - **F** : les grandes salles d'abord, puis la profondeur la plus grande. Les ex æquo se départagent par l'aire.
   - **E** : la salle d'entrée d'abord, puis la profondeur la plus faible.
   - **P** : la profondeur la plus grande parmi les salles dont l'aire est dans le tiers le plus petit, ou à défaut la plus petite aire. Le trésor caché au fond est ainsi une petite salle.
   - Fonctions sans marqueur : elles sont réparties au hasard (tirage `functions`) sur les salles restantes.
   - Égalité totale : la plus petite `room.id` gagne.
4. **Retouches.** Une retouche `fn` impose sa fonction à la salle après l'attribution. Les autres salles gardent la leur, même si deux salles ont alors la même fonction : c'est le choix du MJ.

Une fonction peut porter deux marqueurs, comme `G, F` ou `F, P`. Elle est alors traitée à la passe de son premier marqueur, dans l'ordre G, F, E, P, en tenant compte du second comme indiqué ci-dessus.

## 6. Décor

### 6.1 Recettes et placeur

- **Recette d'une fonction.** C'est une liste d'éléments `{ prop: PropId; rule: Rule; count: [min, max] | 'fill' }`.
- **Règles de pose :**
  - `wall` : le long des murs, sur des cases qui touchent la paroi, orienté face à la salle ;
  - `row` : en rangées parallèles au plus grand côté, avec une case d'allée entre les rangées ;
  - `center` : au centre de la salle, à la case libre la plus proche du centre de gravité ;
  - `corner` : dans les angles convexes de la salle ;
  - `scatter` : au hasard sur les cases libres.
- **Taille des objets.** Un objet occupe 1 case ou une empreinte rectangulaire plus grande (sarcophage 1×2, table 1×3, tas de pièces 2×2…). Si l'empreinte ne tient pas, l'objet est remplacé par sa variante plus petite si elle existe, sinon il est omis.
- **Cases libres d'une salle.** Ce sont les cases entières de `shapeCells`, auxquelles on retire :
  - les cases partielles (bord des salles rondes et des octogones) ;
  - les **ouvertures** et leurs cases voisines (4-voisinage), côté salle. Une ouverture est une case de la salle qui touche (4-voisinage) une case de sol hors de la salle : porte, couloir, boyau, galerie ou zone voisine d'une caverne. Une limite de zone ouverte sur plusieurs cases est donc laissée libre sur toute sa longueur. *(Mon choix : les grottes et les zones n'ont souvent pas d'objet `Door`.)*
  - les cases d'eau (§6.2) : aucun objet ne se pose dans l'eau, sauf la grille d'égout ;
  - les cases du cartouche du numéro (`labelRect`), avec une marge d'une demi-case ;
  - les cases des piliers si la salle a des piliers ;
  - les cases déjà occupées.
- **Allée de circulation.** Le placeur garde la salle traversable : après chaque objet, toutes les ouvertures de la salle doivent rester reliées entre elles par des cases libres. Un objet qui couperait ce chemin est refusé.
- **Tirage.** Un sous-flux par salle, `fork('decor').fork('room-<id>')`. Changer la fonction d'une salle ne change donc que le décor de cette salle.
- **Densité.** La pose s'arrête dès que les objets couvrent environ 50 % des cases libres, sauf pour les éléments marqués `'fill'` (rangées de sarcophages, eau). *(Réglée au point d'arrêt : 25 % laissait des salles presque vides.)*
- **Très grandes salles** (ajouté en 5b, à la demande de l'utilisateur : le décor couvrait 1 à 9 % du sol des salles de 200 à 300 cases) :
  - **facteur de taille** `k = max(1, floor(casesLibres / 40))`, où `casesLibres` est le nombre de cases libres strictes de la salle ; les salles de moins de 80 cases libres ont `k = 1` et ne changent pas ;
  - le nombre tiré pour un élément `wall`, `row`, `scatter` ou `corner` est multiplié par `k` (la limite de densité de 50 % reste) ;
  - un élément `corner` dont le nombre multiplié dépasse les 4 angles continue le long des murs (règle `wall`) pour le reste ;
  - un élément `center` est multiplié par `k` sauf s'il est **unique** : trône, autel, sarcophage, cercle d'invocation, fontaine, lunette (`throne`, `altar`, `sarcophagus`, `summoning-circle`, `fountain`, `telescope`). Les copies d'un élément central non unique se posent au plus près du centre, alignées en rangées, sans se toucher.
- **Repli des petites salles** (ajouté en 5b, à la demande de l'utilisateur) : si une salle n'a aucune case libre, on retire la marge d'une demi-case autour du cartouche et l'exclusion des cases voisines des ouvertures. Le cartouche lui-même, les ouvertures, l'eau, les piliers et l'allée de circulation restent exigés. Les petites salles de 3×3 reçoivent ainsi un objet dans un angle.
- **Au moins un objet par salle.** Si la recette n'a rien posé dans une salle, le placeur réessaie ses éléments un par un, sans limite de densité, jusqu'à en poser un. Une salle reste vide seulement si aucune empreinte ne tient (ni sa variante plus petite).

### 6.2 Symboles

- Chaque `PropId` est une fonction de dessin en coordonnées de cases : `(x, y, w, h, rotation, palette, style) → SVG`. Elle reçoit l'encre, le papier et l'épaisseur de trait du style.
- **Rendu selon le style :**
  - **styles encrés** : trait d'encre avec un léger décalage des sommets, pris dans le sous-flux de la salle ;
  - **Sobre** : trait net ;
  - **Plan bleu** : trait clair sur fond bleu, sans remplissage noir.
- Lisibilité : aucun détail de moins de 0,08 case. Les symboles restent reconnaissables à 5 mm par case une fois imprimés.
- **Symboles de 5a**, d'après les maquettes, avec une liste à ajuster au point d'arrêt :
  - sarcophage, cercueil, urne, bougies, ossements, crâne ;
  - tonneau, caisse, statue, table avec bancs, forge, enclume, râtelier d'armes, lit ou paillasse, chaise ou trône, coffre ;
  - grille d'égout, tas de pièces, traces de brûlure, œufs, autel ou table d'embaumement, chaînes et cellule (barreaux), étagère.
- **Eau** (égouts) : c'est un aplat léger avec des vaguelettes, découpé à l'intérieur du sol et dessiné sous les objets et sous les murs. Il ne déborde jamais dans la roche, et les portes restent dessinées par-dessus. Il vient de deux sources :
  - **le thème** : tous les couloirs et boyaux sont inondés ;
  - **les recettes** : l'eau d'une salle dépend de sa fonction. Les recettes ont deux éléments d'eau : `pool` (bassin central, environ la moitié de la salle) et `flood` (la moitié de la salle, d'un côté tiré au sort). Changer la fonction d'une salle au clic change donc aussi son eau, et seulement la sienne.

  *(Mon choix : c'est plus cohérent avec le clic que la règle « deux plus grandes salles + moitié des autres » des maquettes, qui inondait aussi l'entrepôt ou la réserve.)*
- Les **traces de brûlure** (dragon) sont elles aussi découpées au sol : elles ne débordent pas sur les murs, contrairement à la maquette.

### 6.3 États

- **Classique** : le décor du thème et les débris actuels du style, inchangés.
- **Épuré** : ni décor, ni débris, ni eau. Les noms de fonction restent visibles là où ils s'affichent (§7).
- **À l'abandon** : le décor du thème, avec en plus :
  - environ un objet sur cinq renversé (rotation libre) ou cassé (variante brisée si elle existe, sinon omis) ;
  - des tas de gravats le long des murs ;
  - des débris 2 fois plus nombreux.
- **Toiles d'araignées** (refait au point d'arrêt, d'après la maquette validée `apercus-prototype/etape5a-toiles-E-repaire-nappes.png`) : le décor du thème, plus un **repaire** et des **nappes** de soie qui couvrent des zones entières. Pas d'araignée dessinée.
  - **Repaire :** la salle la plus profonde parmi celles dont l'emprise (`shapeBounds`) a un petit côté d'au moins 6 cases ; à défaut, la plus grande salle en aire ; à égalité, le plus petit id. Une toile géante en orbe la couvre : centre au milieu de l'emprise décalé de 0,4 case à l'opposé du cartouche, rayon = petit côté / 2 − 0,2, 14 rayons, 9 tours de spirale en arcs qui fléchissent, quelques segments manquants. Des fils d'ancrage vont des angles convexes de la salle vers la toile. 3 à 5 cocons à au moins 0,6 rayon du centre et hors du cartouche.
  - **Salles envahies :** toutes celles reliées au repaire par une liaison (`Connection`), plus chaque autre salle avec une chance sur quatre. Une salle envahie est entièrement couverte d'une nappe, avec 1 à 3 cocons hors du cartouche.
  - **Couloirs envahis :** le couloir d'une liaison couverte en entier si une de ses extrémités est le repaire ou si ses deux extrémités sont envahies ; avec une chance sur deux si une seule l'est. Pas de cocon dans les couloirs.
  - **Aspect d'une nappe** (cases entières de la zone, cases partielles exclues) : un voile d'encre très léger (opacité 0,05) sur toutes les cases ; de longs fils tendus d'une paroi à l'autre (deux ancrages par bord extérieur de case, longueur 1,5 à 5 cases, flèche de 8 à 20 % de la longueur, fil entièrement dans la zone) ; de fins fils de liaison entre ces grands fils (0,2 à 1,1 case) ; de petits éventails de toile dans environ 60 % des angles convexes de la zone qui touchent la roche (pas contre une zone de caverne voisine ni au bout d'un couloir ; rayon 0,9 à 1,4 case).
  - **Tirage :** `fork('decor').fork('webs')`, avec les sous-flux `select` (choix des zones), `lair`, `room-<id>` et `corridor-<id>`.
  - Les toiles passent **sous** les objets et ne recouvrent jamais le cartouche des numéros (dessiné au-dessus).
- **Sans thème :** avec Thème = Aucun, les états À l'abandon et Toiles ajoutent leurs éléments au plan nu, et Épuré retire les débris.

### 6.4 Ordre de dessin

Dans `renderLevel`, l'ordre devient :
1. papier ;
2. calques du style ;
3. sol ;
4. grille ;
5. limites de zone ;
6. **eau** ;
7. débris du style (ou rien en Épuré) ;
8. piliers ;
9. **décor : toiles (nappes, toile du repaire), puis objets, puis gravats** ;
10. barricades ;
11. murs ;
12. zones cliquables ;
13. portes ;
14. numéros.

Avec Thème = Aucun et État = Classique, aucun élément nouveau n'est émis et aucun tirage n'est consommé sur les flux existants. Le SVG reste identique, et les empreintes de `tests/regression.test.ts` le vérifient.

## 7. Noms des fonctions

Quand un thème est choisi, les noms des fonctions apparaissent à trois endroits :
- **Pages « une salle par page »** : le titre devient « Salle 3 — Armurerie », et « Salle 3 — Armurerie — 1/2 » pour une salle coupée en plusieurs pages.
- **Plan MJ (PDF)** : une page « Légende » est ajoutée après le plan. Elle liste « 1. Salle des gardes », « 2. Grande salle »… sur une ou deux colonnes, avec le thème en titre.
- **Aperçu** : l'info-bulle d'une salle commence par « 3. Armurerie ».

Le plan lui-même (SVG, PNG pour VTT, plan dans le PDF) n'affiche **que les numéros** : c'est la carte qu'on peut montrer aux joueurs. Ce choix est de mon fait (§10).

## 8. Interaction

- **Clic sur le numéro d'une salle (son cartouche)** : ouvre aussitôt un petit menu à côté du numéro (demande de l'utilisateur après la première version, où l'on faisait défiler les fonctions sans les voir) :
  - en titre, « Salle 3 — Ossuaire » (la fonction affichée) ;
  - « Automatique (Ossuaire) » en premier, avec entre parenthèses la fonction tirée ; le choisir retire la retouche ;
  - puis toutes les fonctions du thème, sans doublon, dans l'ordre de la liste ; un seul choix est coché : « Automatique » si la salle n'a pas de retouche, sinon la fonction retenue ;
  - un choix applique la retouche et ferme le menu ; Échap, un clic hors du menu, un nouveau rendu ou le défilement ferment le menu sans rien changer ;
  - au clavier : flèches haut/bas, Entrée pour choisir.
- **Clic ailleurs dans la salle** : bascule les piliers, comme aujourd'hui. Les objets évitent les cases des piliers.
- **Thème = Aucun** : le cartouche n'est pas cliquable.
- **Info-bulle du cartouche** : « 3. Armurerie — cliquer pour changer ».
- **Survol du cartouche** : le curseur est une main et le cartouche est surligné, pour montrer qu'il est cliquable.
- Les zones de caverne et les grottes reçoivent aussi le clic sur leur numéro. Elles ne proposent toujours pas de piliers.

## 9. Panneau

La section « Rendu » gagne deux menus déroulants :
- **Thème** : Aucun, Crypte, Forteresse naine, Égouts inondés, Antre de dragon.
- **État** : Classique, Épuré, À l'abandon, Toiles d'araignées.

Changer l'un des deux ne régénère pas le plan, seulement le rendu.

## 10. Choix laissés au constructeur ou faits sans l'utilisateur

**Faits par moi, à vérifier par l'utilisateur :**
- Les noms ne figurent pas sur le plan, pour pouvoir le montrer aux joueurs. Ils apparaissent sur les pages, dans la légende et dans l'info-bulle.
- Le clic sur le cartouche change la fonction et le clic ailleurs bascule les piliers.
- La densité est d'environ 50 % des cases libres, avec au moins un objet par salle (réglée au point d'arrêt ; l'utilisateur n'a pas répondu sur ce point).
- État Toiles : un seul repaire par donjon, et une salle sur quatre envahie loin du repaire.
- L'eau des égouts suit la fonction des salles (collecteur, citerne, bassin) en plus de tous les couloirs, au lieu de la règle « deux plus grandes salles + moitié des autres » des maquettes.
- Les grandes salles sont marquées dans le modèle (`Room.big`) plutôt que devinées à leur taille.
- Toute ouverture d'une salle compte comme une porte pour le décor, y compris les limites ouvertes entre zones de caverne.

**Laissés au constructeur :** le dessin exact des symboles, la forme des gravats et des toiles, et la mise en page de la page Légende, dans le respect de §6.2 et de la lisibilité.

## 11. Annexe — listes de fonctions validées

Marqueurs : E près de l'entrée, F au fond, G la plus grande salle, P une petite salle, \* fonction qui se répète.

*Mise à jour (style symétrique §6 bis) :* les paillasses des casernes (naine) et les cercueils des caveaux suivent la règle `wall-row` (rangées le long des murs longs, face à face, allée au milieu) ; le dortoir des kobolds garde `wall`.

**Thèmes de 5a, avec leurs recettes indicatives :**

- **Crypte** (`crypt`) :
  - chapelle d'entrée (E) : autel au centre, braseros aux angles, bougies en semis ;
  - ossuaire\* : ossements et crânes contre les murs ;
  - caveaux\* (P) : cercueils contre les murs ;
  - salle d'embaumement : table, urnes ;
  - salle des offrandes : urnes, bougies, coffre ;
  - nécropole (G) : rangées de sarcophages ;
  - tombeau du seigneur (F) : un sarcophage au centre, statues aux angles, urnes contre les murs, bougies en semis ;
  - trésor funéraire (F, P) : coffres, urnes.
- **Forteresse naine** (`dwarf`) :
  - salle des gardes (E) : table, tonneau ;
  - armurerie : râteliers contre les murs ;
  - prison (P) : cellules, chaînes ;
  - caserne\* : paillasses contre les murs, coffres ;
  - grande salle (G) : longue table avec bancs, statues aux angles ;
  - forge : forge et enclume ;
  - entrepôt\* : tonneaux et caisses ;
  - brasserie : grands tonneaux ;
  - cuisine : table, tonneaux ;
  - chapelle des ancêtres : statues, autel, braseros aux angles, bougies en semis ;
  - salle du trône (F) : trône au centre, braseros aux angles, statues, 1 ou 2 coffres contre les murs ;
  - trésor (F, P) : coffres, tas de pièces.
- **Égouts inondés** (`sewer`) :
  - déversoir (E) : grille ;
  - collecteur\* : `flood`, grilles ;
  - citerne (G) : `pool` ;
  - salle des vannes : roues de vannes contre le mur ;
  - réserve des égoutiers : caisses, outils ;
  - repaire de contrebandiers : caisses, tonneaux, table ;
  - bassin de décantation : `pool` ;
  - antre de la bête (F) : ossements, tas de déchets.
- **Antre de dragon** (`dragon`) :
  - grotte d'entrée (E) : ossements ;
  - ossuaire\* : ossements, crânes ;
  - dortoir des kobolds\* : paillasses ;
  - réserve de proies : carcasses, chaînes ;
  - couvée : œufs ;
  - trésor du dragon (G, F) : tas de pièces au centre, coffres autour, traces de brûlure.

*(Décor autour des objets centraux uniques : chapelle d'entrée, tombeau du seigneur, chapelle des ancêtres et salle du trône enrichis à la demande de l'utilisateur, après la vérification des très grandes salles où ces salles restaient couvertes à 4 %.)*

**Thèmes de 5b, avec les listes seules :**

- **Classique (château)** : salle des gardes (E) → cellules (P) → salle de torture → armurerie → caserne\* → réserve\* → bureau du geôlier → puits → salle d'audience (G) → trésor (F, P)
- **Caverne** : grotte d'entrée (E) → tanière\* → champignonnière → lac souterrain (G) → gouffre → galerie de cristaux → antre (F)
- **Temple abandonné** : narthex (E) → nef (G) → sacristie → cellules des moines\* (P) → réfectoire → bibliothèque → salle des reliques → crypte → sanctuaire (F)
- **Repaire gobelins/orcs** : poste de garde (E) → dortoir\* → garde-manger → chenil à loups → salle des fêtes (G) → cachot (P) → hutte du chaman → salle du chef (F) → butin (F, P)
- **Tour de sorcier** : vestibule gardé (E) → bibliothèque → laboratoire → réserve d'ingrédients → ménagerie → cercle d'invocation → appartements → observatoire → chambre forte (F, P)
- **Mine abandonnée** : carreau d'entrée (E) → galerie d'extraction\* → dépôt de minerai\* → réserve d'outils → dortoir des mineurs → fonderie → puits effondré → filon maudit (F)
- **Ruines elfiques** : portique (E) → jardin intérieur (G) → salle des chants → bibliothèque → bains → appartements\* → salle du conseil → sanctuaire lunaire (F)
