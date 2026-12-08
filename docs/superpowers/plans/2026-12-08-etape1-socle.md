# Étape 1 — Socle : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une page web qui génère, de façon déterministe à partir d'une seed, un plan de donjon d'un niveau (salles rectangulaires, couloirs, connexions directes, boucles) et l'affiche en SVG, paramètres synchronisés avec l'URL.

**Architecture :** moteur pur (`src/core`, `src/gen`) qui produit un modèle `Dungeon` sans rien savoir du DOM ; rendu pur `Level → string SVG` (`src/render`) ; interface sans framework (`src/ui`) qui relie formulaire, URL et aperçu. Génération par croissance depuis l'entrée sur une grille de cases entières, murs implicites.

**Tech Stack :** Node 22 (via nvm : `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"` avant toute commande npm), Vite, TypeScript (strict), Vitest.

**Spec :** `docs/superpowers/specs/2026-12-08-etape1-socle-design.md` — à lire avant chaque tâche ; les numéros de section (§) y renvoient.

## Global Constraints

- Dépendances : uniquement `vite`, `typescript`, `vitest` (devDependencies). Aucune autre.
- Génération : **jamais** `Math.random`, `Date`, ni ordre d'itération non déterministe dans `src/core` et `src/gen`. Seul `src/ui` peut utiliser `Math.random` (tirage d'une seed).
- Géométrie de génération en entiers (coordonnées de cases).
- `src/core`, `src/gen`, `src/render` n'importent jamais rien du DOM ni de `src/ui`.
- Tout texte visible passe par `t()` (`src/i18n`) ; aucun texte d'interface en dur.
- Identifiants de code en anglais ; textes affichés en français.
- `GENERATOR_VERSION = 1` (exporté par `src/core/version.ts`) ; tout changement de sortie pour une seed donnée l'incrémente.
- Défauts et bornes (§5.4) : `roomCount` 12 [2–60] ; `connectionPreference` `'corridor'` ; `corridorCount` `'auto'` | entier ≥ 0 ; `entrance` `'edge-s'` parmi `edge-n|edge-s|edge-e|edge-w|edge-any|center` ; `loopRate` 0,15 [0–0,5].
- Tailles (§5.4) : salles 3–8 cases de côté, entrée 3–6, couloirs 2–8 cases, une case de large, au plus un coude.
- Commits fréquents, messages en français, terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Seed exotique** (espaces, accents, emoji, `&`, `=`, `#`, 500 caractères) : l'aller-retour URL est sans perte et la génération fonctionne → test dans la tâche 3.
2. **URL malformée ou trafiquée** (`rooms=abc`, `rooms=-5`, `rooms=999`, `entry=foo`, `loops=2`, `corr=-1`, paramètres absents) : valeurs par défaut ou bornées, jamais de plantage → test dans la tâche 3.
3. **Combinaisons extrêmes** (60 salles + `direct` + `center` + `loopRate` 0,5 ; 2 salles ; `corridorCount` 0 avec préférence couloir ; `corridorCount` 500) : pas de plantage, invariants respectés, avertissement si la cible est manquée → test dans la tâche 6.
4. **Saisie au clavier dans la seed** : chaque frappe régénère, donc 60 salles doivent se générer en moins de 100 ms → test de performance dans la tâche 6.
5. **URL sans `v`** (lien tapé à la main) : pas d'avertissement de version ; `v=0` ou `v=abc` : avertissement ou ignoré sans plantage → test dans la tâche 3.

---

### Task 1 : Projet et générateur pseudo-aléatoire

**Files :**
- Create : `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `src/core/rng.ts`, `src/core/version.ts`
- Test : `tests/rng.test.ts`

**Interfaces :**
- Produces :
  - `hashString(s: string): [number, number, number, number]` (cyrb128)
  - `class Rng { constructor(seed: string); next(): number; int(min: number, max: number): number; chance(p: number): boolean; pick<T>(items: readonly T[]): T; weighted<T>(items: readonly T[], weights: readonly number[]): T; shuffle<T>(items: readonly T[]): T[]; fork(label: string): Rng }`
  - `GENERATOR_VERSION: number` (= 1) dans `src/core/version.ts`

- [ ] **Step 1 : Initialiser le projet**
  `package.json` (`"type": "module"`, scripts `dev: vite`, `build: tsc --noEmit && vite build`, `test: vitest run`), `npm i -D vite typescript vitest`, `tsconfig.json` strict (`"strict": true`, `"noUncheckedIndexedAccess": true`, `target` ES2022, `moduleResolution` bundler), `.gitignore` (`node_modules`, `dist`).

- [ ] **Step 2 : Écrire les tests qui échouent** (`tests/rng.test.ts`)

```ts
test('même seed ⇒ même suite', () => {
  const a = new Rng('abc'), b = new Rng('abc');
  expect(Array.from({ length: 20 }, () => a.next())).toEqual(Array.from({ length: 20 }, () => b.next()));
});
test('seeds différentes ⇒ suites différentes', () => {
  expect(new Rng('abc').next()).not.toBe(new Rng('abd').next());
});
test('int reste dans [min, max] et atteint les deux bornes', () => {
  const r = new Rng('x'); const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) { const v = r.int(3, 8); expect(v).toBeGreaterThanOrEqual(3); expect(v).toBeLessThanOrEqual(8); seen.add(v); }
  expect([...seen].sort()).toEqual([3, 4, 5, 6, 7, 8]);
});
test('fork est indépendant du parent et déterministe', () => {
  const p1 = new Rng('s'), p2 = new Rng('s');
  p2.next(); p2.next();                       // consommer le parent ne change pas le fork
  expect(p1.fork('layout').next()).toBe(p2.fork('layout').next());
  expect(p1.fork('layout').next()).not.toBe(p1.fork('loops').next());
});
test('shuffle ne modifie pas l\'entrée et garde les éléments', () => {
  const src = [1, 2, 3, 4, 5]; const out = new Rng('q').shuffle(src);
  expect(src).toEqual([1, 2, 3, 4, 5]); expect([...out].sort()).toEqual(src);
});
test('weighted ne choisit jamais un poids nul', () => {
  const r = new Rng('w');
  for (let i = 0; i < 500; i++) expect(r.weighted(['a', 'b', 'c'], [1, 0, 2])).not.toBe('b');
});
```

- [ ] **Step 3 : Lancer** `npx vitest run tests/rng.test.ts` — attendu : FAIL (module introuvable).

- [ ] **Step 4 : Implémenter `src/core/rng.ts`** — cyrb128 → état sfc32 (4 × uint32) ; `next()` = sortie sfc32 / 2³² ; `fork(label)` = `new Rng(seed + ':' + label)` (dépend de la seed d'origine, pas de l'état courant). Créer `src/core/version.ts` avec `export const GENERATOR_VERSION = 1;`.

- [ ] **Step 5 : Lancer** `npx vitest run tests/rng.test.ts` — attendu : PASS.

- [ ] **Step 6 : Commit** — `git add -A && git commit -m "Initialise le projet et ajoute le générateur pseudo-aléatoire seedé"`

---

### Task 2 : Géométrie, modèle de données et carte d'occupation

**Files :**
- Create : `src/core/geometry.ts`, `src/core/model.ts`, `src/gen/floormap.ts`
- Test : `tests/floormap.test.ts`

**Interfaces :**
- Produces :
  - `geometry.ts` : `type Point = { x: number; y: number }` ; `type Rect = { x: number; y: number; w: number; h: number }` ; `type Side = 'n' | 's' | 'e' | 'w'` ; `rectCells(r: Rect): Point[]` (ligne par ligne, y puis x) ; `pointKey(p: Point): string` (`"x,y"`).
  - `model.ts` : exactement les interfaces du §5.2 (`Dungeon`, `Level`, `Room`, `Corridor`, `Door`, `Connection`), avec `RoomRole = 'entrance' | 'normal'`, `RoomShape = { kind: 'rect'; rect: Rect }`, `DoorKind = 'normal'`, et `GenerationParams` (§5.4) :
    ```ts
    type EntrancePosition = 'edge-n' | 'edge-s' | 'edge-e' | 'edge-w' | 'edge-any' | 'center';
    interface GenerationParams { seed: string; roomCount: number; connectionPreference: 'corridor' | 'direct'; corridorCount: 'auto' | number; entrance: EntrancePosition; loopRate: number }
    type GenerationWarning =
      | { code: 'rooms-short'; placed: number; requested: number }
      | { code: 'corridors-off'; actual: number; target: number };
    ```
  - `floormap.ts` : `class FloorMap { constructor(bounds: Rect); readonly bounds: Rect; isFloor(p: Point): boolean; isDoor(p: Point): boolean; canPlace(floor: readonly Point[], ownDoors: readonly Point[]): boolean; place(floor: readonly Point[], doors: readonly Point[]): void; clone(): FloorMap }`

**Règle de `canPlace`** (traduit la règle d'écart du §5.1) : vrai si et seulement si chaque case de `floor` est (a) dans `bounds` rétréci d'une case sur chaque bord, (b) ni sol ni porte existants, (c) sans case de sol existante dans son 8-voisinage, (d) sans porte existante dans son 4-voisinage, sauf les portes listées dans `ownDoors`. Et chaque case de `ownDoors` n'est pas déjà du sol. Avec cette règle, une connexion directe (une case de mur entre deux salles) et un couloir partant d'une porte passent sans exception.

- [ ] **Step 1 : Écrire les tests qui échouent** (`tests/floormap.test.ts`)

```ts
const B = { x: 0, y: 0, w: 30, h: 30 };
test('refuse le sol hors de la zone utile (marge d\'une case)', () => {
  expect(new FloorMap(B).canPlace(rectCells({ x: 0, y: 5, w: 3, h: 3 }), [])).toBe(false);
  expect(new FloorMap(B).canPlace(rectCells({ x: 1, y: 1, w: 3, h: 3 }), [])).toBe(true);
  expect(new FloorMap(B).canPlace(rectCells({ x: 27, y: 1, w: 3, h: 3 }), [])).toBe(false);
});
test('exige une case de mur entre deux salles, diagonale comprise', () => {
  const m = new FloorMap(B); m.place(rectCells({ x: 5, y: 5, w: 4, h: 4 }), []);
  expect(m.canPlace(rectCells({ x: 9, y: 5, w: 3, h: 3 }), [])).toBe(false);   // collée
  expect(m.canPlace(rectCells({ x: 9, y: 9, w: 3, h: 3 }), [])).toBe(false);   // diagonale
  expect(m.canPlace(rectCells({ x: 10, y: 5, w: 3, h: 3 }), [])).toBe(true);   // 1 case d'écart
});
test('une porte existante bloque le sol voisin, sauf si elle appartient au placement', () => {
  const m = new FloorMap(B); m.place(rectCells({ x: 5, y: 5, w: 4, h: 4 }), [{ x: 9, y: 6 }]);
  const room = rectCells({ x: 10, y: 5, w: 3, h: 3 });
  expect(m.canPlace(room, [])).toBe(false);
  expect(m.canPlace(room, [{ x: 9, y: 6 }])).toBe(true);
});
test('clone est indépendant', () => {
  const m = new FloorMap(B); const c = m.clone(); c.place([{ x: 3, y: 3 }], []);
  expect(m.isFloor({ x: 3, y: 3 })).toBe(false);
});
```

- [ ] **Step 2 : Lancer** `npx vitest run tests/floormap.test.ts` — attendu : FAIL.
- [ ] **Step 3 : Implémenter** `geometry.ts`, `model.ts`, `floormap.ts` (stockage : `Uint8Array` de taille `w × h`, 0 = vide, 1 = sol, 2 = porte).
- [ ] **Step 4 : Lancer** `npx vitest run tests/floormap.test.ts` — attendu : PASS.
- [ ] **Step 5 : Commit** — `git add src tests && git commit -m "Ajoute le modèle de données et la carte d'occupation"`

---

### Task 3 : Paramètres et URL

**Files :**
- Create : `src/core/params.ts`
- Test : `tests/params.test.ts`

**Interfaces :**
- Consumes : `GenerationParams`, `EntrancePosition` (tâche 2), `GENERATOR_VERSION` (tâche 1).
- Produces :
  - `DEFAULT_PARAMS: Omit<GenerationParams, 'seed'>`
  - `normalizeParams(p: Partial<GenerationParams>): GenerationParams` — bornes du §5.4 ; `roomCount` arrondi puis borné ; `loopRate` borné puis arrondi à 2 décimales ; `corridorCount` : `'auto'` ou entier ≥ 0 (pas de borne haute) ; valeur invalide → défaut ; seed manquante → `''`.
  - `maxCorridors(p: GenerationParams): number` = `p.roomCount - 1 + Math.round(p.loopRate * p.roomCount)` (maximum du contrôle d'interface uniquement).
  - `paramsToQuery(p: GenerationParams): string` — clés `seed`, `rooms`, `pref`, `corr`, `entry`, `loops`, `v` (= `GENERATOR_VERSION`), via `URLSearchParams`.
  - `paramsFromQuery(q: string): { params: GenerationParams; version: number | null }` — `version` = `v` si entier valide, sinon `null`.

- [ ] **Step 1 : Écrire les tests qui échouent** (`tests/params.test.ts`)

```ts
const full: GenerationParams = { seed: 'Crypte n°7 & co=#🐉 ' + 'x'.repeat(480), roomCount: 33, connectionPreference: 'direct', corridorCount: 4, entrance: 'center', loopRate: 0.27 };
test('aller-retour URL sans perte, seed exotique comprise', () => {
  expect(paramsFromQuery(paramsToQuery(full))).toEqual({ params: full, version: GENERATOR_VERSION });
});
test('valeurs par défaut', () => {
  expect(normalizeParams({ seed: 's' })).toEqual({ seed: 's', roomCount: 12, connectionPreference: 'corridor', corridorCount: 'auto', entrance: 'edge-s', loopRate: 0.15 });
});
test.each([
  ['rooms=abc', 'roomCount', 12], ['rooms=-5', 'roomCount', 2], ['rooms=999', 'roomCount', 60], ['rooms=7.6', 'roomCount', 8],
  ['entry=foo', 'entrance', 'edge-s'], ['loops=2', 'loopRate', 0.5], ['loops=-1', 'loopRate', 0],
  ['corr=-1', 'corridorCount', 'auto'], ['corr=500', 'corridorCount', 500], ['pref=zzz', 'connectionPreference', 'corridor'],
])('URL malformée %s ⇒ %s = %s', (q, key, expected) => {
  expect(paramsFromQuery(q).params[key as keyof GenerationParams]).toBe(expected);
});
test('seed absente ⇒ chaîne vide (l\'interface en tirera une)', () => {
  expect(paramsFromQuery('rooms=5').params.seed).toBe('');
});
test('version : absente ou invalide ⇒ null', () => {
  expect(paramsFromQuery('seed=a').version).toBeNull();
  expect(paramsFromQuery('seed=a&v=abc').version).toBeNull();
  expect(paramsFromQuery('seed=a&v=0').version).toBe(0);
});
test('maxCorridors', () => {
  expect(maxCorridors(normalizeParams({ seed: 's', roomCount: 20, loopRate: 0.15 }))).toBe(22);
});
```

- [ ] **Step 2 : Lancer** `npx vitest run tests/params.test.ts` — attendu : FAIL.
- [ ] **Step 3 : Implémenter** `src/core/params.ts`.
- [ ] **Step 4 : Lancer** — attendu : PASS.
- [ ] **Step 5 : Commit** — `"Ajoute les paramètres de génération et leur synchronisation URL"`.

---

### Task 4 : Zone de travail, entrée et croissance

**Files :**
- Create : `src/gen/layout.ts`, `src/gen/connectionKind.ts`
- Test : `tests/layout.test.ts`

**Interfaces :**
- Consumes : `Rng`, `FloorMap`, `Rect`, `Point`, `Side`, `GenerationParams`.
- Produces :
  - `workAreaSide(roomCount: number): number` = `Math.max(24, Math.round(Math.sqrt(roomCount * 30 * 3)))` (30 ≈ surface moyenne d'une salle 3–8).
  - Type de travail interne, partagé avec les tâches 5 et 6 :
    ```ts
    interface DraftRoom { key: number; rect: Rect; isEntrance: boolean }          // key = ordre de création
    interface DraftDoor { at: Point; orientation: 'h' | 'v'; outside?: true }
    interface DraftConnection { a: number; b: number; kind: 'direct' | 'corridor'; doors: DraftDoor[]; corridor?: Point[]; isLoop: boolean }
    interface Draft { bounds: Rect; map: FloorMap; rooms: DraftRoom[]; connections: DraftConnection[]; entranceDoor: DraftDoor }
    ```
    `orientation` : `'h'` pour une porte dans un mur horizontal (côté n/s), `'v'` pour un mur vertical (e/w).
  - `class KindChooser { constructor(rng: Rng, params: GenerationParams, plannedConnections: number, corridorTarget: number | null); next(): ['corridor' | 'direct', 'corridor' | 'direct']; record(kind: 'corridor' | 'direct'): void; readonly corridorsPlaced: number }` dans `connectionKind.ts`. `next()` renvoie [type voulu, type de repli]. En `'auto'` (`corridorTarget === null`) : couloir avec probabilité 0,75 si préférence `corridor`, 0,25 sinon. Avec une cible : couloir avec probabilité `couloirsRestants / connexionsRestantes` (bornée à [0,1]). `record(kind)` met à jour les compteurs avec le type réellement posé.
  - `placeEntrance(rng: Rng, map: FloorMap, entrance: EntrancePosition): { room: Rect; door: DraftDoor }` — bord : la salle touche la ligne/colonne intérieure de la marge du bord demandé (`edge-any` : bord tiré dans `['n','s','e','w']`) ; la porte `outside` est dans la case de marge du bord, face à la salle. `center` : salle centrée (± 2 cases tirées), porte `outside` sur un côté tiré, posée sur la case de mur adjacente (pas sur le bord de la zone).
  - `growLayout(rng: Rng, params: GenerationParams, side: number, kinds: KindChooser): Draft` — place l'entrée puis fait croître jusqu'à `params.roomCount` salles ou épuisement du budget (`roomCount × 60` essais au total, 20 essais par parent avant d'en changer). Parent tiré avec un poids `1 / (1 + nbConnexionsDuParent)` pour favoriser les ramifications.

Placement d'une salle fille sur le côté `s` du parent `P`, porte en position `d` le long du mur (cases non coins) :
- direct : porte sur la case de mur adjacente à `P` ; la fille commence juste après la porte et doit couvrir la colonne/ligne de la porte.
- couloir : porte de `P` sur le mur ; couloir de longueur `L` ∈ [2, 8] partant de la case après la porte, droit ou avec un coude (50 %) perpendiculaire après `L1` ∈ [1, L−1] cases ; porte de la fille sur la case qui suit le dernier couloir ; la fille commence après sa porte et doit couvrir sa colonne/ligne.
- Acceptation : `map.canPlace(solFille + couloir, [portes de ce placement])`, puis `map.place(...)`. Si le type voulu échoue sur tous les essais du parent, retenter avec le type de repli avant de changer de parent.

- [ ] **Step 1 : Écrire les tests qui échouent** (`tests/layout.test.ts`) — un helper `draftFor(seed, overrides)` construit `params = normalizeParams({ seed, ...overrides })` et appelle `growLayout(new Rng(seed).fork('layout'), params, workAreaSide(params.roomCount), new KindChooser(...))`.

```ts
test.each(['edge-n', 'edge-s', 'edge-e', 'edge-w'] as const)('entrée %s contre le bon bord', (entrance) => {
  for (const seed of ['a', 'b', 'c', 'd', 'e']) {
    const d = draftFor(seed, { entrance }); const r = d.rooms.find(r => r.isEntrance)!.rect; const b = d.bounds;
    const touches = { 'edge-n': r.y === b.y + 1, 'edge-s': r.y + r.h === b.y + b.h - 1, 'edge-w': r.x === b.x + 1, 'edge-e': r.x + r.w === b.x + b.w - 1 }[entrance];
    expect(touches).toBe(true);
    expect(d.entranceDoor.outside).toBe(true);
  }
});
test('entrée center : la salle contient le centre de la zone à 3 cases près', () => { /* |centreSalle - centreZone| ≤ 3 sur x et y, 5 seeds */ });
test('12 salles placées avec les réglages par défaut (50 seeds)', () => {
  for (let i = 0; i < 50; i++) expect(draftFor('s' + i, {}).rooms).toHaveLength(12);
});
test('chaque nouvelle salle a exactement une connexion d\'arbre vers une salle antérieure', () => {
  const d = draftFor('tree', { roomCount: 20 });
  expect(d.connections.filter(c => !c.isLoop)).toHaveLength(d.rooms.length - 1);
  for (const c of d.connections) expect(Math.min(c.a, c.b)).toBeLessThan(Math.max(c.a, c.b));
});
test('tailles de salles et de couloirs dans les bornes', () => {
  const d = draftFor('sizes', { roomCount: 40 });
  for (const r of d.rooms) { const [lo, hi] = r.isEntrance ? [3, 6] : [3, 8]; for (const v of [r.rect.w, r.rect.h]) { expect(v).toBeGreaterThanOrEqual(lo); expect(v).toBeLessThanOrEqual(hi); } }
  for (const c of d.connections) if (c.corridor) { expect(c.corridor.length).toBeGreaterThanOrEqual(2); expect(c.corridor.length).toBeLessThanOrEqual(8); } // L total, coude compris
});
test('préférence direct en auto ⇒ majorité de connexions directes', () => {
  let direct = 0, total = 0;
  for (let i = 0; i < 20; i++) for (const c of draftFor('p' + i, { connectionPreference: 'direct' }).connections) { total++; if (c.kind === 'direct') direct++; }
  expect(direct / total).toBeGreaterThan(0.6);
});
test('KindChooser avec cible : atteint exactement la cible si tout est posé comme voulu', () => {
  const k = new KindChooser(new Rng('k'), normalizeParams({ seed: 'k' }), 10, 4);
  let n = 0; for (let i = 0; i < 10; i++) { const [want] = k.next(); k.record(want); if (want === 'corridor') n++; }
  expect(n).toBe(4);
});
```

- [ ] **Step 2 : Lancer** `npx vitest run tests/layout.test.ts` — attendu : FAIL.
- [ ] **Step 3 : Implémenter** `connectionKind.ts` puis `layout.ts`.
- [ ] **Step 4 : Lancer** — attendu : PASS.
- [ ] **Step 5 : Commit** — `"Ajoute la croissance du plan depuis l'entrée"`.

---

### Task 5 : Boucles

**Files :**
- Create : `src/gen/loops.ts`, `src/gen/graph.ts`
- Test : `tests/loops.test.ts`

**Interfaces :**
- Consumes : `Draft`, `DraftConnection`, `KindChooser`, `Rng`.
- Produces :
  - `graph.ts` : `adjacency(roomCount: number, conns: readonly { a: number; b: number }[]): number[][]` (listes triées par ordre croissant) ; `bfsDistances(adj: number[][], start: number): number[]` (−1 si inaccessible).
  - `loops.ts` : `addLoops(rng: Rng, draft: Draft, count: number, kinds: KindChooser): void` — modifie `draft` en place (connexions avec `isLoop: true`, `map.place`).

Algorithme (§5.5, étape 4), répété `count` fois ou jusqu'à épuisement :
1. Distances de graphe entre toutes les paires (BFS depuis chaque salle).
2. Candidats = paires (i < j) non reliées, à distance ≥ 3, pour lesquelles un placement existe : direct (salles face à face séparées d'exactement une case, porte sur une case de mur commune non coin dont le 4-voisinage ne touche que ces deux salles) ou couloir (droit ou en L, longueur ≤ 8, entre deux portes posées sur les murs qui se font face, validé par `map.canPlace`). Pour chaque paire, ne garder que le premier placement valide dans un ordre déterministe : type voulu par `kinds.next()` d'abord, positions de porte croissantes.
3. Candidats triés par (i, j) ; tirage `rng.weighted` avec poids `distance − 2`.
4. Poser, `kinds.record(kind)`, recalculer les distances.

- [ ] **Step 1 : Écrire les tests qui échouent** (`tests/loops.test.ts`)

```ts
test('bfsDistances', () => {
  expect(bfsDistances(adjacency(4, [{ a: 0, b: 1 }, { a: 1, b: 2 }]), 0)).toEqual([0, 1, 2, -1]);
});
test('addLoops ajoute des boucles qui respectent la carte, entre salles éloignées', () => {
  const d = draftFor('loop', { roomCount: 25 }); const before = d.connections.length;
  addLoops(new Rng('loop').fork('loops'), d, 4, kindsFor(d));
  const loops = d.connections.slice(before);
  expect(loops.length).toBeGreaterThan(0);
  expect(loops.length).toBeLessThanOrEqual(4);
  for (const c of loops) expect(c.isLoop).toBe(true);
});
test('count = 0 ⇒ aucune boucle', () => {
  const d = draftFor('none', {}); const n = d.connections.length;
  addLoops(new Rng('none'), d, 0, kindsFor(d)); expect(d.connections).toHaveLength(n);
});
```
(`draftFor` et `kindsFor` : déplacer les helpers de test dans `tests/helpers.ts`.)

- [ ] **Step 2 : Lancer** — attendu : FAIL.
- [ ] **Step 3 : Implémenter** `graph.ts` puis `loops.ts`.
- [ ] **Step 4 : Lancer** — attendu : PASS.
- [ ] **Step 5 : Commit** — `"Ajoute les boucles entre salles éloignées"`.

---

### Task 6 : `generate()` — assemblage, numérotation, nouvelles tentatives, invariants

**Files :**
- Create : `src/gen/generate.ts`, `src/gen/finalize.ts`
- Test : `tests/generate.test.ts`, `tests/invariants.ts` (fonction `checkInvariants(d: Dungeon, p: GenerationParams): string[]` réutilisable, liste des violations)

**Interfaces :**
- Consumes : tout ce qui précède.
- Produces :
  - `generate(params: GenerationParams): Dungeon` — lève `Error` si `params.seed === ''`.
  - `finalize(draft: Draft, params: GenerationParams, warnings: GenerationWarning[]): Dungeon` — BFS depuis l'entrée (voisins par `key` croissante) → `depth`, renumérotation des salles dans l'ordre du parcours (entrée = 1), identifiants des portes, couloirs et connexions attribués dans l'ordre des connexions (1, 2, 3…), rôle `'entrance'` ou `'normal'`.
  - `hashDungeon(d: Dungeon): string` — `hashString(JSON.stringify(d))` en hexadécimal.

Déroulé de `generate` :
```
root = new Rng(seed) ; base = workAreaSide(roomCount) ; planned = round(loopRate × roomCount)
target = corridorCount === 'auto' ? null : corridorCount
pour k de 0 à 3 :
  side = round(base × 1.25^k) ; rng = root.fork(k === 0 ? 'layout' : `layout#${k + 1}`)
  kinds = new KindChooser(rng.fork('kinds'), params, roomCount − 1 + planned, target)
  draft = growLayout(rng, params, side, kinds)
  garder le meilleur (plus de salles) ; arrêter dès que roomCount est atteint
addLoops(root.fork('loops'), meilleur, planned, kinds du meilleur)
avertissements : 'rooms-short' si salles < roomCount ; 'corridors-off' si target ≠ null et |couloirs − target| > 1
```

- [ ] **Step 1 : Écrire `tests/invariants.ts`** — vérifie, en renvoyant un message par violation :
  - toutes les salles accessibles depuis l'entrée ;
  - les sols de deux éléments non reliés ne sont jamais 8-voisins ;
  - tout le sol est dans `bounds` moins une case ;
  - l'entrée touche le bord demandé (ou contient le centre ±3) ;
  - chaque porte est sur une case non-sol, 4-voisine des deux éléments qu'elle relie (porte `outside` : voisine de la salle d'entrée et sur le bord de la zone pour les entrées en bordure) ;
  - les numéros vont de 1 à n et l'entrée est la salle 1 ;
  - `depth` est croissante dans l'ordre des numéros.

- [ ] **Step 2 : Écrire les tests qui échouent** (`tests/generate.test.ts`)

```ts
test('déterminisme : deux appels ⇒ résultats identiques', () => {
  const p = normalizeParams({ seed: 'det', roomCount: 30, loopRate: 0.3 });
  expect(generate(p)).toEqual(generate(p));
});
test('seed vide ⇒ erreur', () => { expect(() => generate(normalizeParams({}))).toThrow(); });
test('changer un paramètre de boucles ne change pas la croissance (sous-flux)', () => {
  const a = generate(normalizeParams({ seed: 'sf', loopRate: 0 })), b = generate(normalizeParams({ seed: 'sf', loopRate: 0.3 }));
  expect(b.levels[0]!.rooms.map(r => r.shape)).toEqual(expect.arrayContaining(a.levels[0]!.rooms.map(r => r.shape)));
});
test('empreintes de référence (à mettre à jour avec GENERATOR_VERSION)', () => {
  expect(['alpha', 'beta', 'gamma'].map(seed => hashDungeon(generate(normalizeParams({ seed }))))).toMatchInlineSnapshot();
});
const combos: Partial<GenerationParams>[] = [
  {}, { roomCount: 2 }, { roomCount: 60 }, { roomCount: 60, connectionPreference: 'direct', entrance: 'center', loopRate: 0.5 },
  { entrance: 'edge-any' }, { corridorCount: 0 }, { corridorCount: 0, connectionPreference: 'corridor' }, { corridorCount: 500 },
  { connectionPreference: 'direct' }, { loopRate: 0 },
];
test.each(combos)('invariants sur 100 seeds : %o', (o) => {
  for (let i = 0; i < 100; i++) {
    const p = normalizeParams({ seed: 'inv' + i, ...o }); const d = generate(p);
    expect(checkInvariants(d, p)).toEqual([]);
    expect(d.generatorVersion).toBe(GENERATOR_VERSION);
  }
});
test('nombre de salles atteint sur toute la plage (rooms-short sur < 2 % des cas)', () => {
  let short = 0, n = 0;
  for (const roomCount of [2, 10, 30, 45, 60]) for (const entrance of ['edge-s', 'center'] as const) for (let i = 0; i < 20; i++) {
    n++; if (generate(normalizeParams({ seed: `rc${roomCount}${entrance}${i}`, roomCount, entrance })).warnings.some(w => w.code === 'rooms-short')) short++;
  }
  expect(short / n).toBeLessThan(0.02);
});
test('cible de couloirs : à ±1 ou avertissement', () => {
  for (let i = 0; i < 50; i++) {
    const p = normalizeParams({ seed: 'cc' + i, roomCount: 15, corridorCount: 6 }); const d = generate(p);
    const n = d.levels[0]!.corridors.length;
    expect(Math.abs(n - 6) <= 1 || d.warnings.some(w => w.code === 'corridors-off')).toBe(true);
  }
});
test('performance : 60 salles en moins de 100 ms', () => {
  const p = normalizeParams({ seed: 'perf', roomCount: 60, loopRate: 0.5 }); generate(p);
  const t0 = performance.now(); generate(p); expect(performance.now() - t0).toBeLessThan(100);
});
```

- [ ] **Step 3 : Lancer** `npx vitest run tests/generate.test.ts` — attendu : FAIL.
- [ ] **Step 4 : Implémenter** `finalize.ts` puis `generate.ts`.
- [ ] **Step 5 : Lancer** `npx vitest run` — attendu : tout PASS ; l'inline snapshot est rempli au premier passage (vérifier qu'il l'est, puis relancer pour confirmer la stabilité).
- [ ] **Step 6 : Commit** — `"Assemble la génération complète avec numérotation et invariants"`.

---

### Task 7 : Aperçu SVG

**Files :**
- Create : `src/render/svg/preview.ts`
- Test : `tests/preview.test.ts`

**Interfaces :**
- Consumes : `Level`.
- Produces : `renderPreview(level: Level): string` — un `<svg xmlns="http://www.w3.org/2000/svg" viewBox="x y w h">` en unités de cases (viewBox = `bounds`), avec : fond gris clair, cases de sol blanches (un `<path>` par salle et par couloir), contour des zones de sol (trait sombre, le long des arêtes sol/non-sol), portes (petits rectangles sombres centrés sur leur case, orientés selon `orientation`), salle d'entrée teintée et porte `outside` en couleur d'accent, un `<text>` par salle avec son numéro au centre. Classes CSS : `floor`, `wall-edge`, `door`, `door-outside`, `room-entrance`, `room-number`.

- [ ] **Step 1 : Écrire les tests qui échouent**

```ts
const d = generate(normalizeParams({ seed: 'svg', roomCount: 9 })); const svg = renderPreview(d.levels[0]!);
test('SVG bien formé', () => {
  expect(svg.startsWith('<svg')).toBe(true); expect(svg.endsWith('</svg>')).toBe(true);
  expect(svg).toContain(`viewBox="${d.levels[0]!.bounds.x} ${d.levels[0]!.bounds.y} ${d.levels[0]!.bounds.w} ${d.levels[0]!.bounds.h}"`);
});
test('un numéro par salle, de 1 à 9', () => {
  const nums = [...svg.matchAll(/class="room-number"[^>]*>(\d+)</g)].map(m => Number(m[1])).sort((a, b) => a - b);
  expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
test('autant de portes dessinées que de portes dans le modèle, dont une extérieure', () => {
  expect(svg.match(/class="door( door-outside)?"/g)).toHaveLength(d.levels[0]!.doors.length);
  expect(svg.match(/door-outside/g)).toHaveLength(1);
});
```

- [ ] **Step 2 : Lancer** — attendu : FAIL.
- [ ] **Step 3 : Implémenter** `preview.ts` (pur, aucune API DOM).
- [ ] **Step 4 : Lancer** — attendu : PASS.
- [ ] **Step 5 : Commit** — `"Ajoute l'aperçu SVG"`.

---

### Task 8 : Traduction et interface

**Files :**
- Create : `src/i18n/fr.ts`, `src/i18n/index.ts`, `src/ui/panel.ts`, `src/ui/app.ts`, `src/ui/seed.ts`, `src/main.ts`, `src/style.css`, `index.html`
- Test : `tests/i18n.test.ts`, `tests/app.test.ts`

**Interfaces :**
- Consumes : `generate`, `renderPreview`, `normalizeParams`, `paramsToQuery`, `paramsFromQuery`, `maxCorridors`, `GENERATOR_VERSION`, `GenerationWarning`.
- Produces :
  - `fr.ts` : `export const fr = { ... } as const` — toutes les étiquettes (titre « Générateur de donjons », seed, bouton « Seed aléatoire », nombre de salles, connexion préférée + « Couloir » / « Connexion directe », nombre de couloirs + « Auto », entrée + « Bord nord / sud / est / ouest / n'importe quel bord / Centre », taux de boucles) et les messages : `warning.roomsShort` (« {placed} salles placées sur {requested} demandées »), `warning.corridorsOff` (« {actual} couloirs au lieu des {target} visés »), `warning.version` (« Ce lien a été créé avec la version {old} du générateur : le plan peut différer de l'original. »).
  - `index.ts` : `type MessageKey = keyof typeof fr` ; `t(key: MessageKey, vars?: Record<string, string | number>): string` (remplace `{nom}`) ; `warningMessage(w: GenerationWarning): string`. Un seul dictionnaire actif ; prévoir `setLocale` plus tard, ne pas l'implémenter.
  - `seed.ts` : `randomSeed(): string` — 8 caractères base 36 via `Math.random` (seul usage autorisé).
  - `app.ts` (logique sans DOM, testable) : `computeView(query: string, fallbackSeed: () => string): { params: GenerationParams; svg: string; messages: string[]; query: string }` — lit l'URL, tire une seed si absente, génère, rend, renvoie les messages (avertissement de version si `version !== null && version !== GENERATOR_VERSION`, puis avertissements de génération) et la nouvelle query (avec la version courante).
  - `panel.ts` : `mountPanel(root: HTMLElement, initial: GenerationParams, onChange: (p: GenerationParams) => void): { set(p: GenerationParams): void }` — construit les contrôles ; un changement de n'importe quel contrôle appelle `onChange` (champ seed sur `input`) ; le max du nombre de couloirs suit `maxCorridors` ; le nombre est désactivé quand « Auto » est cochée.
  - `main.ts` : au chargement, `computeView(location.search, randomSeed)` ; `history.replaceState` avec la query ; injecte le SVG et les messages ; à chaque `onChange`, régénère via `computeView(paramsToQuery(p), randomSeed)` (aucun avertissement de version alors).

- [ ] **Step 1 : Écrire les tests qui échouent**

```ts
// tests/i18n.test.ts
test('t remplace les variables', () => {
  expect(t('warning.roomsShort', { placed: 10, requested: 12 })).toBe('10 salles placées sur 12 demandées');
});
test('warningMessage couvre chaque code', () => {
  expect(warningMessage({ code: 'corridors-off', actual: 3, target: 6 })).toBe('3 couloirs au lieu des 6 visés');
});
// tests/app.test.ts
test('seed absente ⇒ seed de secours écrite dans la query', () => {
  const v = computeView('rooms=5', () => 'tiree'); expect(v.params.seed).toBe('tiree'); expect(v.query).toContain('seed=tiree');
});
test('version différente ⇒ avertissement en premier ; query remise à la version courante', () => {
  const v = computeView('seed=a&v=0', () => 'x');
  expect(v.messages[0]).toContain('version 0'); expect(v.query).toContain(`v=${GENERATOR_VERSION}`);
});
test('sans v ⇒ aucun avertissement de version', () => {
  expect(computeView('seed=a', () => 'x').messages.some(m => m.includes('version'))).toBe(false);
});
test('même query ⇒ même SVG', () => {
  expect(computeView('seed=z&rooms=20', () => 'x').svg).toBe(computeView('seed=z&rooms=20', () => 'x').svg);
});
```

- [ ] **Step 2 : Lancer** — attendu : FAIL.
- [ ] **Step 3 : Implémenter** `fr.ts`, `index.ts`, `seed.ts`, `app.ts`.
- [ ] **Step 4 : Lancer** — attendu : PASS.
- [ ] **Step 5 : Implémenter** `panel.ts`, `main.ts`, `index.html` (`<html lang="fr">`, deux conteneurs `#panel` et `#preview`, `<ul id="messages">`), `style.css` (panneau à gauche ≥ 800 px de large, empilé au-dessus en dessous ; aperçu ajusté à la zone).
- [ ] **Step 6 : Vérifier** `npm run build` (attendu : aucune erreur TypeScript, `dist/` produit) puis `npx vitest run` (tout PASS). Lancer `npm run dev` et ouvrir l'URL affichée : changer chaque contrôle met à jour plan et URL ; recharger la page redonne le même plan ; `?seed=a&v=0` affiche l'avertissement de version.
- [ ] **Step 7 : Commit** — `"Ajoute l'interface en français et la synchronisation avec l'URL"`.
