# Étape 5b : les 7 autres thèmes — conception

## 1. Intention

L'étape 5a a construit le mécanisme des thèmes : fonctions de salle, recettes de décor, placeur, symboles dans les 4 styles, états, menu de fonction, noms dans les exports. Elle a livré 4 thèmes : crypte, forteresse naine, égouts inondés, antre de dragon.

L'étape 5b ajoute les 7 thèmes restants, dont les listes de fonctions ont été validées par l'utilisateur (spec 5a §11). Chaque thème n'est presque qu'un fichier de données, plus les symboles des objets qui manquent encore.

## 2. Ce qui ne change pas

- Le mécanisme de 5a est repris tel quel : attribution des fonctions (E, F, G, P, \*), recettes, placeur, densité de 50 % avec au moins un objet par salle, états, menu de fonction, légende et titres des pages.
- Le plan ne change jamais. Sans thème, le rendu reste identique octet pour octet.
- Les 4 thèmes de 5a gardent exactement le même rendu : leurs empreintes de test ne bougent pas.

## 3. Approche

Une seule approche raisonnable, déjà choisie en 5a (« approche A ») : un fichier de thème par lieu, dans `src/decor/themes/`, et un symbole par nouvel objet, dans `src/render/decor/symbols.ts`, avec une empreinte dans `PROP_FOOTPRINT`. Les gabarits de salle tout faits et les thèmes sans décor ont été écartés en 5a.

## 4. Thèmes, identifiants et recettes

Identifiants URL (`th=`) : `castle`, `cave`, `temple`, `goblin`, `wizard`, `mine`, `elven`. Ordre dans le menu Thème : Aucun, puis les 11 thèmes dans l'ordre de la liste d'origine (Château, Crypte, Égouts inondés, Caverne, Temple abandonné, Forteresse naine, Repaire gobelin, Antre de dragon, Tour de sorcier, Mine abandonnée, Ruines elfiques).

Les recettes sont **mes propositions**. Les objets marqués *nouveau* sont à dessiner. Les règles de pose sont celles de 5a : `wall` (contre un mur), `row` (en rangées), `center`, `corner`, `scatter`. *Mise à jour (style symétrique §6 bis) :* la literie de la caserne (château), des cellules de moines (temple), des appartements (sorcier, elfes) et du dortoir des mineurs suit `wall-row` (rangées le long des murs longs, face à face) ; le dortoir gobelin garde `wall`.

**Château** (`castle`)
- salle des gardes (E) : table au centre, tonneaux contre les murs ;
- cellules (P) : grilles de cellule, chaînes ;
- salle de torture : chevalet *nouveau* au centre, brasero *nouveau*, chaînes ;
- armurerie : râteliers d'armes ;
- caserne\* : paillasses, coffres ;
- réserve\* : tonneaux, caisses ;
- bureau du geôlier : bureau *nouveau*, étagère, coffre ;
- puits : puits *nouveau* au centre ;
- salle d'audience (G) : trône, braseros aux angles, bancs d'église en rangées (l'assistance face au trône), statues contre les murs, bougies ;
- trésor (F, P) : coffres, tas de pièces.

**Caverne** (`cave`)
- grotte d'entrée (E) : rochers *nouveau* ;
- tanière\* : nid *nouveau*, ossements ;
- champignonnière\* : champignons *nouveau* en semis ;
- lac souterrain (G) : bassin d'eau (`pool`) ;
- gouffre : gouffre *nouveau* (trou sombre de 2×2) au centre, rochers ;
- galerie de cristaux : cristaux *nouveau* contre les murs et en semis ;
- antre (F) : ossements, crânes, tas de pièces.

**Temple abandonné** (`temple`)
- narthex (E) : statues, bougies ;
- nef (G) : bancs d'église *nouveau* en rangées, autel ;
- sacristie : étagères, coffre ;
- cellules des moines\* (P) : lit *nouveau*, bureau ;
- réfectoire : grande table avec bancs ;
- bibliothèque : bibliothèques *nouveau* contre les murs, bureau ;
- salle des reliques : urnes, coffre, statues ;
- crypte : sarcophages, cercueils ;
- sanctuaire (F) : autel au centre, braseros et statues aux angles, bougies contre les murs et en semis, urnes.

**Repaire gobelin** (`goblin`, « gobelins/orcs »)
- poste de garde (E) : caisses, ossements ;
- dortoir\* : paillasses, foyer *nouveau* ;
- garde-manger : carcasses, tonneaux, caisses ;
- chenil à loups : cages *nouveau*, os, chaînes ;
- salle des fêtes (G) : grande table avec bancs, foyer, tonneaux ;
- cachot (P) : grilles de cellule, chaînes ;
- hutte du chaman : totem *nouveau*, chaudron *nouveau*, crânes ;
- salle du chef (F) : trône, braseros aux angles, foyer (multiplié dans les très grandes salles), crânes, râtelier d'armes, coffre, ossements ;
- butin (F, P) : coffres, tas de pièces, caisses.

**Tour de sorcier** (`wizard`)
- vestibule gardé (E) : statues ;
- bibliothèque : bibliothèques, bureau ;
- laboratoire : table, chaudron, étagères ;
- réserve d'ingrédients : étagères, tonneaux, urnes ;
- ménagerie : cages ;
- cercle d'invocation : cercle d'invocation *nouveau* (3×3) au centre, bougies aux angles et en semis, brasero, 1 ou 2 bibliothèques contre les murs, crânes en semis ;
- appartements : lit, bureau, coffre ;
- observatoire : lunette *nouveau* au centre, bureau, bibliothèques et coffre contre les murs ;
- chambre forte (F, P) : coffres, tas de pièces.

**Mine abandonnée** (`mine`)
- carreau d'entrée (E) : wagonnet *nouveau*, caisses ;
- galerie d'extraction\* : tas de minerai *nouveau*, rochers, wagonnet ;
- dépôt de minerai\* : tas de minerai, wagonnets ;
- réserve d'outils : râteliers d'outils *nouveau*, caisses ;
- dortoir des mineurs : paillasses, coffre ;
- fonderie : forge, enclume, tonneaux ;
- puits effondré : gouffre, rochers ;
- filon maudit (F) : cristaux, crânes, ossements.

**Ruines elfiques** (`elven`)
- portique (E) : statues ;
- jardin intérieur (G) : fontaine *nouveau* (2×2) au centre, arbres *nouveau* en semis (plus nombreux), statues contre les murs ;
- salle des chants : statues, bougies ;
- bibliothèque : bibliothèques, bureau ;
- bains : bassin d'eau (`pool`) ;
- appartements\* : lit, coffre ;
- salle du conseil : table ronde *nouveau* (3×3) au centre, statues ;
- sanctuaire lunaire (F) : fontaine au centre, autel et statues contre les murs, arbres aux angles, bougies en semis.

*(Décor autour des objets centraux uniques : salle d'audience, sanctuaire, salle du chef, cercle d'invocation, observatoire, jardin intérieur et sanctuaire lunaire enrichis à la demande de l'utilisateur, après la vérification des très grandes salles où ces salles restaient peu couvertes.)*

## 5. Nouveaux objets (24)

Empreintes en cases (avant rotation) ; une variante plus petite quand l'empreinte risque de ne pas tenir.

| Objet | Id | Empreinte |
|---|---|---|
| chevalet | `torture-rack` | 1×2 |
| brasero | `brazier` | 1×1 |
| bureau | `desk` | 2×1 |
| puits | `well` | 1×1 |
| rochers | `boulder` | 1×1 |
| nid | `nest` | 2×2, plus petit : `bones` |
| champignons | `mushrooms` | 1×1 |
| gouffre | `chasm` | 2×2, plus petit : `boulder` |
| cristaux | `crystals` | 1×1 |
| banc d'église | `pew` | 3×1 |
| lit | `bed` | 1×2, plus petit : `bedroll` |
| bibliothèque | `bookshelf` | 2×1 |
| foyer | `firepit` | 1×1 |
| cage | `cage` | 1×1 |
| totem | `totem` | 1×1 |
| chaudron | `cauldron` | 1×1 |
| cercle d'invocation | `summoning-circle` | 3×3, plus petit : `candles` |
| lunette | `telescope` | 1×1 |
| wagonnet | `minecart` | 1×1 |
| tas de minerai | `ore` | 1×1 |
| râtelier d'outils | `tool-rack` | 2×1 |
| arbre | `tree` | 1×1 |
| fontaine | `fountain` | 2×2, plus petit : `urn` |
| table ronde | `round-table` | 3×3, plus petit : `table` |

Règles de dessin de 5a §6.2 : coordonnées en cases, encre et trait du style, léger décalage en style encré, aucun détail sous 0,08 case, reconnaissables à 5 mm par case. Le gouffre est une tache d'encre pleine aux bords irréguliers (lisible comme un trou). Les variantes brisées de l'état À l'abandon existent déjà pour tonneau, caisse, statue, table et urne ; aucune nouvelle variante n'est exigée.

## 5 bis. Corrections après la relecture finale (demande de l'utilisateur)

- **Totem :** dessiné vu de dessus (base ronde, têtes ou ailes rayonnantes), lisible à toutes les rotations.
- **Tas de minerai :** distinct des rochers et des gravats : pépites anguleuses pleines dans un petit tas, avec un éclat.
- **Râtelier d'outils :** pioche et pelle reconnaissables (fer de pioche en croissant, pelle en feuille) sur une barre murale.
- **Petites salles vides :** repli du placeur décrit dans la spec 5a §6.1. Il change le décor des seules salles qui étaient vides, y compris dans les 4 thèmes de 5a ; les empreintes figées sont mises à jour avec un commentaire.

## 6. Point d'arrêt

Une fois les symboles dessinés : planche de tous les nouveaux objets dans les 4 styles, et le même plan dans chacun des 7 thèmes, montrés à l'utilisateur avant le menu et les exports.

## 7. Tests

- Chaque thème : listes conformes à l'annexe 5a §11 (ordre, marqueurs, \*), au moins une fonction répétable.
- Chaque `PropId` des recettes a une empreinte et un symbole ; chaque symbole se dessine dans les 4 styles sans nombre à plus de 2 décimales.
- URL : `th=` accepte les 7 nouveaux identifiants ; un identifiant inconnu est ignoré.
- Balayage existant du placeur étendu aux 11 thèmes : ouvertures libres, allée de circulation, cartouche dégagé.
- Les 4 thèmes de 5a : SVG inchangé (empreintes).

## 8. Choix faits par moi, à vérifier

- Toutes les recettes de §4 et la liste d'objets de §5.
- Identifiants anglais courts, comme en 5a.
- Ordre du menu Thème selon la liste d'origine (le menu de 5a suivait l'ordre de réalisation).
- « Repaire gobelins/orcs » s'affiche « Repaire gobelin » dans le menu, pour tenir dans la largeur du panneau.
