# Étape 3a — Formes de salles, salles rondes, piliers et types de portes : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** des salles de formes variées (rondes, octogonales, en L, en croix) dessinées à leur vraie forme, un nombre imposé de salles rondes, des types de portes tirés en pourcentage, et deux retouches au clic dans l'aperçu (piliers, type d'une porte) conservées dans le lien.

**Architecture :** une abstraction de forme (`src/core/shapes.ts`) fournit cases, emplacements de porte, cartouche et contour exact ; le générateur ne raisonne qu'en cases à travers elle. Le rendu trace les murs le long des contours exacts et laisse la roche remplir les cases partielles. Les types de portes tirés font partie du `Dungeon` ; les retouches (`src/core/retouches.ts`) sont appliquées par-dessus au rendu et à l'export.

**Tech Stack :** existant (Vite, TypeScript strict, Vitest, Node 22 via nvm, jsPDF, svg2pdf.js). Aucune dépendance nouvelle.

**Spec :** `docs/superpowers/specs/2026-12-08-etape3a-formes-portes-design.md` — à lire avant chaque tâche. Le rendu existant est décrit par `docs/superpowers/specs/2026-12-08-etape2-rendu-exports-design.md`.

## Global Constraints

- Aucune dépendance ajoutée.
- `src/core`, `src/gen`, `src/render`, `src/export/pages.ts`, `src/export/clip.ts` : aucun accès au DOM. Le rendu ne consomme jamais les flux aléatoires de génération.
- Nouveaux tirages sur des sous-flux dédiés : formes `fork('shapes')` (dérivé du flux de la tentative de croissance), types de portes `root.fork('doorKinds')`. Aucun tirage supplémentaire dans les flux existants `layout`, `kinds`, `loops`.
- Même `(params, retouches, options de rendu, requête)` ⇒ SVG identique octet pour octet ; nombres à 2 décimales au plus (`f()` de `src/render/fmt.ts`).
- Tout texte visible via `t()` ; identifiants en anglais, textes en français.
- Valeurs de la spec : formes Variées rectangle 50 %, ronde 15 %, octogonale 15 %, L 10 %, croix 10 % ; ronde diamètre 5, 7 ou 9 ; octogone carré 5–9, coupe k = round(côté / 3) ; L englobant 5–8, bras ≥ 2 ; croix englobant 5–9, bras ≥ 3 ; piliers dès 5×5, ~0,5 case, un toutes les 2 cases, à 1 case des murs ; cycle de porte normale → verrouillée → secrète → herse → arche ; lettres `n l s p a` ; défauts : `shapes=rect`, `round=auto`, `dl=ds=dp=da=0`.
- Erratum (revue finale) : ronde diamètre 7 ou 9 (décision au point d'arrêt) et coupe k = max(1, round(côté·0,29) − 1) (ruling R3) ; disposition des piliers : voir la spec §6.
- Performance : 60 salles Variées + piliers dans 10 salles : `renderLevel` < 150 ms dans le navigateur (< 300 ms en Node), page PDF < 1 s.
- Commits en français, terminés par `Co-Authored-By: <modèle qui a écrit le commit> <noreply@anthropic.com>`.

## Review Focus

1. **URL de retouche trafiquée** (`pil=99,abc,3,3`, `dk=5:x,999:s,7`, salle trop petite dans `pil`, porte extérieure dans `dk`) : entrées invalides ignorées, doublons fusionnés, aucune erreur, plan identique → test tâche 8.
2. **Pourcentages de portes incohérents** (`dl=80&ds=80`, valeurs négatives ou non numériques) : ramenés proportionnellement à une somme ≤ 100, défaut 0 → test tâche 7.
3. **Portes secrètes impossibles** (`loops=0&ds=50`) : aucune porte secrète hors boucle, avertissement français « N portes secrètes demandées, M possibles » → test tâche 7.
4. **Salles rondes impossibles** (`rooms=4&round=10`, ou zone saturée) : nombre de salles respecté en priorité, avertissement rondes, invariants valides → test tâche 5.
5. **Clic rapide / plan changé** : changer la seed après avoir posé piliers et retouches de portes vide `pil` et `dk` ; changer seulement le style ou les pourcentages les conserve → test tâche 8 (logique pure) et vérification navigateur tâche 9.

---

### Task 1 : Abstraction de forme (rectangle seulement), sans changer aucun plan

**Files :**
- Create : `src/core/shapes.ts`, `tests/shapes.test.ts`, `tests/regression.test.ts`
- Modify : `src/core/model.ts` (`RoomShape` devient une union, seul `rect` est produit), `src/gen/layout.ts`, `src/gen/loops.ts`, `src/gen/finalize.ts`, `src/render/geometry.ts`, `src/render/parts/doors.ts`, `src/render/parts/labels.ts`, `src/render/parts/debris.ts`, `src/export/pages.ts`, `tests/invariants.ts`

**Interfaces :**
- Produces :
  ```ts
  // model.ts
  export type RoomShape =
    | { kind: 'rect'; rect: Rect }
    | { kind: 'round'; rect: Rect }                       // carré d×d, d ∈ {5,7,9}
    | { kind: 'octagon'; rect: Rect; cut: number }        // carré, coins retirés en escalier de `cut` cases
    | { kind: 'ell'; rect: Rect; notch: Rect }            // encoche retirée dans un coin
    | { kind: 'cross'; rect: Rect; notch: { w: number; h: number } }; // quatre encoches de coin
  // shapes.ts
  export interface DoorSlot { at: Point; side: Side }    // case de mur et côté sortant
  export type ShapeOutline =
    | { kind: 'poly'; points: readonly (readonly [number, number])[] } // sens horaire écran, en cases
    | { kind: 'circle'; cx: number; cy: number; r: number };
  export function shapeCells(s: RoomShape): Point[];       // triées y puis x
  export function shapeDoorSlots(s: RoomShape): DoorSlot[]; // ordre déterministe n, e, s, w puis position
  export function shapeLabelCell(s: RoomShape): Point;     // centre du rect englobant si dans la forme, sinon case la plus proche (égalité : plus petit y puis x)
  export function shapeOutline(s: RoomShape): ShapeOutline;
  export function shapeBounds(s: RoomShape): Rect;
  ```
  Dans cette tâche seules les branches `rect` sont implémentées et utilisées ; les autres lèvent `Error('forme non implémentée')` (tâche 4 les remplit). `DraftRoom.rect` devient `DraftRoom.shape: RoomShape`. Partout où le code lit `shape.rect` pour des cases, des portes ou un cartouche, il passe par `shapes.ts`.

- [ ] **Step 1 : figer les empreintes actuelles** — `tests/regression.test.ts` : pour les seeds `['a','b','c','grand','centre']` × `{roomCount: 12 | 40, entrance: 'edge-s' | 'center', connectionPreference: 'corridor' | 'direct'}` (8 combinaisons par seed), `hashString(JSON.stringify(generate(...).levels))` (les niveaux seulement : l'ajout de champs à `GenerationParams` aux tâches 5 et 7 ne doit pas faire bouger ces empreintes) en `toMatchInlineSnapshot()` ; plus `hashString(renderLevel(...))` pour les 4 styles sur une seed. Lancer sur le code actuel pour remplir les snapshots, commiter le test seul (`"Fige les empreintes de génération et de rendu avant refactor"`).
- [ ] **Step 2 : tests qui échouent** (`tests/shapes.test.ts`)
  ```ts
  test('rect : cases, emplacements hors coins, cartouche au centre', () => {
    const s = { kind: 'rect', rect: { x: 2, y: 3, w: 4, h: 3 } } as const;
    expect(shapeCells(s)).toHaveLength(12);
    expect(shapeDoorSlots(s)).toHaveLength(2 * 4 + 2 * 3);
    expect(shapeDoorSlots(s).every((d) => !shapeCells(s).some((c) => c.x === d.at.x && c.y === d.at.y))).toBe(true);
    expect(shapeLabelCell(s)).toEqual({ x: 4, y: 4 });
    expect(shapeOutline(s)).toEqual({ kind: 'poly', points: [[2, 3], [6, 3], [6, 6], [2, 6]] });
  });
  ```
- [ ] **Step 3 : lancer** — FAIL. **Step 4 : implémenter** `shapes.ts` et le refactor.
- [ ] **Step 5 : lancer** — PASS ; `tests/regression.test.ts` inchangé (aucun snapshot réécrit) ; suite complète ; `npx tsc --noEmit`.
- [ ] **Step 6 : commit** — `"Isole la géométrie des salles derrière une abstraction de forme"`.

---

### Task 2 : Dettes de l'étape 1 — tests de mutation des invariants et garde de `generate`

**Files :**
- Create : `tests/invariants-mutation.test.ts`
- Modify : `src/gen/generate.ts`, `tests/generate.test.ts`

**Interfaces :**
- Consumes : `checkInvariants(d, p)` de `tests/invariants.ts`, `generate`, `normalizeParams`.
- Produces : `generate(params)` appelle `normalizeParams` sur son entrée (hors seed vide, qui lève toujours) ; aucun changement de plan pour des params déjà normalisés.

- [ ] **Step 1 : tests qui échouent** — une mutation par invariant de `tests/invariants.ts` sur un donjon valide (`structuredClone` puis altération : case partagée, salle hors marge, numérotation décalée, profondeur décroissante, salles 8-voisines, couloir de 9 cases, couloir de largeur 2, porte non adjacente, connexion vers une salle inexistante, salle inaccessible…) : chaque mutation produit au moins une erreur dont le texte nomme le problème. Plus : `generate({ ...normalizeParams({ seed: 'g' }), roomCount: 500 })` ne plante pas et donne ≤ 60 salles.
- [ ] **Step 2 : lancer** — FAIL sur la garde. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; régression inchangée ; suite ; tsc.
- [ ] **Step 5 : commit** — `"Ajoute les tests de mutation des invariants et normalise les paramètres dans generate"`.

---

### Task 3 : Règle de porte unique et version 2 du générateur

**Files :**
- Modify : `src/gen/floormap.ts` (`canPlaceDoor`), `src/gen/layout.ts`, `src/gen/loops.ts` (retire `doorIsFree`), `src/core/version.ts` (`GENERATOR_VERSION = 2`), `tests/floormap.test.ts`, `tests/regression.test.ts`, `tests/invariants.ts`

**Interfaces :**
- Produces : `FloorMap.canPlaceDoor(at: Point, linked: readonly Point[]): boolean` — vrai si `at` est vide, n'est pas une porte, et qu'aucune case 4-voisine n'est une porte ni du sol, hors les cases de `linked` (les deux espaces que la porte relie). Utilisée par la croissance (y compris la porte au bout d'un couloir) et les boucles. Invariant ajouté à `tests/invariants.ts` : aucune porte 4-voisine d'une autre porte.

- [ ] **Step 1 : tests qui échouent** — `canPlaceDoor` refuse une case voisine d'une porte existante ; l'invariant « portes collées » détecte une mutation ; sur 200 seeds, aucune porte 4-voisine d'une autre.
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.**
- [ ] **Step 4 : lancer** — les snapshots de `tests/regression.test.ts` changent : les régénérer (`npx vitest run -u tests/regression.test.ts`), noter dans le rapport combien de combinaisons ont changé. Suite ; tsc. Vérifier qu'ouvrir une URL `v=1` affiche l'avertissement de version (test existant de `tests/app.test.ts` adapté).
- [ ] **Step 5 : commit** — `"Unifie la règle de pose des portes (version 2 du générateur)"`.

---

### Task 4 : Formes rondes, octogonales, en L et en croix (géométrie pure)

**Files :**
- Modify : `src/core/shapes.ts`
- Test : `tests/shapes.test.ts`

**Interfaces :**
- Produces : toutes les branches de `shapes.ts` selon la spec §5.2–5.3 :
  - `round` : cases dont le centre est dans le cercle de rayon d/2 centré sur le rect ; contour `circle` ; emplacements = case de mur au milieu de chaque côté (une par côté) ;
  - `octagon` : carré moins quatre triangles en escalier de `cut` cases ; contour = octogone passant par les coins extérieurs des marches ; emplacements = côtés droits hors cases adjacentes aux pans ;
  - `ell`, `cross` : cases du rect moins les encoches ; contour = polygone à angles droits ; emplacements = côtés droits extérieurs, hors coins (y compris coins rentrants).
  - `export function makeShape(kind: RoomShape['kind'], rng: Rng, maxSize: number): RoomShape` positionnée en (0,0) ; `export function translateShape(s: RoomShape, dx: number, dy: number): RoomShape`.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test.each([5, 7, 9])('ronde %i : symétrique, 4 emplacements au milieu des côtés, cercle tangent', (d) => {
    const s = { kind: 'round', rect: { x: 0, y: 0, w: d, h: d } } as const;
    const m = (d - 1) / 2;
    expect(shapeDoorSlots(s).map((p) => pointKey(p.at)).sort()).toEqual([`${m},-1`, `${m},${d}`, `-1,${m}`, `${d},${m}`].sort());
    expect(shapeOutline(s)).toEqual({ kind: 'circle', cx: d / 2, cy: d / 2, r: d / 2 });
    // chaque case de la forme a son centre dans le cercle ; la case du milieu de chaque côté est dans la forme
  });
  test('octogone 7 : coupe 2, pas d\'emplacement contre un pan', () => { /* … */ });
  test('L et croix : bras ≥ 2 / ≥ 3, cases connexes, cartouche dans la forme', () => { /* … */ });
  test('toutes formes : emplacements hors forme, 4-voisins d\'une case de la forme du côté indiqué, ordre déterministe', () => { /* boucle sur 200 makeShape */ });
  test('translateShape décale cases, emplacements et contour', () => { /* … */ });
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; régression inchangée ; suite ; tsc.
- [ ] **Step 5 : commit** — `"Ajoute les formes rondes, octogonales, en L et en croix"`.

---

### Task 5 : Génération des formes variées et des salles rondes imposées

**Files :**
- Modify : `src/core/model.ts` (`GenerationParams.roomShapes: 'rect' | 'varied'`, `GenerationParams.roundRooms: 'auto' | number`, avertissement `{ code: 'round-short'; placed: number; requested: number }`), `src/core/params.ts` (clés `shapes`, `round`), `src/gen/layout.ts`, `src/gen/loops.ts`, `src/gen/generate.ts`, `src/i18n/fr.ts`, `tests/invariants.ts`
- Test : `tests/params.test.ts`, `tests/generate.test.ts`, `tests/layout.test.ts`

**Interfaces :**
- Consumes : `makeShape`, `translateShape`, `shapeDoorSlots`, `shapeCells`.
- Produces : `growLayout` tire la forme de chaque essai sur `rng.fork('shapes')` (créé une fois par tentative de croissance), place la salle de sorte qu'un de ses emplacements de porte coïncide avec la porte (connexion directe ou bout de couloir) ; les boucles cherchent leurs portes parmi `shapeDoorSlots`. Règle des salles rondes imposées et priorité au nombre de salles : spec §5.2 (« Formes impossibles à poser ») et §5.4. Invariants : cases de salle = `shapeCells`, portes sur un emplacement de forme.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('mode rect, round auto : plan identique aux empreintes de régression', () => { /* hash des combinaisons de tests/regression.test.ts inchangé */ });
  test('varied : les 5 formes apparaissent sur 20 seeds de 30 salles, invariants valides', () => { /* … */ });
  test('round=N : exactement N rondes quand c\'est possible, dans les deux modes', () => { /* rooms 20, round 4 ⇒ 4 */ });
  test('round impossible : nombre de salles respecté, avertissement round-short', () => {
    const d = generate(normalizeParams({ seed: 'r', roomCount: 4, roundRooms: 10 }));
    expect(d.levels[0]!.rooms).toHaveLength(4);
    expect(d.warnings).toContainEqual({ code: 'round-short', placed: expect.any(Number), requested: 10 });
  });
  test('params : shapes/round aller-retour URL, valeurs trafiquées ⇒ défaut', () => { /* shapes=x ⇒ rect ; round=-2 ⇒ auto */ });
  test('changer roomShapes ne consomme rien dans les flux existants en mode rect', () => { /* idem régression */ });
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter** (message i18n `warning.roundShort` : « {requested} salles rondes demandées, {placed} posées »).
- [ ] **Step 4 : lancer** — PASS ; régression inchangée ; suite ; tsc ; noter le temps de `generate` à 60 salles Variées (cible < 50 ms en Node).
- [ ] **Step 5 : commit** — `"Génère des salles de formes variées et un nombre imposé de salles rondes"`.

---

### Task 6 : Rendu des formes à leur vraie forme

**Files :**
- Modify : `src/render/geometry.ts`, `src/render/parts/walls.ts`, `src/render/parts/floor.ts`, `src/render/parts/grid.ts`, `src/render/parts/labels.ts`, `src/render/styles/*.ts` (si besoin), `src/export/pages.ts` (filtres et cadres de salle par cases de forme)
- Test : `tests/render-shapes.test.ts`

**Interfaces :**
- Consumes : `shapeOutline`, `shapeCells`, `shapeLabelCell`.
- Produces :
  ```ts
  // RenderGeometry gagne :
  partialCells: readonly Point[];   // cases de salle dont une partie est hors du contour exact (rondes, octogones)
  floorD: string;                   // tracé du sol : cases pleines fusionnées + contours exacts des salles à forme
  // contours : les suites d'arêtes qui bordent une salle ronde ou octogonale sont remplacées par le contour exact
  // (arc échantillonné ~ tous les 0,25 case, ou diagonale), raccordé aux coins des portes et couloirs.
  ```
  Pour la roche (distances, poches, hachures, aplats, roche grisée), une case partielle compte comme roche à distance 1 ; la roche est dessinée sous le sol, qui la recouvre à l'intérieur du contour exact : aucun blanc entre mur courbe et roche. La grille est découpée par `floorD`. Les cartouches utilisent `shapeLabelCell`. Les débris évitent les cases partielles.

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('salle ronde : un contour avec un arc (pas d\'escalier) ; partialCells non vide ; déterminisme et view', () => { /* niveau fait main avec une ronde d=7 et une porte */ });
  test('case partielle : dessinée en roche par les 4 styles', () => { /* rockCells / aplats incluent les cases partielles */ });
  test('octogone : diagonales présentes dans le tracé des murs', () => { /* … */ });
  test('cartouche d\'un L dans la forme', () => { /* … */ });
  test('nombres ≤ 2 décimales sur un plan Variées de 30 salles, 4 styles', () => { /* … */ });
  test('performance : 60 salles Variées, ink-woven < 300 ms en Node', () => { /* chauffe puis mesure */ });
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS (empreintes de rendu de `tests/regression.test.ts` inchangées en mode rect) ; suite ; tsc.
- [ ] **Step 5 : contrôle visuel** — script hors dépôt (scratchpad) rendant un plan Variées de 20 salles (2 rondes, 2 octogones, L, croix) dans les 4 styles, avec et sans roche grisée, captures Chromium headless dans `apercus-prototype/etape3a-formes-<style>.png` ; regarder : cercles lisses, aucun blanc entre mur et hachures, portes bien raccordées, grille découpée au cercle. Décrire honnêtement dans le rapport.
- [ ] **Step 6 : commit** — `"Dessine les salles à leur vraie forme dans les quatre styles"`.

---

### Task 7 : Types de portes : pourcentages, tirage et symboles

**Files :**
- Modify : `src/core/model.ts` (`DoorKind = 'normal' | 'locked' | 'secret' | 'portcullis' | 'arch'` ; `GenerationParams.doorMix: { locked: number; secret: number; portcullis: number; arch: number }` en % entiers ; avertissement `{ code: 'secret-short'; placed: number; requested: number }`), `src/core/params.ts` (clés `dl ds dp da`), `src/gen/generate.ts` + nouveau `src/gen/doorKinds.ts`, `src/render/parts/doors.ts`, `src/i18n/fr.ts`
- Test : `tests/door-kinds.test.ts`, `tests/params.test.ts`, `tests/render-svg.test.ts`

**Interfaces :**
- Produces : `export type DoorMix = { locked: number; secret: number; portcullis: number; arch: number }` (dans `model.ts`) ; `assignDoorKinds(level: Level, mix: DoorMix, rng: Rng): { level: Level; secretShort: { placed: number; requested: number } | null }` appelée par `generate` avec `root.fork('doorKinds')` après `finalize` ; règles spec §7.2 (total = portes intérieures, arrondi ; secrètes parmi les portes des connexions `isLoop` ; porte extérieure toujours normale). `normalizeDoorMix(p)` : entiers 0–100, somme > 100 ⇒ réduction proportionnelle (arrondi vers le bas). `doorsSvg` dessine les 5 types (spec §7.1), chaque `<g>` porte `class="door door-<kind>"` (`door-outside` conservé pour la porte extérieure).

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test('0 % partout : plan et SVG identiques aux empreintes de régression', () => { /* … */ });
  test('mix 25/0/0/0 sur 40 salles : round(25 % des portes intérieures) verrouillées', () => { /* … */ });
  test('secrètes seulement sur des boucles', () => { /* loops 0.3, ds 30 : toute porte secrète appartient à une connexion isLoop */ });
  test('loops=0&ds=50 : aucune secrète, avertissement secret-short', () => { /* … */ });
  test('changer le mix ne change ni salles, ni couloirs, ni identifiants de portes', () => { /* compare level sans kind */ });
  test('dl=80&ds=80 ⇒ somme ≤ 100 ; dl=-3 ou abc ⇒ 0', () => { /* normalizeDoorMix */ });
  test('symboles : une classe door-<kind> par porte selon son type', () => { /* renderLevel compte les classes */ });
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter** (i18n `warning.secretShort` : « {requested} portes secrètes demandées, {placed} possibles »).
- [ ] **Step 4 : lancer** — PASS ; suite ; tsc.
- [ ] **Step 5 : contrôle visuel** — capture rapprochée des 5 types de portes (porte horizontale et verticale, chaque style) dans `apercus-prototype/etape3a-portes-<style>.png`.
- [ ] **Step 6 : commit** — `"Ajoute les types de portes, leurs pourcentages et leurs symboles"`.

---

### ⏸ Point d'arrêt (contrôleur) : validation des formes et des portes

Après la tâche 7, le contrôleur montre à l'utilisateur les images `apercus-prototype/etape3a-*.png` et attend sa validation (spec §1). Les retours deviennent des corrections avant la tâche 8.

---

### Task 8 : Retouches (piliers, type de porte) : modèle, URL, rendu, exports

**Files :**
- Create : `src/core/retouches.ts`, `src/render/parts/pillars.ts`, `tests/retouches.test.ts`, `tests/pillars.test.ts`
- Modify : `src/render/svg.ts` (`RenderRequest.retouches`), `src/ui/app.ts` (lecture/écriture et effacement), `src/export/pdf.ts`, `src/export/png.ts`, `src/export/svgFile.ts` (`ExportContext.retouches`), `src/export/pages.ts` si besoin

**Interfaces :**
- Produces :
  ```ts
  // retouches.ts
  export interface Retouches { pillars: readonly number[]; doors: ReadonlyMap<number, DoorKind> }
  export const NO_RETOUCHES: Retouches;
  export const DOOR_CYCLE: readonly DoorKind[];   // normal, locked, secret, portcullis, arch
  export function nextDoorKind(k: DoorKind): DoorKind;
  export function retouchesToQuery(r: Retouches): string;               // 'pil=3,7&dk=12:s,15:l' ; clés omises si vides ; ids triés
  export function retouchesFromQuery(q: string, level: Level): Retouches; // ignore ids inconnus, salles < 5×5, porte extérieure, lettres invalides ; fusionne les doublons
  export function applyDoorRetouches(level: Level, r: Retouches): Level; // copie, kinds remplacés
  export function canHavePillars(room: Room): boolean;                  // englobant ≥ 5×5
  // pillars.ts
  export function pillarCenters(room: Room, level: Level): [number, number][]; // spec §6, déterministe, hors cases de cartouche et cases 4-voisines d'une porte
  export function pillarsSvg(level: Level, roomIds: readonly number[], palette: StylePalette, filter?: ReadonlySet<string>): string;
  // app.ts : View gagne `retouches: Retouches` ; computeView lit pil/dk, les ignore si la clé de génération
  // (paramsToQuery sans doorMix) diffère de celle de l'appel précédent (`last`), et renvoie
  // query = params & render & retouches.
  ```
  `renderLevel` applique `applyDoorRetouches` avant de dessiner et ajoute les piliers après le sol et la grille (avant les murs).

- [ ] **Step 1 : tests qui échouent**
  ```ts
  test.each([['pil=99,abc,3,3', [3]], ['pil=1', []] /* salle 1 trop petite dans le niveau fait main */])('pil trafiqué %s', …);
  test('dk : 5:x, 999:s, porte extérieure, 7 sans lettre ⇒ ignorés ; 12:s gardé', () => { /* … */ });
  test('aller-retour URL', () => { /* … */ });
  test('nextDoorKind boucle sur 5 types', () => { /* … */ });
  test('piliers : rect 5×5 ⇒ une rangée ; 8×6 ⇒ deux rangées ; ronde 7 ⇒ cercle ; jamais sur cartouche ni devant une porte', () => { /* … */ });
  test('computeView : seed changée ⇒ retouches vidées ; style ou dl changé ⇒ conservées', () => { /* … */ });
  test('rendu : piliers et porte retouchée présents ; plan (hashDungeon) inchangé', () => { /* … */ });
  test('export SVG : contient les piliers', () => { /* exportSvg avec retouches */ });
  ```
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc ; `npm run build`.
- [ ] **Step 5 : commit** — `"Ajoute les retouches de piliers et de portes, dans le lien et les exports"`.

---

### Task 9 : Interface : réglages de formes et de portes, clics dans l'aperçu

**Files :**
- Modify : `src/ui/panel.ts`, `src/main.ts`, `src/render/svg.ts` (`RenderRequest.interactive`), `src/render/parts/doors.ts`, `src/i18n/fr.ts`, `src/style.css`, `index.html` (ligne d'aide)
- Test : `tests/app.test.ts`, `tests/i18n.test.ts`, `tests/render-svg.test.ts`, `tests/panel-logic.test.ts` (logique pure des curseurs)

**Interfaces :**
- Consumes : `Retouches`, `nextDoorKind`, `canHavePillars`, `retouchesToQuery`.
- Produces :
  - `RenderRequest.interactive?: boolean` (défaut false) : ajoute `data-room="<id>"` sur une zone de clic par salle (tracé de la forme, remplissage transparent) et `data-door="<id>"` sur chaque porte intérieure, plus `<title>` d'info-bulle via `t()`. Les exports ne passent jamais `interactive`.
  - `export function doorMixCaps(mix: DoorMix): DoorMix` (pure, dans `src/ui/panel.ts` ou `src/ui/doorMix.ts`) : maximum de chaque curseur = 100 − somme des autres.
  - Panneau : « Formes des salles » (Rectangulaires / Variées), « Salles rondes » (Auto + nombre, comme « Nombre de couloirs »), sous-section « Portes » avec 4 curseurs (Verrouillées, Secrètes, Herses, Arches) bornés par `doorMixCaps`.
  - `main.ts` : délégation de clic sur l'aperçu ; clic salle ⇒ bascule son id dans `pillars` (si `canHavePillars`, sinon rien) ; clic porte ⇒ `nextDoorKind` ; puis recalcul de la vue avec la nouvelle query (sans régénérer).
  - i18n : `label.roomShapes`, `option.roomShapes.rect|varied`, `label.roundRooms`, `section.doors`, `label.doorMix.locked|secret|portcullis|arch`, `tooltip.addPillars`, `tooltip.removePillars`, `tooltip.roomTooSmall`, `tooltip.door` (avec le type), `doorKind.normal|locked|secret|portcullis|arch`, `help.preview` (« Cliquez une salle pour ajouter des piliers, une porte pour changer son type. »).

- [ ] **Step 1 : tests qui échouent** — `doorMixCaps` ; `renderLevel(..., { interactive: true })` contient un `data-room` par salle et un `data-door` par porte intérieure, et sans `interactive` aucun `data-` ; clés i18n présentes ; `computeView` avec `pil` produit une query qui le conserve.
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; tsc ; `npm run build`.
- [ ] **Step 5 : vérification navigateur** — serveur Vite sur un port libre (jamais `pkill` ; tuer son propre PID) ; pilotage Chromium headless via CDP : cliquer une salle 6×6 (piliers apparaissent, `pil` dans l'URL), une salle 3×3 (rien), une porte trois fois (types successifs, `dk` dans l'URL), changer le style (retouches conservées), changer la seed (retouches vidées), exporter le plan MJ (piliers et porte retouchée présents dans le PDF). Captures `apercus-prototype/etape3a-ui-*.png`. Mesurer le rendu de 60 salles Variées avec piliers dans 10 salles.
- [ ] **Step 6 : commit** — `"Ajoute les réglages de formes et de portes et les retouches au clic"`.
