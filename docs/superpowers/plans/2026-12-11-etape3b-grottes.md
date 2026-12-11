# Étape 3b — Grottes, caverne, mixte, grandes salles, portes de passage et barricades : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** trois modes souterrains (Grottes, Caverne, Mixte) dessinés en contours organiques, des grandes salles dans tous les modes, des emplacements de porte dans les couloirs et les boyaux (porte + barricade qui bouchent tout le passage), tirés en pourcentage et retouchables au clic.

**Architecture :** les grottes restent sur la grille de cases (approche A de la spec). Une grotte est une forme `cave` (liste de cases) ; un boyau est un `Corridor` de style `cave` ; les zones contiguës sont reliées par des connexions `open`. Les générateurs de grotte vivent dans `src/gen/caves/` et produisent le même `Draft` que `growLayout`, finalisé par `finalize`. Le rendu lisse le sol des grottes (marching squares sur champ flouté) ; les emplacements de passage sont des `Door` (`passage` renseigné, `kind: 'none'` par défaut) numérotés après les portes existantes.

**Tech Stack :** existant (Vite, TypeScript strict, Vitest, Node 22 via nvm, jsPDF, svg2pdf.js). Aucune dépendance nouvelle.

**Spec :** `docs/superpowers/specs/2026-12-11-etape3b-grottes-design.md` — à lire avant chaque tâche. Contexte : spec 3a `docs/superpowers/specs/2026-12-08-etape3a-formes-portes-design.md` ; prototype jetable `/tmp/claude-1000/s/938744306698/scratchpad/caves/proto.ts` (formes, automate, marching squares — idées, pas du code à reprendre tel quel) et aperçus `apercus-prototype/etape3b-proto-*.png`.

## Global Constraints

- Aucune dépendance ajoutée.
- `src/core`, `src/gen`, `src/render`, `src/export/pages.ts`, `src/export/clip.ts` : aucun accès au DOM. Le rendu ne consomme jamais les flux aléatoires de génération.
- Nouveaux tirages sur des sous-flux dédiés : `fork('caves')` (formes de grotte, caverne, mixte), `fork('big')` (grandes salles), `fork('passages')` (portes de passage). Avec `shapes=rect|varied`, `big=0`, `pd=0` : aucun tirage nouveau, plan et rendu statique **identiques octet pour octet** à 3a (empreintes de `tests/regression.test.ts` inchangées pour le tracé et le rendu).
- `GENERATOR_VERSION` reste 2 (ruling du plan : le tracé des modes existants ne change pas ; les emplacements de passage vides s'ajoutent au `Level`, les empreintes `hashDungeon` concernées sont mises à jour avec un commentaire).
- Champs nouveaux optionnels quand ils ont une valeur par défaut (`Corridor.style` absent = `built`, `Door.passage` absent = porte de salle), pour ne pas changer la sérialisation de l'existant inutilement.
- Même `(params, retouches, options de rendu, requête)` ⇒ SVG identique ; nombres à 2 décimales au plus (`f()` de `src/render/fmt.ts`).
- Tout texte visible via `t()` ; identifiants en anglais, textes en français.
- Valeurs de la spec : boyau 1–2 cases ; grotte rayon 2,5–5,5, ellipse 0,8–1,25 ; fusion ≈ 22 % (centres à 0,55–0,75 × somme des rayons) ; caverne : cercles rayon 6–12 (≈ 15 zones), automate à la demi-case 46 % / 6 itérations / roche si ≥ 5 sur 9, case = sol si ≥ 2 demi-cases sur 4, zones espacées ≥ 9 cases ; grottes isolées min(6, max(0, ⌊total/5⌋)), ≥ 1 dès 6 salles ; mixte 35 % de salles taillées ; grandes salles 0–3, grande 10–14, très grande 15–20, rondes grandes 11–15 / très grandes 17–19 (impairs) ; `pd` 0–100 défaut 0 ; cycle de passage aucune → normale → verrouillée → secrète → herse → barricade → aucune ; lettres `dk` : `n l s p a` + `x` (aucune) + `b` (barricade) ; URL `shapes=caves|cavern|mixed`, `pd`, `big`, `bigs=l|xl`.
- Performance : caverne 40 zones + 6 grottes isolées : `generate` < 300 ms et `renderLevel` < 300 ms en Node ; page PDF < 1 s.
- Commits en français, terminés par `Co-Authored-By: <modèle qui a écrit le commit> <noreply@anthropic.com>`.

## Review Focus

1. **Boyau qui n'atteint pas la caverne** (débouché bouché par la roche de l'automate, défaut vu au prototype) : toute salle accessible, sur 200 seeds Caverne → test tâche 4.
2. **Petits nombres de salles** (`rooms=2..5` en Grottes/Caverne/Mixte avec `big=3&bigs=xl`) : pas d'exception, priorité au nombre de salles, avertissements `big-short`/`rooms-short` → tests tâches 2, 3, 4, 5.
3. **URL trafiquée** (`shapes=foo`, `pd=150`, `pd=-3`, `big=9`, `bigs=q`, `dk=<porte de salle>:x`, `dk=<porte de salle>:b`, `dk=<passage>:a`) : valeurs ramenées aux bornes ou ignorées ; `x`/`b` refusés sur une porte de salle, `a` refusé sur un passage de grotte ; aucune erreur → tests tâches 1 et 9.
4. **Passage de 2 cases** (boyau large, bouche en biais) : porte + barricade couvrent tout l'intervalle entre les deux parois, aucune case de sol libre à côté → invariant tâche 7, test de rendu tâche 8.
5. **Modes existants inchangés** avec `big=0&pd=0` : empreintes de rendu de `tests/regression.test.ts` identiques → vérifié à chaque tâche (suite complète).

---

### Task 1 : Modèle, paramètres, URL, formes `cave`, invariants étendus

**Files :**
- Modify : `src/core/model.ts`, `src/core/params.ts`, `src/core/shapes.ts`, `src/i18n/fr.ts`, `tests/invariants.ts`, `src/gen/connectionKind.ts` (type seulement), `src/gen/layout.ts` (types `DraftConnection`)
- Test : `tests/params.test.ts`, `tests/shapes.test.ts`, `tests/invariants-mutation.test.ts`, `tests/regression.test.ts`

**Interfaces :**
- Produces :
  ```ts
  // model.ts
  RoomShape |= { kind: 'cave'; rect: Rect; cells: Point[] };   // cases absolues triées (y, x), 4-connexes
  DoorKind = 'normal' | 'locked' | 'secret' | 'portcullis' | 'arch' | 'barricade' | 'none';
  Corridor { id; cells; style?: 'cave' }                        // absent = galerie/couloir taillé
  Door { …; passage?: { width: number } }
  Connection.via |= { kind: 'open' } | { kind: 'tunnel'; corridor: number } | { kind: 'gallery'; corridor: number; door: number };
  GenerationParams.roomShapes: 'rect' | 'varied' | 'caves' | 'cavern' | 'mixed';
  GenerationParams.passageDoors: number;          // 0–100, URL pd
  GenerationParams.bigRooms: number;              // 0–3, URL big
  GenerationParams.bigRoomSize: 'large' | 'xlarge'; // URL bigs=l|xl
  GenerationWarning |= { code: 'big-short'; placed: number; requested: number };
  export const CAVE_MODES: ReadonlySet<GenerationParams['roomShapes']>; // caves, cavern, mixed
  // shapes.ts
  shapeCells(cave) = cells ; shapeDoorSlots(cave) = [] ; shapeBounds(cave) = rect ;
  shapeLabelCell(cave) = case la plus éloignée (Chebyshev) des cases hors forme, égalité → y puis x ;
  shapeOutline(cave) = { kind: 'organic' } ; translateShape(cave) translate rect et cells ;
  export function caveShape(cells: Point[]): RoomShape;          // trie, calcule rect
  // layout.ts
  DraftConnection.kind: ConnectionKind | 'tunnel' | 'open' | 'gallery'; DraftConnection.corridorStyle?: 'cave';
  ```
- `tests/invariants.ts` : `checkInvariants` accepte les nouveaux éléments : boyaux (`style: 'cave'`) exemptés des règles de largeur 1 et de longueur 2–8, mais 1–2 cases de large ; deux salles reliées `open` peuvent se toucher (4-voisines), toutes les autres règles d'écart restent ; un boyau touche directement ses deux salles (pas de case de porte) ; accessibilité depuis l'entrée par toutes les connexions.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('URL : shapes=caves|cavern|mixed, pd, big, bigs aller-retour', …);
  test.each([['shapes=foo', 'rect'], ['pd=150', 100], ['pd=-3', 0], ['big=9', 3], ['bigs=q', 'large']])('valeur trafiquée %s', …);
  test('défauts : pd=0, big=0, bigs=large, clés absentes de la query par défaut', …);
  test('forme cave : cases, rect, cartouche au point le plus éloigné, translation', …);
  test('invariants : connexion open entre zones contiguës acceptée ; même contact sans open ⇒ violation', …);
  test('mutations : boyau de 3 cases de large, zone inaccessible, boyau qui ne touche pas sa salle ⇒ détectés', …);
  ```
  Plus : les empreintes existantes de `tests/regression.test.ts` passent sans modification.
- [ ] **Step 2 : lancer** — `source ~/.nvm/nvm.sh && npx vitest run tests/params.test.ts tests/shapes.test.ts tests/invariants-mutation.test.ts` : FAIL.
- [ ] **Step 3 : implémenter.** `normalizeParams` borne `pd` (entier 0–100), `big` (entier 0–3), `bigs`, et ramène un `shapes` inconnu à `rect`. `paramsToQuery` omet les clés à leur défaut. i18n : `warning.bigShort` = « {requested} grandes salles demandées, {placed} posées ».
- [ ] **Step 4 : lancer** — PASS ; suite complète ; `npx tsc --noEmit`.
- [ ] **Step 5 : commit** — `"Prépare le modèle des grottes, des grandes salles et des portes de passage"`.

---

### Task 2 : Grandes salles dans les modes Rectangulaires et Variées

**Files :**
- Create : `src/gen/big.ts`, `tests/big.test.ts`
- Modify : `src/core/shapes.ts` (`makeBigShape`), `src/gen/layout.ts`, `src/gen/generate.ts`

**Interfaces :**
- Consumes : `bigRooms`, `bigRoomSize`, warning `big-short` (tâche 1).
- Produces :
  ```ts
  // shapes.ts
  export function makeBigShape(kind: 'rect' | 'round' | 'octagon' | 'cross', rng: Rng, size: 'large' | 'xlarge'): RoomShape;
  // big.ts
  export class BigRoomPlanner {
    constructor(rng: Rng, params: GenerationParams);   // rng = fork('big') du flux de la tentative
    /** La croissance demande, avant chaque nouvelle salle, si elle doit être grande. */
    wantsBig(placedCount: number): boolean;            // vrai sur les ⌈…⌉ dernières salles tant que le quota n'est pas atteint
    pickParent(candidates: readonly DraftRoom[], depthOf: (key: number) => number): DraftRoom; // la plus profonde, égalité → clé
    shape(mode: 'rect' | 'varied'): RoomShape;         // rect : rectangle ; varied : rect/round/octagon/cross équiprobables
    placed(): number;
  }
  ```
- Règle de placement (choix du plan, la spec la laisse au concepteur) : les grandes salles sont tentées pendant le dernier tiers de la croissance, chacune rattachée à la salle déjà posée la plus profonde qui accepte un enfant ; échec ⇒ salle normale à la place, et `big-short` en fin de génération.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('big=0 : plans et rendus identiques (empreintes regression inchangées), aucun tirage dans fork(big)', …);
  test.each(['rect', 'varied'])('big=2 bigs=large en %s : 2 salles de côté 10–14, invariants OK', …);
  test('bigs=xlarge : côté 15–20 ; ronde très grande : diamètre impair 17–19', …);
  test('grandes salles en fin de parcours : profondeur ≥ médiane des profondeurs', …);
  test('rooms=3&big=3&bigs=xlarge : 3 salles au total, avertissement big-short si non logées', …);
  test('piliers : une grande salle taillée a des piliers (roomHasPillars)', …);
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** La taille de la zone de travail (`workAreaSide`) tient compte des grandes salles demandées (aire ajoutée ≈ côté²) pour qu'elles se logent ; avec `big=0`, `workAreaSide` inchangé. **Step 4 : lancer** — PASS ; suite ; tsc.
- [ ] **Step 5 : commit** — `"Ajoute les grandes salles en fin de parcours"`.

---

### Task 3 : Mode Grottes (chapelet)

**Files :**
- Create : `src/gen/caves/blob.ts`, `src/gen/caves/tunnel.ts`, `src/gen/caves/chain.ts`, `tests/caves.test.ts`
- Modify : `src/gen/generate.ts` (aiguillage par mode), `src/gen/finalize.ts` (connexions `tunnel`, `open`, `gallery`, corridors `style: 'cave'`)

**Interfaces :**
- Consumes : forme `cave`, `DraftConnection` étendu (tâche 1) ; `BigRoomPlanner` (tâche 2).
- Produces :
  ```ts
  export function caveBlob(rng: Rng, cx: number, cy: number, radius: number): RoomShape;          // blob.ts
  export function tunnelCells(rng: Rng, from: Point, to: Point, width: 1 | 2,
                              blocked: (p: Point) => boolean): Point[] | null;                   // tunnel.ts, sinueux, null si bloqué
  export function growCaves(rng: Rng, params: GenerationParams, side: number,
                            opts: { carvedRatio: number }): Draft;                                // chain.ts ; carvedRatio 0 ici
  ```
- `generate` : pour `caves`/`cavern`/`mixed`, `root.fork('caves')` remplace le flux `layout` ; mêmes tentatives (4, zone × 1,25) ; « Connexion préférée » et « Nombre de couloirs » ignorés, jamais de `corridors-off` (spec §5.5). Entrée : grotte d'entrée placée selon `entrance`, boyau court jusqu'au bord, porte extérieure `outside` (spec §5.4 ; elle recevra `passage` à la tâche 7).
- Fusion : enfant chevauchant son parent ⇒ deux salles, connexion `open`, cases partagées attribuées au parent (pas de case commune).

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test.each(seeds(100))('Grottes %s : invariants OK, nombre de salles atteint (rooms=20)', …);
  test('toutes les salles sont des grottes ; boyaux de 1 ou 2 cases de large', …);
  test('fusion : sur 100 plans, 10 à 35 % des liaisons sont open', …);
  test('boucles : loops=0.3 ajoute des boyaux entre grottes non voisines', …);
  test('rooms=2 et rooms=60 : pas d’exception', …);
  test('big=1 en Grottes : une très grande grotte (≥ 100 cases) en fin de parcours', …);
  test('même seed ⇒ même plan ; modes rect/varied inchangés', …);
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter** (valeurs de la spec §5.1 ; rasterisation : case gardée si son centre est dans la forme bruitée ; une case de roche au moins entre deux espaces non reliés). **Step 4 : lancer** — PASS ; suite ; tsc.
- [ ] **Step 5 : commit** — `"Génère des complexes de grottes reliées par des boyaux"`.

---

### Task 4 : Mode Caverne

**Files :**
- Create : `src/gen/caves/cavern.ts`, `src/gen/caves/zones.ts`, `tests/cavern.test.ts`
- Modify : `src/gen/generate.ts`

**Interfaces :**
- Consumes : `caveBlob`, `tunnelCells`, `caveShape` (tâches 1, 3).
- Produces :
  ```ts
  export function growCavern(rng: Rng, params: GenerationParams, side: number): Draft;              // cavern.ts
  export function cellularCavern(rng: Rng, circles: readonly { x: number; y: number; r: number }[]): Set<string>; // cases de sol (pointKey)
  export function splitZones(floor: ReadonlySet<string>, minSpacing: number): Point[][];           // zones.ts : graines aux maxima de distance, croissance simultanée
  ```
- Dimensionnement (spec §5.2) : grottes isolées = min(6, max(0, ⌊rooms/5⌋)), ≥ 1 dès 6 salles ; zones visées = rooms − isolées − grandes salles ; nombre de cercles et rayons croissent avec les zones visées ; écart ⇒ `rooms-short`. Grandes salles : grottes isolées agrandies (tâche 2). Le boyau d'une grotte isolée est **prolongé jusqu'à toucher une case de sol de la caverne**.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test.each(seeds(200))('Caverne %s : toute salle accessible, invariants OK', …);   // Review Focus 1
  test('forme globale non rectangulaire : aire du sol / aire de la boîte englobante < 0,7', …);
  test.each([2, 5, 15, 40, 60])('rooms=%i : nombre de salles atteint ou rooms-short', …);
  test('zones voisines reliées open ; graines espacées ≥ 9 cases', …);
  test('performance : rooms=46 (≈ 40 zones + 6 isolées) generate < 300 ms', …);
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc.
- [ ] **Step 5 : commit** — `"Génère une caverne ouverte découpée en zones, avec des grottes isolées"`.

---

### Task 5 : Mode Mixte

**Files :**
- Modify : `src/gen/caves/chain.ts`, `src/gen/generate.ts`
- Test : `tests/caves.test.ts`

**Interfaces :**
- Consumes : `growCaves(…, { carvedRatio })` (tâche 3), `makeShape`/`ShapePicker` de 3a, `roundRooms`.
- Produces : `growCaves(rng, params, side, { carvedRatio: 0.35 })` pour `mixed`. Liaison grotte–grotte : boyau ; dès qu'une salle taillée est concernée : galerie (corridor sans `style`, 1 case, droite ou coudée) ; porte de salle côté salle taillée ; connexion `gallery` (une porte) entre grotte et salle taillée, `corridor` (deux portes) entre deux salles taillées.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test.each(seeds(100))('Mixte %s : invariants OK ; 20–50 % de salles taillées', …);
  test('galeries : largeur 1, droites ou coudées ; porte côté salle taillée seulement', …);
  test('round=2 en Mixte : 2 salles taillées rondes ou round-short', …);
  test('types de portes (doorMix) appliqués aux portes de salles taillées', …);
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc.
- [ ] **Step 5 : commit** — `"Ajoute le mode mixte grottes et salles taillées"`.

---

### Task 6 : Dessin des grottes, limites de zone, pages par zone

**Files :**
- Create : `src/render/organic.ts`, `src/render/parts/zoneBounds.ts`, `tests/render-caves.test.ts`
- Modify : `src/render/geometry.ts`, `src/render/svg.ts`, `src/render/parts/labels.ts`, `src/render/parts/grid.ts` si besoin, `src/export/pages.ts`

**Interfaces :**
- Consumes : formes `cave`, corridors `style: 'cave'`, connexions `open`.
- Produces :
  ```ts
  // organic.ts
  export function organicContours(isFloor: (x: number, y: number) => boolean, frame: Rect,
                                  pins: readonly { at: Point; orientation: 'h' | 'v'; width: number }[]): Point[][];
  // marching squares à pas ≤ 0,25 sur un champ flouté des cases ; boucles horaires, ordre déterministe ;
  // autour de chaque pin, le contour suit les bords de case sur 1 case de part et d'autre (spec §6).
  // zoneBounds.ts
  export function zoneBoundariesSvg(level: Level, geom: RenderGeometry, color: string, filter?: ReadonlySet<string>): string;
  ```
- `buildGeometry` : les cases des grottes et boyaux passent par `organicContours` (salles taillées et couloirs taillés inchangés) ; les cases de sol hors du contour lissé deviennent des `partialCells` (comme 3a) ; `contours`, `floorD`, `dist` cohérents. Les pins viennent des emplacements de passage (`Door.passage`, tâche 7) : en attendant, liste vide.
- Tremblé d'encre : déterministe, tiré de `fork('render')` comme les murs.
- Limite de zone : pointillé plus léger que la grille (trait ≈ 0,05, couleur `palette.grid` atténuée), entre salles reliées `open`, s'arrête aux parois ; présente dans tous les styles, sur le plan et les pages.
- Pages « une salle par page » : une zone a sa page, cadrée et masquée sur ses cases (`roomFloorFilter` existant), avec sa limite.
- Numéros des grottes et zones : `shapeLabelCell` (tâche 1).

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test.each(['caves', 'cavern', 'mixed'])('rendu %s dans les 4 styles : SVG déterministe, 2 décimales, aucun segment de mur aligné sur la grille plus long que 1,5 case dans les grottes', …);
  test('boyau de 1 case : largeur dessinée ≥ 0,8 case partout', …);
  test('limites de zone : un trait par paire open, absent sans connexion open', …);
  test('page de zone : cadrage sur la zone, limite présente', …);
  test('modes rect/varied : rendu identique (empreintes regression)', …);
  test('performance : Caverne rooms=46, renderLevel < 300 ms en Node', …);
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc ; `npm run build`.
- [ ] **Step 5 : aperçus** — produire `apercus-prototype/etape3b-grottes-<mode>-<style>.png` (3 modes × 4 styles, `rooms=20`, une grande salle sur un exemple) et une page de zone ; les regarder.
- [ ] **Step 6 : commit** — `"Dessine les grottes en contours organiques avec les limites de zone"`.

**⏸ POINT D'ARRÊT (spec §1)** : montrer les aperçus de l'étape 5 à l'utilisateur et attendre sa validation avant la tâche 7.

---

### Task 7 : Emplacements de passage et portes de passage générées

**Files :**
- Create : `src/gen/passages.ts`, `tests/passages.test.ts`
- Modify : `src/gen/generate.ts`, `tests/invariants.ts`, `tests/regression.test.ts` (empreintes `hashDungeon` seulement, avec commentaire)

**Interfaces :**
- Consumes : connexions et corridors de tous les modes (tâches 1–5), `doorMix`, `passageDoors`.
- Produces :
  ```ts
  /** Ajoute les emplacements de passage (kind 'none') après les portes existantes. */
  export function addPassageSlots(level: Level, caveMode: boolean): Level;
  /** Pose des portes sur une part `percent` des couloirs et boyaux ; arche sur passage de grotte ⇒ normale. */
  export function assignPassageDoors(level: Level, percent: number, mix: DoorMix, rng: Rng): Level; // rng = root.fork('passages')
  export function passageWidth(level: Level, door: Door): number;
  ```
- Emplacements (spec §7.1) : couloir taillé : un par segment droit ≥ 3 cases, case du milieu, jamais voisine d'une porte de salle ni d'un coude ; boyau : chaque bouche + le point le plus étroit ; porte extérieure des modes de grotte : reçoit `passage` ; deux emplacements jamais adjacents ; aucun entre zones `open`.
- Ordre : `generate` appelle `addPassageSlots` puis `assignPassageDoors` après `assignDoorKinds`. Avec `pd=0`, aucun tirage.
- Invariant nouveau : chaque emplacement traverse exactement le passage — les `width` cases à partir de `at` dans l'axe perpendiculaire au passage sont toutes du sol, et les deux cases au-delà sont de la roche.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('rect/varied pd=0 : tracé et rendu identiques ; seuls des Door kind none s’ajoutent, ids après les portes existantes', …);
  test('un emplacement par segment droit ≥ 3 cases d’un couloir taillé ; aucun sur un couloir de 2 cases', …);
  test.each(seeds(50))('Grottes %s : emplacements aux bouches et au point le plus étroit, largeur 1 ou 2, invariant de traversée OK', …);
  test('pd=100 : chaque couloir et boyau a une porte ; pd=50 : ≈ moitié ; pas d’arche sur passage de grotte', …);
  test('mutation : emplacement plus étroit que le passage ⇒ violation détectée', …);   // Review Focus 4
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc.
- [ ] **Step 5 : commit** — `"Ajoute les emplacements de porte dans les couloirs et les boyaux"`.

---

### Task 8 : Dessin des portes de passage et des barricades

**Files :**
- Create : `src/render/parts/barricade.ts`
- Modify : `src/render/parts/doors.ts`, `src/render/geometry.ts` (pins depuis `Door.passage`), `tests/door-kinds.test.ts`, `tests/render-caves.test.ts`

**Interfaces :**
- Consumes : `Door.passage`, `passageWidth` (tâche 7), `organicContours` pins (tâche 6).
- Produces :
  ```ts
  export function barricadeSvg(at: Point, orientation: 'h' | 'v', cells: number, palette: StylePalette, wall: DoorWall): string; // planches sur `cells` cases
  ```
- `doorsSvg` : `none` ⇒ rien ; largeur 1 ⇒ symbole de la porte (3a) ; largeur ≥ 2 ⇒ porte sur une case + `barricadeSvg` sur le reste, d'une paroi à l'autre ; `barricade` ⇒ planches sur toute la largeur. Planches : traits épais irréguliers en travers, distincts du mur, déterministes, dans les 4 styles.
- `buildGeometry` passe les emplacements de passage de grotte comme pins à `organicContours` (jambages droits).

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('passage largeur 2 : porte + barricade couvrent exactement les 2 cases ; les deux bords touchent le contour', …); // Review Focus 4
  test('kind none : aucun élément dessiné ; barricade : planches sur toute la largeur', …);
  test.each(STYLES)('%s : porte de passage et barricade présentes, déterministes', …);
  test('jambages : autour d’un emplacement de grotte, les sommets du contour sont sur les bords de case', …);
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc.
- [ ] **Step 5 : aperçus** — `apercus-prototype/etape3b-passages-<style>.png` (boyaux de 1 et 2 cases, chaque type, barricade seule) ; les regarder.
- [ ] **Step 6 : commit** — `"Dessine les portes de passage et les barricades"`.

---

### Task 9 : Retouches au clic, interface, vérification navigateur

**Files :**
- Modify : `src/core/retouches.ts`, `src/render/parts/hits.ts`, `src/render/svg.ts`, `src/ui/panel.ts`, `src/ui/app.ts`, `src/main.ts`, `src/i18n/fr.ts`, `src/style.css`, `index.html` (aide)
- Test : `tests/retouches.test.ts`, `tests/app.test.ts`, `tests/i18n.test.ts`, `tests/panel-logic.test.ts`, `tests/render-svg.test.ts`

**Interfaces :**
- Consumes : `Door.passage`, kinds `none`/`barricade` (tâches 1, 7, 8).
- Produces :
  ```ts
  export const PASSAGE_CYCLE: readonly DoorKind[]; // none, normal, locked, secret, portcullis, barricade
  export function nextKindFor(door: Door, k: DoorKind): DoorKind; // passage ⇒ PASSAGE_CYCLE, salle ⇒ DOOR_CYCLE (3a)
  ```
  `cycleDoorRetouche` utilise `nextKindFor` ; `retouchesFromQuery` accepte `x` et `b` seulement sur un passage, refuse `a` sur un passage de grotte et `x`/`b` sur une porte de salle ; la porte extérieure n'est cliquable que si elle a `passage`. `planKey` exclut `pd` (comme `doorMix`) ; `big`, `bigs`, `shapes` en font partie.
- Aperçu interactif : zones cliquables `data-door` sur les emplacements vides (info-bulle `tooltip.addDoor` « Ajouter une porte »), seulement avec `interactive: true`.
- Panneau : options Grottes / Caverne / Mixte dans « Formes des salles » ; curseur « Portes de passage » (0–100 %) dans « Portes » ; « Grandes salles » (nombre 0–3 + Grande / Très grande) ; « Connexion préférée » et « Nombre de couloirs » grisés dans les modes de grotte ; pas de piliers proposés sur une grotte.
- i18n : `option.roomShapes.caves|cavern|mixed` (« Grottes », « Caverne », « Mixte »), `label.passageDoors` (« Portes de passage »), `label.bigRooms` (« Grandes salles »), `option.bigRoomSize.large|xlarge` (« Grande », « Très grande »), `doorKind.barricade` (« Barricade »), `doorKind.none` (« Aucune »), `tooltip.addDoor`, `help.preview` complété (« … une porte ou un passage pour changer son type. »).

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('cycle passage : none → normal → locked → secret → portcullis → barricade → none ; porte de salle : cycle 3a', …);
  test('dk trafiqué : porte de salle :x et :b ignorés, passage de grotte :a ignoré, passage :x gardé si généré autrement', …); // Review Focus 3
  test('retour au type généré ⇒ entrée dk retirée (règle 3a)', …);
  test('planKey : pd exclu ; shapes, big, bigs inclus', …);
  test('interactive : data-door sur les emplacements vides, absent sans interactive', …);
  test('clés i18n présentes', …);
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc ; `npm run build`.
- [ ] **Step 5 : vérification navigateur** — Vite sur un port libre avec `--strictPort` (jamais 5173, jamais `pkill`, tuer son propre PID) ; Chromium headless via CDP : choisir Caverne, cliquer un boyau vide 6 fois (cycle complet, `dk` dans l'URL), Grottes avec `pd=100` (portes visibles), passer en Mixte (retouches vidées), changer `pd` (retouches gardées), grande salle très grande avec piliers au clic, export PDF plan MJ (portes, barricades, limites de zone). Captures `apercus-prototype/etape3b-ui-*.png`, les regarder.
- [ ] **Step 6 : commit** — `"Ajoute les réglages des grottes et les portes de passage au clic"`.
