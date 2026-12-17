# Donjons à plusieurs niveaux — conception

## 1. Intention

Un donjon peut avoir plusieurs niveaux : des étages au-dessus du rez-de-chaussée, des sous-sols en dessous. Les niveaux sont reliés par des escaliers (ou échelles, puits…) **cohérents dans l'espace** : l'escalier qui descend d'un niveau arrive exactement au même endroit sur le niveau du dessous.

Le MJ prépare ainsi une descente complète, par exemple un château en activité au rez-de-chaussée et un sous-sol occupé par des monstres. Chaque niveau a son propre style. Le MJ peut relancer un seul niveau sans toucher aux autres, jusqu'à ce que chacun lui plaise.

Les escaliers sont placés avec la logique d'un vrai bâtiment (décision de l'utilisateur) : escalier d'honneur vers l'étage, escalier de service vers la cave, crypte sous la chapelle, colimaçon d'une tour.

## 2. Buts, non-buts, anti-buts

**Buts**
- De 1 à 5 niveaux : un rez-de-chaussée, de 0 à 4 étages, de 0 à 4 sous-sols.
- Chaque niveau a ses propres réglages de plan et d'ambiance : lieu, état, nombre de salles, formes, symétrie, emprise, etc.
- On peut relancer un seul niveau : son intérieur change, mais ses escaliers et son contour restent, et les autres niveaux sont identiques.
- Entre deux niveaux voisins, un passage dont les deux extrémités sont à la même position.
- Les escaliers sont placés avec logique (§6), et leur forme dépend du lieu (§7).
- Les passages sont repérés par une lettre : « A▼ » en haut, « A▲ » en bas (§8).
- Exports multi-niveaux. Les images VTT de tous les niveaux sont alignées, avec la même origine et la même taille (§11).

**Non-buts (pour cette version)**
- Le niveau voisin en filigrane dans l'aperçu.
- Une page d'ensemble en coupe dans le PDF.
- Des trappes ou des oubliettes en sens unique.
- Une bibliothèque d'interface (à réévaluer après cette étape).
- Plus d'un passage entre deux mêmes niveaux.

**Anti-buts** (ce serait un échec même si ça fonctionne)
- Un donjon à un seul niveau qui change. Ancien lien, plan, rendu et exports doivent rester identiques octet pour octet.
- Un escalier qui arrive dans la roche, dans un mur, ou dans une salle inaccessible.
- Relancer un niveau qui modifie un autre niveau.
- Ajouter ou retirer un niveau qui redessine un niveau existant ou efface ses retouches (décision de l'utilisateur).
- Une cage d'escalier qui ne mène nulle part.
- Un étage qui déborde du niveau du dessous.

## 3. Contraintes

- TypeScript, sans nouvelle dépendance.
- Tous les textes passent par `t()` (`src/i18n/fr.ts`).
- Génération déterministe : un même lien donne le même donjon.
- Le modèle a déjà `Dungeon.levels: Level[]` et `Level.index`. Aujourd'hui, tout le reste ne lit que `levels[0]`.
- Le générateur de bâtiments accepte déjà une emprise imposée (bandes) et des cages d'escalier imposées (`ImposedFootprint`, `src/gen/building/build.ts`).
- Les règles de vérification existantes (`tests/invariants.ts`) valent pour chaque niveau.

## 4. Approches

| | Principe | Avantage | Inconvénient |
|---|---|---|---|
| **A. Escaliers d'abord (retenue)** | Les passages et le contour de chaque niveau sont **fixés puis enregistrés**. Chaque niveau se génère ensuite seul, avec sa seed, en les respectant. | Niveaux indépendants : relancer ou ajouter un niveau ne touche à rien d'autre. | Relancer un niveau qui a un voisin garde son contour. Pour changer la silhouette, il faut « Nouveau donjon ». |
| B. Niveaux en chaîne | Le niveau du dessous se génère autour de l'escalier posé dans le niveau du dessus. | Les escaliers tombent naturellement dans une vraie salle. | Un niveau du milieu, relancé, est contraint des deux côtés ; l'ordre de génération rend les liens fragiles. |

L'utilisateur a choisi **A**. Le prototype jetable (`apercus-prototype/multi-proto-*.png`) a validé l'idée : un château sur 3 niveaux, puis le sous-sol relancé seul.

## 5. Modèle

### 5.1 Niveaux

- Les niveaux sont repérés par un **étage relatif** : 0 pour le rez-de-chaussée, +1 et +2 pour les étages, −1 et −2 pour les sous-sols. `Level.index` porte cette valeur.
- Noms affichés :
  - 0 : « Rez-de-chaussée » ;
  - +n : « Étage n » ;
  - −n : « Sous-sol n ».
- **Seul le rez-de-chaussée a une entrée depuis l'extérieur.** Les autres niveaux n'ont aucune porte extérieure : on y entre par le passage qui les relie au niveau voisin, et ce passage joue le rôle d'entrée pour la profondeur, la salle d'entrée et la répartition des fonctions.
- Chaque niveau a ses propres **réglages de génération** : tous ceux de `GenerationParams` sauf `entrance`, qui ne vaut que pour le rez-de-chaussée. Il a aussi sa propre **ambiance** : lieu, état, décor, environnement.
- L'environnement extérieur (herbe, dallage, terre battue) ne s'applique qu'au rez-de-chaussée et aux étages. Un sous-sol est toujours souterrain.
- Le dessin, la grille, la roche grisée et les limites de zone restent communs à tout le donjon.

### 5.2 Passages entre niveaux

```
Passage {
  id: 'A' | 'B' | …       // lettre, de haut en bas
  upper: number           // étage relatif du niveau du haut
  lower: number           // = upper − 1
  at: Rect[]              // une ou deux zones de 3×3, dans le repère commun
}
// forme (stairs | spiral | ladder | shaft | ramp) déduite au rendu, §7
```

- **Exactement un passage entre deux niveaux voisins.**
- **Chaque extrémité réserve une zone de 3×3 cases**, à la même position sur les deux niveaux. Le symbole du passage (escalier, échelle, puits…) est dessiné dans cette zone selon le niveau et la forme (§7). *(Choix de Claude.)*
- `at` contient **deux zones** pour l'escalier d'honneur (deux cages en miroir, §6.1) et **une seule** dans tous les autres cas. Les deux zones portent la même lettre et une seule ligne de légende. *(Choix de Claude.)*
- Sur chaque niveau, la zone d'une extrémité est :
  - une **cage d'escalier** (salle `stairs`) dans un bâtiment symétrique généré avec ce passage ;
  - ou une partie d'une salle ou d'une grotte existante ;
  - elle est toujours reliée au reste du niveau.
- Tous les niveaux partagent un **repère commun** : une même case désigne la même verticale sur tous les niveaux. Le repère est celui du rez-de-chaussée. Chaque niveau garde ses propres `bounds`, qui sont dans ce repère.

### 5.3 Ce qui est enregistré, et ce qui ne bouge jamais

Décision de l'utilisateur : **ajouter un niveau ne modifie aucun niveau existant**, ni son plan ni ses retouches. Il n'y a donc pas de squelette tiré globalement : les passages et les contours sont fixés au moment où on en a besoin, puis **enregistrés explicitement** (dans le lien, §9).

Chaque niveau porte :
- sa **seed** (intérieur) ;
- ses réglages et ses retouches ;
- son **contour**, figé dès qu'il a un voisin :
  - pour un bâtiment symétrique : ses **bandes** (l'emprise réelle, avec son axe), enregistrées telles quelles. Tant que le niveau est seul, rien n'est enregistré et les bandes sont tirées comme aujourd'hui ;
  - pour les autres niveaux : une **zone** rectangulaire du repère commun, dans laquelle le niveau doit tenir.

*Choix de Claude, après relecture :*
- Le contour enregistré ne dépend plus du nombre de salles ni de l'emprise choisie. Une fois le contour figé, le menu Emprise est masqué pour ce niveau.
- **Passer de symétrique à non symétrique** : la zone devient le rectangle englobant des bandes. **Passer de non symétrique à symétrique** : les bandes sont tirées dans la zone et doivent contenir les zones de passage ; sinon, génération de secours (§5.4).
- Les règles entre voisins (§6.3) ne sont vérifiées qu'à la **création** d'un passage. Un changement ultérieur d'un niveau ne touche jamais ses voisins. Les contours étant figés et contenus les uns dans les autres à la création, un étage ne déborde jamais du contour figé du dessous. La case Symétrique d'un étage n'est jamais verrouillée *(révisé le 2026-12-17, choix B de l'utilisateur)*.
- Les zones de passage sont toujours à l'intérieur du contour figé, puisque ni l'un ni l'autre ne bougent.

Les passages sont enregistrés avec leurs zones et leur lettre.

En conséquence :
- **Ajouter un niveau** (§5.5) place la nouvelle extrémité dans une salle existante du voisin, sans changer son plan. Le voisin garde son plan et ses retouches. Seul le décor de la salle qui reçoit l'escalier se réarrange pour laisser la zone libre.
- **Relancer un niveau** change seulement sa seed. Son contour et ses passages ne bougent pas, et les autres niveaux restent identiques.
- **Changer un réglage d'un niveau** (lieu, nombre de salles, formes…) ne régénère que ce niveau, dans son contour et autour de ses passages. Les voisins ne bougent pas.
- **Retirer un niveau** (le plus haut ou le plus bas) retire aussi son passage. L'extrémité restante disparaît du voisin, et la salle retrouve son décor. Le contour du voisin reste figé, pour ne pas le redessiner. *(Choix de Claude.)*
- **Un niveau seul** se comporte exactement comme aujourd'hui : relancer change aussi son contour. Si son contour était resté figé après le retrait d'un voisin, cette relance le libère.
- **« Nouveau donjon »** tire de nouvelles seeds pour tous les niveaux, puis reconstruit les passages et les contours en ajoutant les niveaux un par un : le rez-de-chaussée d'abord, puis les étages en montant, puis les sous-sols en descendant.

### 5.4 Génération d'un niveau

Un niveau se génère à partir de sa seed, de ses réglages, de son contour et des zones de ses passages. Le générateur doit garantir que chaque zone imposée se trouve **dans une salle accessible**. Sinon il échoue, et on retente avec une sous-seed dérivée, sur un nombre fixe de tentatives. Méthode par mode :
- **Bâtiment symétrique** : les zones deviennent des cages d'escalier imposées, comme aujourd'hui (`ImposedFootprint.stairwells`).
- **Donjon classique (Rectangulaires, Variées)** :
  - hors du rez-de-chaussée, la croissance démarre d'une salle posée sur la zone qui sert d'entrée au niveau, c'est-à-dire le passage vers le rez-de-chaussée ;
  - l'autre zone, sur un niveau du milieu, doit être couverte par une salle reliée au reste.
- **Grottes, Caverne, Mixte** : même principe, avec des grottes.

**Si toutes les tentatives échouent** *(choix de Claude)* : le niveau est produit par une génération de secours qui réussit toujours. Une salle est posée sur chaque zone imposée, d'autres salles sont ajoutées dans le contour, et le tout est relié par des couloirs. Un avertissement le signale. Ce n'est jamais une erreur bloquante.

### 5.5 Ajouter un niveau

1. Le nouveau niveau reçoit ses réglages par défaut (§10) et une seed dérivée.
2. **La zone de l'extrémité est choisie sur le voisin existant**, sans le modifier :
   - dans une salle accessible, avec une zone de 3×3 libre : hors des abords des portes, du numéro de la salle et des colonnes ;
   - selon la logique du bâtiment (§6) : salle préférée d'abord, puis la plus proche de cette préférence ;
   - si le voisin est une tour de sorcier qui a déjà un colimaçon, c'est la même zone (§6.1).
3. **Le contour du nouveau niveau** est tiré dans sa zone permise (§6.3) et doit contenir la zone du passage.
4. Le nouveau niveau est généré (§5.4).
5. Le voisin fige son contour s'il ne l'était pas encore.

L'ajout réussit toujours. Si aucune salle n'a de zone 3×3 libre, la méthode de repli est laissée au constructeur (§13), sans jamais poser l'extrémité dans la roche ni dans une salle inaccessible.

## 6. Placement logique des passages

### 6.1 Bâtiments symétriques

Les passages sont placés selon le rôle du niveau voisin. Quand le niveau existe déjà, l'escalier est posé dans les salles qui jouent ce rôle (§5.5). Quand il est généré avec le passage, il devient une cage.

- **Vers un étage : escalier d'honneur.**
  - Il est placé de part et d'autre de la galerie d'axe, dans la bande située juste après la grande salle en partant de l'entrée.
  - Il occupe **deux zones en miroir**, sur les deux niveaux. Elles sont dessinées comme deux volées symétriques qui mènent au même palier. Elles portent la même lettre, avec une seule entrée dans la légende.
- **Vers un sous-sol : escalier de service.**
  - Il est placé dans une aile, contre le mur extérieur, loin de l'entrée.
  - Son reflet n'est **pas** une cage : la règle « une cage et son reflet » est levée pour les passages vers le bas, et le reflet devient une pièce ordinaire.
- **Aucune cage d'escalier ne mène nulle part.** Les vides tirés au hasard ne sont plus des cages d'escalier dès que le donjon a plus d'un niveau : ils deviennent un autre type de vide (pièce secrète, massif, vide sans explication). Avec un seul niveau, rien ne change. Un niveau seul qui reçoit son premier voisin garde ses cages existantes, puisqu'il ne bouge pas ; elles disparaissent à sa prochaine relance.

**Niveaux symétriques sans porte extérieure** *(choix de Claude)* : hors du rez-de-chaussée, la galerie d'axe part de l'escalier d'arrivée au lieu de la porte d'entrée. Si le rez-de-chaussée est symétrique, tous les niveaux symétriques gardent son orientation. Sinon, l'axe part du côté du contour le plus proche de la zone d'arrivée.

**Escalier d'honneur posé dans un niveau existant** *(choix de Claude)* : on cherche deux zones 3×3 libres en miroir, d'abord dans les salles qui bordent la galerie d'axe après la grande salle, puis dans n'importe quelle paire de salles en miroir. À défaut, une seule zone. La même règle vaut entre deux étages symétriques.

### 6.1 bis Tour de sorcier et autres niveaux non symétriques *(choix de Claude)*

- L'extrémité d'un passage est une zone 3×3 **dans une salle ordinaire**, jamais une salle `stairs` : elle compte dans le nombre de salles et reçoit une fonction.
- **Tour de sorcier : colimaçon.** Un seul colimaçon traverse tous les niveaux de la tour, à la même position. Sur un niveau du milieu, la même zone porte les deux passages et les deux étiquettes « A▲ » et « B▼ ».
  - *Retour de l'utilisateur au point d'arrêt :* un colimaçon n'est jamais accolé à une porte.
  - Dans un niveau **généré avec** le colimaçon, il occupe une **petite pièce ronde dédiée** : une cage ronde (salle `stairs`, qui ne compte pas dans le nombre de salles), reliée au reste par une seule porte.
  - Dans un niveau **existant** qui reçoit le colimaçon, il est posé **dans un coin** d'une salle : la zone touche deux murs, et ni porte, ni abord de porte, ni objet n'est à moins d'une case de la zone.
- Les autres lieux suivent §6.2 pour le choix de la salle.

### 6.2 Fonctions des salles autour d'un passage

Chaque thème peut indiquer des fonctions préférées près d'un passage descendant : la salle qui ouvre sur l'escalier vers le bas reçoit en priorité l'une d'elles. Exemples :

| Lieu | Fonctions préférées près de l'escalier descendant |
|---|---|
| Château | cuisine, cellier, salle des gardes |
| Temple | sanctuaire, sacristie |
| Crypte | chapelle d'entrée |
| Forteresse naine | entrepôt, forge |
| Mine | puits de mine |

L'attribution reste celle d'aujourd'hui pour tout le reste. Une retouche de fonction par le MJ l'emporte toujours.

### 6.3 Emprises et zones permises

La zone permise d'un nouveau niveau dépend du **contour figé** de son voisin, pas de son plan généré.

- **Étage au-dessus d'un bâtiment symétrique** *(choix de Claude)* :
  - un nouvel étage est symétrique par défaut, mais la case « Symétrique » n'est pas verrouillée : le MJ peut la décocher, et aucune autre opération (changement du dessous, Nouveau donjon) ne la change. Un étage non symétrique au-dessus d'un bâtiment est tiré dans les bandes de celui-ci : son sol reste dans leur sol *(révisé le 2026-12-17, choix B de l'utilisateur)* ;
  - même emprise, ou plus petite et contenue dedans ;
  - même axe.
- **Étage au-dessus d'un niveau non symétrique** : il doit tenir dans le rectangle englobant du niveau du dessous.
- **Un étage ne peut pas être une grotte.** Les modes Grottes, Caverne et Mixte sont masqués pour un étage. *(Choix de Claude.)*
- **Sous-sol** : n'importe quel mode. Sa zone permise est le rectangle englobant du niveau du dessus, agrandi d'un tiers de chaque côté. Il peut donc déborder.
- **Une grotte ignore le contour du niveau du dessus**, mais pas sa zone permise.

## 7. Formes des passages

La forme d'un passage est **déduite au moment du rendu** d'après le niveau du **haut** : elle suit donc un changement de lieu ou d'état. Ses deux extrémités occupent les mêmes zones de 3×3 ; le symbole y est dessiné à sa taille. *(Choix de Claude.)*

Le lieu et l'état ne servent à la génération qu'au moment de **créer** un passage, pour choisir sa place (§6). Changer ensuite le lieu ou l'état d'un niveau ne déplace jamais ses passages. Le générateur d'un niveau reste une fonction de ses réglages de génération et des zones imposées, comme aujourd'hui.

| Niveau du haut | Forme | Taille du symbole | Dessin en haut / en bas |
|---|---|---|---|
| Bâtiment symétrique | escalier droit (`stairs`) | 3×3 (cage) | volée descendante / volée montante |
| Tour de sorcier | colimaçon (`spiral`) | 3×3, rond | colimaçon |
| Salle taillée non symétrique | escalier (`stairs`) | 2×3 | volée contre un mur |
| Repaire gobelin, ou état « À l'abandon » | échelle (`ladder`) | 1×1 | trappe et échelle |
| Grottes, Caverne | puits (`shaft`) | 2×2 | gouffre avec corde / éboulis au pied |
| Mine | rampe (`ramp`) | 2×3 | rampe hachurée |

- Les nouveaux symboles sont dessinés dans les 4 styles, comme le reste du décor.
- Le décor des salles laisse libres la zone d'un passage et ses abords, comme pour les portes.
- Un passage créé en posant l'escalier dans une salle existante garde la forme prévue pour ce lieu, même si le niveau est un bâtiment symétrique : il est alors dessiné dans la salle, sans cage.

## 8. Lettres et légende

- Chaque passage porte une lettre, de haut en bas (A, B, C…).
- Sur le plan, près de l'extrémité, une petite étiquette : « A▼ » en haut, « A▲ » en bas.
- La page « Légende » du Plan MJ ajoute, pour chaque niveau, les lignes « A▼ vers Sous-sol 1 » et « A▲ vers Rez-de-chaussée ».
- Dans l'aperçu, l'info-bulle d'un passage indique le niveau d'arrivée. Un clic dessus affiche ce niveau.

## 9. Lien de partage

**Un donjon à un seul niveau garde exactement le lien d'aujourd'hui.**

Avec plusieurs niveaux :
- **Les clés actuelles, sans préfixe**, décrivent le rez-de-chaussée, ainsi que les réglages communs de dessin et de grille.
- **`nv`** : la liste des niveaux présents, par exemple `nv=1,0,-1`.
- **Clés préfixées** par la marque du niveau, `e1.` pour l'étage 1 et `s1.` pour le sous-sol 1 : chaque autre niveau a ses clés de génération, d'ambiance et de retouches, par exemple `s1.seed`, `s1.rooms`, `s1.shapes`, `s1.th`, `s1.et`, `s1.pil`, `s1.dk`, `s1.fn`.
- **Passages** : pour chacun, sa lettre, ses deux niveaux et la position de ses zones.
- **Contours figés** : les bandes d'un niveau symétrique, ou la zone d'un autre niveau.
- Une clé préfixée absente prend la valeur par défaut, comme aujourd'hui.
- La syntaxe exacte des clés de contour et de passage est laissée au constructeur ; elle doit rester lisible et compacte.

## 10. Interface

```
┌──────────────────────────┐  [Étage 1][Rez-de-chaussée][Sous-sol 1]  [+ étage][+ sous-sol]
│ Salles  [====|---] 16    │  ┌──────────────────────────────────────────┐
│ Lieu    Château ▾        │  │                                          │
│ ☑ Symétrique             │  │      plan du niveau sélectionné           │
│ État    En activité ▾    │  │      A▲  … B▼                            │
│ Dessin  Encre tissée ▾   │  │                                          │
│ [⟲ Autre tirage] [◀]     │  └──────────────────────────────────────────┘
│ Seed : x7k2  modifier    │
│ Nouveau donjon           │
│ ▸ Plan  ▸ Portes  ▸ Export
```

- **Onglets de niveau** au-dessus de l'aperçu :
  - un clic choisit le niveau affiché ;
  - le niveau le plus haut et le plus bas ont une croix pour être retirés ; le rez-de-chaussée ne se retire pas ;
  - « + étage » et « + sous-sol » ajoutent un niveau, dans la limite de 5 au total ;
  - avec un seul niveau, la barre ne montre que les deux boutons d'ajout.
- **Le bloc du haut et les volets Plan et Portes s'appliquent au niveau sélectionné.** Le changement de lieu applique la forme par défaut du lieu à ce niveau seulement, comme aujourd'hui.
- **Le volet Plan** cache « Entrée » hors du rez-de-chaussée, et « Environnement » sur un sous-sol.
- **« Autre tirage »** relance le niveau sélectionné : nouvelle seed pour ce niveau seulement. L'historique (◀) garde les 20 derniers états du donjon entier.
- **« Nouveau donjon »** relance tout : tous les niveaux, leurs contours et leurs passages (§5.3).
- **Nouveau niveau.** Il reprend le lieu et l'état du niveau voisin et reçoit une seed dérivée. Les niveaux existants ne bougent pas (§5.5).
  - Un étage au-dessus d'une grotte, ou avec un lieu en grottes, prend le mode « Variées ».
  - Pour un étage, le nombre de salles vaut 60 % de celui du voisin, arrondi, au minimum 4.
  - Pour un sous-sol, il est égal à celui du voisin.
- **Les retouches** (piliers, portes, fonctions) sont propres à chaque niveau. Relancer un niveau efface ses retouches, et seulement les siennes. Ajouter ou retirer un niveau n'efface aucune retouche.
- **Les avertissements** (salles manquantes…) indiquent le niveau concerné.

## 11. Exports

Tous les exports couvrent **tous les niveaux**, dans l'ordre du plus haut au plus bas. Le pied de chaque page porte en plus le nom du niveau.

- **Plan MJ** : une page de plan par niveau, puis une page « Légende » par niveau, avec les fonctions et les passages.
- **Grand format en tuiles** : les tuiles de chaque niveau à la suite, avec un plan d'assemblage par niveau.
- **Une salle par page** : les salles de chaque niveau à la suite. Le titre porte le niveau, par exemple « Sous-sol 1 — 3. Caserne ».
- **Image pour VTT (PNG)** :
  - une image par niveau, toutes avec **le même cadre**, à savoir le rectangle qui englobe tous les niveaux dans le repère commun ;
  - elles ont donc la même taille en pixels et la même origine, et se superposent exactement dans une table virtuelle ;
  - les fichiers sont téléchargés l'un après l'autre (`…-etage-1.png`, `…-rez-de-chaussee.png`…). Le navigateur peut demander l'autorisation de télécharger plusieurs fichiers.
- **Plan vectoriel (SVG)** : un fichier par niveau, avec le même cadre commun.
- **Avec un seul niveau**, tous les exports sont identiques à aujourd'hui.

## 12. Ce qui ne change pas

- Un donjon à un seul niveau : génération, rendu, retouches, exports et lien identiques octet pour octet. `GENERATOR_VERSION` n'est pas augmenté pour ce cas.
- Les règles de vérification d'un niveau (accessibilité, portes, murs) valent pour chaque niveau. S'y ajoutent :
  - chaque extrémité de passage est dans une salle accessible depuis l'arrivée du niveau ;
  - les deux extrémités d'un passage ont la même emprise ;
  - aucun niveau autre que le rez-de-chaussée n'a de porte extérieure ;
  - un étage au-dessus d'un bâtiment symétrique est contenu dans son emprise ;
  - ajouter puis retirer un niveau rend le donjon de départ identique ;
  - relancer un niveau laisse tous les autres identiques, retouches comprises ;
  - avec plusieurs niveaux, aucune cage d'escalier n'est sans passage, sauf celles d'un niveau qui n'a pas été relancé depuis l'ajout de son premier voisin (§6.1).

## 13. Laissé au constructeur

- L'algorithme qui garantit qu'une salle couvre une zone imposée dans un donjon classique ou en grottes (§5.4). Exemples : salle amorce sur chaque zone puis croissance qui les relie, ou décalage du plan et tentatives. Il doit respecter la zone permise et rester déterministe.
- La génération de secours (§5.4) et le repli quand aucune salle du voisin n'a de zone 3×3 libre (§5.5).
- Le tirage des bandes d'un étage contenu dans celles du dessous (§6.3).
- Le nombre de tentatives et les sous-seeds.
- La syntaxe des clés de contour et de passage dans le lien (§9).
- Le dessin exact des nouveaux symboles, sous réserve d'un point d'arrêt visuel avec l'utilisateur.
- La structure interne du code (modules, types), en suivant les conventions du projet.

## 14. Choix faits par Claude, à vérifier

1. Un nouvel étage au-dessus d'un bâtiment symétrique est symétrique par défaut, case non verrouillée *(révisé le 2026-12-17, choix B de l'utilisateur)* ; un étage ne peut pas être une grotte ; un sous-sol peut être n'importe quoi (§6.3).
2. Hors du rez-de-chaussée, la galerie d'axe d'un niveau symétrique part de l'escalier d'arrivée ; tous les niveaux gardent l'orientation du rez-de-chaussée (§6.1).
3. Chaque passage réserve une zone de 3×3 sur ses deux niveaux ; le symbole y est dessiné à sa taille (§5.2, §7).
4. La tour de sorcier a un seul colimaçon commun à tous ses niveaux (§6.1).
5. L'escalier d'honneur occupe deux zones en miroir, sous une seule lettre (§5.2, §6.1).
6. Si un niveau ne parvient pas à respecter ses passages, une génération de secours le produit avec un avertissement, jamais une erreur (§5.4).
7. Contours figés : bandes ou zone enregistrées ; menu Emprise masqué une fois figé ; règles entre voisins vérifiées seulement à la création d'un passage (§5.3).
8. Retirer un niveau laisse le contour du voisin figé, jusqu'à sa prochaine relance s'il est redevenu seul (§5.3).
9. Une extrémité de passage dans un niveau non symétrique est une zone dans une salle ordinaire, sauf le colimaçon de la tour : pièce ronde dédiée sur un niveau généré avec lui, coin de salle sur un niveau existant ; la tour partage un même colimaçon (§6.1 bis).
10. La forme d'un passage est déduite au rendu ; le lieu et l'état ne servent qu'à placer un nouveau passage (§7).
11. Escalier d'honneur dans un niveau existant : deux zones en miroir si possible, sinon une (§6.1). Orientation d'un niveau symétrique quand le rez-de-chaussée ne l'est pas (§6.1).
12. Un niveau seul qui reçoit un voisin garde ses éventuelles cages d'escalier sans passage jusqu'à sa prochaine relance, puisqu'il ne doit pas bouger (§6.1).
13. Quand l'escalier est posé dans une salle existante d'un bâtiment symétrique, il est dessiné dans la salle, sans cage (§7).
