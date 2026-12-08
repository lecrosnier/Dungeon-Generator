# Générateur de donjons — Étape 1 : le socle

*Document de conception — 2026-12-08*

## 1. Intention

L'utilisateur prépare des campagnes de jeu de rôle et veut un générateur de plans de donjons en vue de dessus : procédural, **répétable par seed**, exportable en image ou PDF, avec une grille optionnelle (carrés ou hex), et piloté par une interface graphique simple.

Le projet complet est découpé en 6 étapes (voir §9). Cette étape 1 pose **le socle** : un moteur de génération déterministe et un aperçu dans le navigateur. Les étapes suivantes (rendu encre, exports, formes de salles, topologie avancée, multi-niveaux, thèmes, légende) viennent se brancher dessus sans réécriture.

Pour l'étape 1, réussir veut dire : choisir une seed et quelques paramètres dans une page web, voir un plan cohérent, et retrouver exactement le même plan plus tard avec la même seed et les mêmes paramètres (par exemple en rouvrant l'URL).

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs (étape 1)
- Projet **Vite + TypeScript** (sans framework d'interface), tests **Vitest**.
- **Générateur pseudo-aléatoire seedé** avec sous-flux nommés par étape de génération.
- **Modèle de données** du donjon prévu pour les étapes suivantes (plusieurs niveaux, formes de salles, types de portes, rôles, décor), même si l'étape 1 n'en remplit qu'une partie.
- **Génération par croissance depuis l'entrée** (approche A, §5) : salles rectangulaires, un seul niveau, connexions par couloir ou directes, boucles.
- **Paramètres** : seed, nombre de salles, nombre de couloirs, type de connexion préféré, position de l'entrée, taux de boucles.
- **Aperçu SVG sobre** avec numéros de salles et entrée signalée.
- **Paramètres synchronisés avec l'URL**.
- **Interface en français**, tous les textes dans un fichier de traduction (anglais ajouté plus tard).

### Non-objectifs (étapes ultérieures, ne pas faire maintenant)
- Style encre (trait tremblé, hachures), grille carrés/hex, formats papier, exports PNG/SVG/PDF → étape 2.
- Salles non rectangulaires, grottes, types de portes (verrouillée, secrète…) → étape 3.
- Rôles avancés (boss, clés/portes verrouillées, culs-de-sac), multi-niveaux et escaliers → étape 4.
- Thèmes et décor → étape 5.
- Légende / feuille de clé → étape 6.
- Zoom / déplacement dans l'aperçu (l'aperçu s'ajuste simplement à la zone d'affichage).

### Anti-objectifs (rendraient l'étape ratée même si « ça marche »)
- **Non-déterminisme** : tout usage de `Math.random`, de l'heure, ou d'un ordre d'itération instable dans la génération.
- **Un modèle figé** sur « rectangle, un seul niveau, une seule sorte de porte » qui obligerait à tout refaire aux étapes 3-4.
- **Textes d'interface écrits en dur** dans le code au lieu de passer par la traduction.
- **Rendu mêlé à la génération** : le moteur doit produire un modèle pur, sans rien savoir du SVG ni du DOM.

## 3. Contraintes
- Node.js n'est pas encore installé sur la machine de l'utilisateur : à installer avant de coder (nvm + Node 22 LTS dans le dossier personnel, ou installation système par l'utilisateur).
- Navigateurs récents uniquement (pas de compatibilité ancienne).
- Dépendances minimales : `vite`, `typescript`, `vitest`. Rien d'autre à l'étape 1.
- Toute la géométrie en **entiers** (coordonnées de cases), aucun flottant dans la génération : cela évite les écarts d'arrondi entre machines.

## 4. Approches envisagées

| Approche | Principe | Pour | Contre |
|---|---|---|---|
| **A. Croissance depuis l'entrée** ✅ | On pose l'entrée à la position demandée, puis chaque salle s'accroche à une salle existante, collée (porte) ou via un couloir ; des boucles sont ajoutées à la fin. | Position de l'entrée, ratio couloir/direct et nombre de couloirs en découlent naturellement ; profondeur depuis l'entrée disponible pour placer boss et clés plus tard ; rendu « module classique » compact. | Les boucles demandent une passe dédiée. |
| B. Dispersion puis maillage | Salles éparpillées, reliées par triangulation de Delaunay + arbre couvrant minimal + boucles. | Aspect aéré, boucles faciles. | Connexion directe et position de l'entrée deviennent des cas particuliers. |
| C. Découpage récursif (BSP) | Partition récursive de l'espace. | Simple. | Plans quadrillés et monotones, mal adapté aux grottes. Écartée. |

**Choix de l'utilisateur : A.**

## 5. Conception

### 5.1 Modèle spatial
- Le monde est une grille de **cases entières** (1 case = 1,5 m / 5 ft par convention, utile plus tard pour l'échelle).
- Tout ce qui est praticable est un ensemble de **cases de sol** : salles et couloirs. Les murs sont **implicites** : toute case non-sol voisine d'une case de sol est un mur. Le rendu de l'étape 2 tracera les contours à partir de là.
- **Règle d'écart** : deux zones de sol qui ne sont pas reliées volontairement doivent être séparées d'au moins **1 case de mur** (aucune case de sol voisine, diagonales comprises, entre une salle et un élément qui ne lui est pas connecté).
- **Connexion directe** : deux salles séparées par exactement 1 case de mur, avec une **porte** posée dans cette case.
- **Couloir** : chemin d'**une case de large**, droit ou en L (un seul coude à l'étape 1), avec une porte à chaque extrémité, dans la case de mur de chaque salle.

### 5.2 Modèle de données (`src/core/model.ts`)
Esquisse (les noms de champs peuvent être ajustés par le développeur, la structure non) :

```ts
interface Dungeon {
  generatorVersion: number;     // incrémenté à chaque changement qui modifie la sortie pour une seed donnée
  params: GenerationParams;
  levels: Level[];              // étape 1 : toujours 1 niveau
  warnings: GenerationWarning[]; // ex. « 12 salles placées sur 15 demandées »
}

interface Level {
  index: number;
  bounds: Rect;                 // zone de travail de ce niveau
  rooms: Room[];
  corridors: Corridor[];
  doors: Door[];
  connections: Connection[];    // graphe salle ↔ salle
}

interface Room {
  id: number;                   // = numéro affiché, attribué dans l'ordre de parcours depuis l'entrée
  shape: { kind: 'rect'; rect: Rect };  // union discriminée : 'circle', 'octagon', 'cave'… à l'étape 3
  role: RoomRole;               // étape 1 : 'entrance' | 'normal' ; 'boss', 'key'… à l'étape 4
  depth: number;                // distance en salles depuis l'entrée (parcours en largeur)
}

interface Corridor { id: number; cells: Point[] }   // cases dans l'ordre du chemin

interface Door {
  id: number;
  at: Point;                    // case de mur occupée par la porte
  orientation: 'h' | 'v';
  kind: 'normal';               // 'locked', 'secret', 'portcullis', 'arch' à l'étape 3
  outside?: true;               // porte d'entrée vers l'extérieur du donjon
}

interface Connection {
  id: number;
  a: number; b: number;         // ids de salles
  via: { kind: 'direct'; door: number } | { kind: 'corridor'; corridor: number; doors: [number, number] };
  isLoop: boolean;              // ajoutée par la passe « boucles »
}
```

Points de prévoyance : les formes de salle, les rôles et les types de porte sont des unions extensibles ; un `Dungeon` contient une liste de niveaux ; le décor (étape 5) s'ajoutera en champ `features` du `Level`.

### 5.3 Générateur pseudo-aléatoire (`src/core/rng.ts`)
- Hachage de la seed texte en 128 bits (`cyrb128`), puis générateur `sfc32`.
- API : `next()` (réel dans [0,1)), `int(min, max)` (bornes incluses), `pick(array)`, `weighted(items, weights)`, `shuffle(array)` (copie), `chance(p)`.
- **Sous-flux** : `rng.fork(label)` crée un générateur indépendant dérivé de `seed + ":" + label`. Chaque étape de génération a son propre flux (`"layout"`, `"loops"`… puis `"doors"`, `"decor"`, `"legend"` plus tard), afin qu'un réglage qui ne touche qu'une étape (par ex. le thème) ne change pas le plan.
- Seed vide ⇒ l'interface en tire une au hasard (mots lisibles ou base 36, au choix du développeur) et l'écrit dans le champ : la génération elle-même ne voit jamais de seed vide.

### 5.4 Paramètres (`src/core/params.ts`)

| Paramètre | Type | Défaut | Bornes / valeurs |
|---|---|---|---|
| `seed` | texte | aléatoire | non vide |
| `roomCount` | entier | 12 | 2 – 60 |
| `connectionPreference` | `'corridor'` \| `'direct'` | `'corridor'` | |
| `corridorCount` | `'auto'` \| entier | `'auto'` | 0 – (nombre de connexions) |
| `entrance` | `'edge-n'` \| `'edge-s'` \| `'edge-e'` \| `'edge-w'` \| `'edge-any'` \| `'center'` | `'edge-s'` | |
| `loopRate` | réel | 0,15 | 0 – 0,5 |

Relation entre `connectionPreference` et `corridorCount` (**validée par l'utilisateur : N est une cible approximative**) :
- `corridorCount = 'auto'` : chaque connexion est un couloir avec une probabilité de 75 % si la préférence est « couloir », 25 % si elle est « direct ».
- `corridorCount = N` : N est une **cible** sur l'ensemble des connexions (arbre + boucles). Pendant la croissance, le type de chaque connexion est choisi pour viser la part de N qui revient à l'arbre (estimée à partir du nombre de boucles prévu) ; la passe « boucles » complète ensuite vers N. Le résultat peut s'écarter de ±1 lorsqu'une boucle prévue ne peut pas être placée, sans avertissement ; au-delà de ±1, un avertissement est ajouté. La préférence sert à départager lorsqu'une connexion ne peut physiquement être que d'un type.

Borne haute de `corridorCount` (**choix du concepteur**) : `normalizeParams` ne la plafonne qu'à `roomCount - 1 + round(loopRate × roomCount)` pour l'interface (maximum du contrôle). Une valeur plus haute présente dans l'URL est conservée telle quelle ; c'est le générateur qui fait au mieux et ajoute un avertissement. L'aller-retour URL reste ainsi sans perte.

**Version du générateur dans l'URL** (validé par l'utilisateur) : l'URL contient aussi `v=<generatorVersion>`. Ce n'est pas un paramètre de génération : le code ne garde qu'une seule version du générateur. Si la version d'une URL ouverte diffère de la version courante, l'interface affiche un avertissement (« ce plan a été créé avec la version X du générateur ; le résultat peut différer »), génère avec la version courante et met l'URL à jour. Les exports (étape 2) porteront aussi la version.

`edge-any` choisit le bord via le flux aléatoire. Une fonction `normalizeParams` applique bornes et valeurs par défaut ; `paramsToQuery` / `paramsFromQuery` gèrent l'URL (aller-retour sans perte).

Tailles de salle (fixes à l'étape 1, non exposées dans l'interface) : largeur et hauteur de 3 à 8 cases ; l'entrée de 3 à 6. Longueur de couloir : 2 à 8 cases.

### 5.5 Algorithme de génération (`src/gen/`)

`generate(params): Dungeon` est une **fonction pure**.

1. **Zone de travail** : un carré dont le côté est calculé à partir de `roomCount` et de la surface moyenne d'une salle (ordre de grandeur : côté ≈ √(roomCount × surface moyenne × 3), arrondi). Toutes les cases de sol doivent rester à l'intérieur, avec 1 case de marge pour le mur extérieur.
2. **Entrée** : salle posée contre le bord demandé (son mur extérieur coïncide avec la marge du bord), position le long du bord tirée au hasard ; ou au centre pour `center`. Une porte `outside` est placée dans son mur côté bord. Pour `center`, la porte extérieure est sur un côté tiré au hasard et la marque d'entrée suffit à la signaler.
3. **Croissance** : tant qu'il reste des salles à placer :
   - choisir une salle parente parmi les salles placées (pondération laissée au développeur ; viser des plans ramifiés plutôt qu'une longue chaîne) ;
   - choisir un côté, le type de connexion (§5.4), une taille de salle, et pour un couloir sa longueur et éventuellement un coude ;
   - placer la nouvelle salle (porte dans le mur commun pour une connexion directe, au bout du couloir sinon) ;
   - accepter si la règle d'écart (§5.1) et la zone de travail sont respectées, sinon réessayer (nombre d'essais borné par salle, puis changer de parent) ;
   - si aucun placement n'est possible après le budget total d'essais : **recommencer toute la génération avec une zone de travail agrandie** (côté × 1,25, arrondi à l'entier, jusqu'à 3 fois), en dérivant le flux aléatoire de la tentative (`fork("layout#2")`…) pour rester déterministe. Ce n'est qu'après la dernière tentative qu'on garde le meilleur résultat avec un avertissement « X salles placées sur Y » (**choix du concepteur** : le nombre de salles demandé doit être atteint sur toute la plage 2–60 dans l'immense majorité des cas, pas seulement avec les réglages par défaut).
4. **Boucles** : ajouter `round(loopRate × roomCount)` connexions supplémentaires entre salles non reliées qui peuvent l'être (connexion directe possible, ou couloir droit/en L sans collision, longueur ≤ 8). Les candidats sont évalués dans un ordre déterministe et on favorise les paires éloignées dans le graphe, pour que les boucles soient utiles en jeu.
5. **Profondeur et numérotation** : parcours en largeur depuis l'entrée (voisins dans l'ordre croissant d'identifiant interne), qui donne `depth` ; les salles sont renumérotées dans cet ordre (entrée = 1).

Règles de déterminisme : uniquement le générateur seedé, uniquement des entiers, pas de parcours de `Set`/`Map` dont l'ordre dépendrait d'autre chose que l'ordre d'insertion, tri explicite des listes de candidats.

### 5.6 Aperçu (`src/render/svg/preview.ts`)
- Fonction pure `renderPreview(level, options): string` (chaîne SVG), sans dépendance au DOM, réutilisable plus tard pour l'export.
- Cases de sol en blanc sur fond gris clair, contours des zones de sol, portes en petits rectangles, porte extérieure et salle d'entrée mises en évidence, numéro de salle au centre de chaque salle.
- Le SVG utilise un `viewBox` en unités de cases et s'ajuste à la zone d'affichage.

### 5.7 Interface (`src/ui/`)
- Une page : panneau de paramètres à gauche (empilé au-dessus de l'aperçu sur écran étroit), aperçu à droite.
- Contrôles :
  - seed (champ texte + bouton « seed aléatoire ») ;
  - nombre de salles ;
  - type de connexion préféré ;
  - nombre de couloirs (case « auto » + nombre) ;
  - position de l'entrée ;
  - taux de boucles.
- Régénération automatique à chaque changement (pas de bouton « Générer » nécessaire), URL mise à jour via `history.replaceState`, paramètres relus depuis l'URL au chargement.
- Les avertissements de génération sont affichés sous l'aperçu.
- Textes via `t('cle')` sur un dictionnaire `src/i18n/fr.ts` ; la structure accepte un second dictionnaire `en.ts` plus tard.

### 5.8 Organisation des fichiers
```
index.html
src/
  main.ts
  core/   rng.ts, model.ts, params.ts, geometry.ts (Rect, Point, tests de chevauchement/écart)
  gen/    generate.ts, layout.ts (zone, entrée, croissance), loops.ts, graph.ts (profondeur, numérotation)
  render/svg/preview.ts
  ui/     panel.ts, url.ts
  i18n/   index.ts, fr.ts
tests/    rng.test.ts, params.test.ts, generate.test.ts, preview.test.ts
```

### 5.9 Tests
- **RNG** : même seed ⇒ même suite ; seeds différentes ⇒ suites différentes ; `int` reste dans ses bornes ; sous-flux indépendants.
- **Déterminisme** : `generate(p)` deux fois ⇒ résultats identiques en profondeur ; quelques seeds « de référence » dont l'empreinte (hachage du modèle sérialisé) est figée dans les tests, à mettre à jour volontairement en même temps que `generatorVersion`.
- **Invariants**, vérifiés sur une centaine de seeds et plusieurs combinaisons de paramètres :
  - toutes les salles sont accessibles depuis l'entrée ;
  - règle d'écart respectée ;
  - tout le sol est dans la zone de travail ;
  - l'entrée touche le bord demandé (ou est au centre) ;
  - chaque porte est dans une case de mur adjacente aux deux zones qu'elle relie ;
  - avec `corridorCount = N`, le nombre de couloirs est à ±1 de N (ou un avertissement est présent) ;
  - `roomCount` est atteint avec les paramètres par défaut.
- **Paramètres** : bornage, aller-retour URL sans perte, détection d'une version d'URL différente.
- **Aperçu** : le SVG produit est bien formé et contient un numéro par salle.

## 6. Décisions de l'utilisateur (projet complet)
Application web locale ; style encre stylisée (étape 2) ; grille en simple superposition ; trois modes de salles au choix (étape 3) ; A4 + case de 1 pouce par défaut, autres formats possibles ; niveaux en une page chacun ou tous ensemble (au choix) ; topologie avancée ; position de l'entrée paramétrable ; feuille de clé en liste simple ou en description courte (au choix) ; interface en français, anglais plus tard ; 14 thèmes (classique, épuré, à l'abandon, toiles d'araignées, crypte, égouts inondés, caverne, temple abandonné, forteresse naine, repaire de gobelins/orcs, antre de dragon, tour de sorcier, mine abandonnée, ruines elfiques) ; génération par croissance depuis l'entrée.

Décisions prises après relecture : une URL d'une ancienne version du générateur affiche un avertissement, sans conserver l'ancien code ; le nombre de couloirs est une cible approximative (±1).

## 7. Choix du concepteur
- TypeScript sans framework d'interface.
- Murs implicites d'une case d'épaisseur, couloirs d'une case de large.
- Valeurs par défaut et bornes du §5.4, tailles de salles fixes.
- Entrée par défaut : bord sud.
- Borne haute de `corridorCount` appliquée seulement dans l'interface ; une valeur trop haute venant de l'URL est conservée et produit un avertissement.
- Agrandissement automatique de la zone de travail (jusqu'à 3 fois) pour atteindre le nombre de salles demandé.

## 8. Laissé au développeur
Pondération du choix de la salle parente, budget d'essais, formule exacte de la zone de travail, format des seeds aléatoires, style visuel précis de l'aperçu et du panneau, noms internes.

## 9. Feuille de route (rappel)
1. **Socle** (ce document)
2. Rendu encre, grille, formats et exports
3. Formes de salles, grottes, connexion directe avancée, types de portes
4. Topologie avancée (boss, clés/portes verrouillées, culs-de-sac), multi-niveaux et escaliers
5. Thèmes et décor
6. Légende et feuille de clé, PDF multipage
