# Donjons à plusieurs niveaux — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Donjons de 1 à 5 niveaux reliés par des escaliers cohérents dans l'espace, chaque niveau ayant ses propres réglages et pouvant être relancé, ajouté ou retiré sans toucher aux autres.

**Architecture:** Une **pile** (`DungeonStack`) décrit les niveaux (réglages, ambiance, retouches, contour figé) et les escaliers enregistrés (lettre, niveaux, zones 3×3 dans le repère commun du rez-de-chaussée). Chaque niveau est généré seul par `generateLevel(params, constraints)` (identique à `generate` sans contraintes). Les opérations de pile (ajouter, retirer, relancer, changer un réglage, nouveau donjon) sont des fonctions pures testées ; l'interface, le lien et les exports s'appuient dessus.

**Tech Stack:** TypeScript, Vite 8, Vitest. Aucune nouvelle dépendance.

**Spec:** `docs/superpowers/specs/2026-12-16-multi-niveaux-design.md`

## Global Constraints

- Aucune nouvelle dépendance ; tous les textes visibles passent par `t()` (`src/i18n/fr.ts`).
- **Un donjon à un seul niveau ne change pas** : génération, rendu, retouches, exports et lien identiques octet pour octet (`tests/regression.test.ts` inchangé, `GENERATOR_VERSION` reste 2).
- Génération déterministe : un même lien donne le même donjon.
- Noms de niveaux : 0 « Rez-de-chaussée », +n « Étage n », −n « Sous-sol n ». Marques de clés : `e1.`, `s1.`… ; `nv=1,0,-1`.
- De 1 à 5 niveaux ; le rez-de-chaussée ne se retire pas ; seuls le plus haut et le plus bas se retirent.
- Exactement un escalier entre deux niveaux voisins ; chaque extrémité réserve une zone 3×3 (deux zones en miroir pour l'escalier d'honneur), à la même position sur les deux niveaux.
- Étiquettes « A▼ » (niveau du haut) et « A▲ » (niveau du bas), lettres de haut en bas.
- Formes déduites au rendu d'après le niveau du haut (§7) : symétrique → `stairs` ; Tour de sorcier → `spiral` ; taillé non symétrique → `stairs` ; Repaire gobelin ou état « À l'abandon » → `ladder` ; Grottes/Caverne → `shaft` ; Mine → `ramp`.
- Seul le rez-de-chaussée a une porte extérieure. Environnement : rez-de-chaussée et étages seulement.
- Nouveau niveau : reprend lieu et état du voisin ; étage = 60 % des salles du voisin arrondi, minimum 4 ; sous-sol = même nombre. Un étage n'est jamais en Grottes/Caverne/Mixte (→ « Variées »).
- Historique ◀ : 20 états du donjon entier.
- Le mot « passage » désigne déjà les ouvertures de grotte dans le code (`assignPassageDoors`) : les escaliers entre niveaux s'appellent `Stairway` dans le code.
- Commits en français, terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Ne jamais tuer le Vite de l'utilisateur (port 5173) ; un second Vite : `npx vite --port 5199 --strictPort --bypass-lock`, arrêté par PID. Captures Chromium sous `~/snap/chromium/common/`.

## Review Focus

1. **Ancien lien à un niveau** (avec retouches `pil`/`dk`/`fn`) : il doit s'ouvrir exactement comme avant, et le lien régénéré doit être identique caractère pour caractère → test dans la tâche 1.
2. **Lien multi-niveaux incomplet ou abîmé** (`nv` sans clés préfixées, escalier dont la zone sort du contour, `nv` sans 0 ou à plus de 5 niveaux) : le lien s'ouvre quand même, avec les valeurs par défaut ou en ignorant l'escalier fautif, jamais d'écran d'erreur → tests dans la tâche 1 et la tâche 5.
3. **Relancer le rez-de-chaussée quand il a un étage et un sous-sol** : les deux zones d'escalier restent dans des salles accessibles, et l'étage et le sous-sol ne bougent pas → test dans la tâche 5.
4. **Passer un niveau qui a des voisins de symétrique à Grottes (ou l'inverse)** : le niveau reste dans son contour et garde ses escaliers accessibles, avec au pire l'avertissement de secours → test dans la tâche 5.
5. **◀ après « + sous-sol » puis « Autre tirage » du sous-sol** : on retrouve exactement l'état précédent, retouches comprises → test dans la tâche 7.

---

### Task 1: Modèle de pile, noms de niveaux et lien

**Files:**
- Create: `src/core/stack.ts`, `src/core/stackQuery.ts`
- Modify: `src/core/model.ts` (types), `src/i18n/fr.ts` (noms de niveaux)
- Test: `tests/stack-query.test.ts`

**Interfaces:**
- Produces (dans `src/core/stack.ts`) :
  - `interface Stairway { id: string; upper: number; lower: number; at: Rect[] }` (zones 3×3 dans le repère commun ; `lower === upper - 1`).
  - `type FrozenContour = { kind: 'bands'; bands: Band[]; side: Side; origin: Point } | { kind: 'zone'; rect: Rect }`. `origin` est la position, dans le repère commun, du coin (0,0) du plan orienté.
  - `interface LevelSpec { floor: number; params: GenerationParams; ambiance: { theme: ThemeId | 'none'; state: StateId; decor: boolean; environment: Environment }; retouchesQuery: string; contour?: FrozenContour }`.
  - `interface DungeonStack { levels: LevelSpec[]; stairways: Stairway[] }` (niveaux triés du plus haut au plus bas).
  - `levelName(floor: number): string` → `t('level.ground')`, `t('level.upper', {n})`, `t('level.lower', {n})`.
  - `floorKey(floor: number): '' | \`e${number}\` | \`s${number}\``.
  - `stairLetters(stack): void` réattribue les lettres A, B, C… de haut en bas.
- Produces (dans `src/core/stackQuery.ts`) :
  - `stackToQuery(stack: DungeonStack, common: RenderOptions): string`.
  - `stackFromQuery(q: string): { stack: DungeonStack; common: RenderOptions; version: number | null }`.
  - Syntaxe des clés de contour et d'escalier (au choix du constructeur, lisible et compacte, documentée en tête du fichier), par exemple `s1.ct=b:s:0,0:5x4,6x6` / `s1.ct=z:-4,-3,30,28` et `st=A:0:-1:12,7;B:…`.

- [ ] **Step 1: Écrire les tests**

```ts
test('un niveau : lien identique à paramsToQuery + renderToQuery + retouches', () => {
  // pour 20 liens existants pris dans tests/regression.test.ts et des liens avec pil/dk/fn :
  const { stack, common } = stackFromQuery(q);
  expect(stack.levels).toHaveLength(1);
  expect(stackToQuery(stack, common)).toBe(q);
});
test('trois niveaux : aller-retour', () => {
  // stack avec floors 1,0,-1, réglages différents, contours bands et zone, deux escaliers dont un à deux zones
  expect(stackFromQuery(stackToQuery(stack, common)).stack).toEqual(stack);
  expect(stackToQuery(stack, common)).toContain('nv=1,0,-1');
});
test('lien incomplet : clés préfixées absentes → valeurs par défaut', () => {
  const { stack } = stackFromQuery('seed=abc&nv=0,-1');
  expect(stack.levels.map((l) => l.floor)).toEqual([0, -1]);
  expect(stack.levels[1]!.params.roomCount).toBe(DEFAULT_PARAMS.roomCount);
  expect(stack.levels[1]!.params.seed).not.toBe(''); // seed dérivée de celle du rez-de-chaussée
});
test('lien abîmé : nv sans 0, plus de 5 niveaux, trou dans les étages → normalisé sans erreur', () => {
  expect(stackFromQuery('seed=a&nv=2,1,0,-1,-2,-3').stack.levels).toHaveLength(5);
  expect(stackFromQuery('seed=a&nv=-1').stack.levels.map((l) => l.floor)).toEqual([0, -1]);
  expect(stackFromQuery('seed=a&nv=2,0').stack.levels.map((l) => l.floor)).toEqual([0]); // étage 2 sans étage 1 : ignoré
});
test('noms et marques', () => {
  expect(levelName(0)).toBe('Rez-de-chaussée');
  expect(levelName(2)).toBe('Étage 2');
  expect(levelName(-1)).toBe('Sous-sol 1');
  expect(floorKey(-2)).toBe('s2');
});
```

- [ ] **Step 2:** `npx vitest run tests/stack-query.test.ts` → FAIL (modules absents).
- [ ] **Step 3:** Implémenter les types, `levelName`, `floorKey`, `stairLetters`, `stackToQuery`, `stackFromQuery`. Les clés sans préfixe restent celles de `paramsToQuery`, `renderToQuery` et `retouchesToQuery` pour le rez-de-chaussée ; les réglages communs (dessin, grille, roche, limites de zone) ne sont jamais préfixés. Une valeur préfixée égale à la valeur par défaut est omise. Seed dérivée d'un niveau absent : `\`${seedRdc}-${floorKey}\``.
- [ ] **Step 4:** Tests verts, `npx tsc --noEmit` propre, suite complète verte.
- [ ] **Step 5:** Commit « Multi-niveaux : modèle de pile et lien de partage ».

### Task 2: Génération sous contraintes — bâtiments symétriques

**Files:**
- Create: `src/gen/level.ts`
- Modify: `src/gen/generate.ts`, `src/gen/building/build.ts`, `src/gen/building/orient.ts`, `src/gen/building/cut.ts` (vides)
- Test: `tests/level-symmetric.test.ts`

**Interfaces:**
- Consumes: `Stairway`, `FrozenContour` (tâche 1).
- Produces (dans `src/gen/level.ts`) :
  - `interface LevelConstraints { floor: number; contour?: FrozenContour; anchors: { at: Rect[]; arrival: boolean }[]; multi: boolean; orientation?: Side }` — `anchors` : zones d'escalier imposées (repère commun) ; `arrival` marque l'escalier vers le rez-de-chaussée, qui sert d'entrée si `floor !== 0`.
  - `generateLevel(params: GenerationParams, c?: LevelConstraints): Dungeon` — sans `c`, renvoie exactement `generate(params)`. Les `bounds`, salles, portes… du niveau renvoyé sont dans le repère commun ; `level.index = c.floor`.
  - `contourOf(d: Dungeon): FrozenContour` — bandes + côté + origine pour un plan symétrique (via `draft.building`, à exposer dans le `Level` sous `building?: { bands; side; origin }`), sinon `{ kind: 'zone', rect: bounds }`.
  - Avertissement `{ code: 'stair-fallback' }` ajouté à `GenerationWarning`.

- [ ] **Step 1: Écrire les tests** (dans `tests/level-symmetric.test.ts`) :
  - `generateLevel(p)` et `generateLevel(p, undefined)` donnent le même `hashDungeon` que `generate(p)` sur 50 seeds symétriques.
  - Avec un contour figé tiré de `contourOf(generate(p))` et `roomCount` changé, le contour du résultat est identique (`contourOf` égal) et les `bounds` aussi.
  - Avec deux ancres 3×3 en miroir (`arrival: false`) : chaque zone est couverte par une salle `stairs` accessible depuis l'entrée ; aucune autre salle `stairs` n'existe quand `multi: true`.
  - Ancre unique hors du rez-de-chaussée (`floor: 1`, `arrival: true`) : aucune porte `outside`, la galerie d'axe part de la cage d'arrivée (la cage touche la galerie d'axe), le reflet de la cage n'est pas une cage pour un escalier vers le bas.
  - `checkInvariants` (`tests/invariants.ts`) vert sur chaque niveau produit, avec l'exception « entrée par l'escalier » quand `floor !== 0`.
- [ ] **Step 2:** Lancer → FAIL.
- [ ] **Step 3:** Implémenter `generateLevel` pour `params.symmetric` : bandes imposées depuis le contour (`ImposedFootprint.bands`), ancres converties du repère commun vers le repère canonique (inverse de l'orientation et de l'origine) en `stairwells` ; nouvelle option `mirrorStairwell: boolean` (vrai seulement pour l'escalier d'honneur, qui fournit déjà ses deux zones) ; `multi` remplace le vide `stairwell` tiré au hasard par un autre type ; hors rez-de-chaussée, pas de porte extérieure et entrée logique sur la cage d'arrivée. Orientation : `c.orientation` si fourni (celle du rez-de-chaussée symétrique), sinon le côté du contour le plus proche de la zone d'arrivée. Échec de toutes les tentatives → génération de secours de la tâche 3 (appel via une fonction exportée, bouchonnée ici par un `throw` testé plus tard).
- [ ] **Step 4:** Tests verts ; `tests/regression.test.ts` et toute la suite verts ; `tsc` propre.
- [ ] **Step 5:** Commit « Multi-niveaux : génération symétrique sous contraintes ».

### Task 3: Génération sous contraintes — donjons classiques, grottes et secours

**Files:**
- Modify: `src/gen/level.ts`, `src/gen/layout.ts`, `src/gen/caves/chain.ts`, `src/gen/caves/cavern.ts`
- Create: `src/gen/fallback.ts`
- Test: `tests/level-classic.test.ts`

**Interfaces:**
- Consumes: `generateLevel`, `LevelConstraints` (tâche 2).
- Produces: `generateLevel` couvre tous les modes ; `fallbackLevel(params: GenerationParams, c: LevelConstraints, rng: Rng): Draft` (salle sur chaque ancre, salles ajoutées dans le contour, reliées par des couloirs ; réussit toujours).

- [ ] **Step 1: Écrire les tests**, pour Rectangulaires, Variées, Grottes, Caverne et Mixte, 30 seeds chacun :
  - chaque zone d'ancre est entièrement couverte par le sol d'**une** salle (ou grotte) accessible ; une extrémité dans une salle ordinaire n'est pas une salle `stairs` et compte dans le nombre de salles ;
  - toutes les cases du niveau sont dans la zone du contour (`kind: 'zone'`) ;
  - `floor !== 0` : aucune porte `outside` ; la salle d'entrée (`role: 'entrance'`) est celle qui couvre l'ancre `arrival` ;
  - zone impossible (contour 6×6 avec 10 salles et deux ancres opposées) : pas d'exception, avertissement `stair-fallback`, ancres couvertes et accessibles ;
  - même entrée → même `hashDungeon` (déterminisme).
- [ ] **Step 2:** Lancer → FAIL.
- [ ] **Step 3:** Implémenter : la croissance démarre d'une salle posée sur l'ancre d'arrivée (à la place de `placeEntrance`) ; les autres ancres reçoivent une salle amorce reliée au reste ; la zone de travail est le contour. Même principe pour les grottes (grotte amorce sur chaque ancre). Retentatives sur sous-seeds `level#k` ; au-delà, `fallbackLevel` + avertissement.
- [ ] **Step 4:** Tests verts ; suite complète et `tsc` verts.
- [ ] **Step 5:** Commit « Multi-niveaux : génération classique et en grottes sous contraintes, secours ».

### Task 4: Placement des escaliers et zones permises

**Files:**
- Create: `src/gen/stairPlacement.ts`
- Modify: `src/decor/themes/*.ts` (fonctions préférées près de l'escalier descendant)
- Test: `tests/stair-placement.test.ts`

**Interfaces:**
- Consumes: `Level`, `FrozenContour`, `ThemeId`.
- Produces:
  - `placeStairway(level: Level, ctx: { theme: ThemeId | 'none'; direction: 'up' | 'down'; functions: ReadonlyMap<number, string>; existing?: Rect[] }): Rect[]` — une ou deux zones 3×3 libres dans des salles accessibles du niveau existant, sans le modifier.
  - `allowedZone(neighbour: FrozenContour, direction: 'up' | 'down'): FrozenContour` — étage au-dessus d'un symétrique : bandes contenues, même axe ; étage au-dessus d'un non-symétrique : rectangle englobant ; sous-sol : rectangle englobant agrandi d'un tiers de chaque côté.
  - `drawUpperBands(rng: Rng, below: FrozenContour & { kind: 'bands' }, roomCount: number, mustContain: Rect[]): FrozenContour` — bandes d'étage contenues dans celles du dessous, même axe, contenant les zones.
  - `Theme.stairFunctions?: string[]` — clés de fonctions préférées (Château : cuisine, cellier, salle des gardes ; Temple : sanctuaire, sacristie ; Crypte : chapelle d'entrée ; Forteresse naine : entrepôt, forge ; Mine : puits de mine).

- [ ] **Step 1: Écrire les tests** :
  - zone libre : chaque zone est dans le sol d'une salle accessible, hors abords des portes (`doorApproach`), hors numéro de salle, hors colonnes, et hors cage existante ;
  - château symétrique, `direction: 'up'` : deux zones en miroir par rapport à l'axe quand deux salles en miroir le permettent, dans les salles qui bordent la galerie d'axe après la grande salle si elles le permettent ;
  - château symétrique, `direction: 'down'` : une zone, dans une aile, contre le mur extérieur ; la salle porte de préférence une fonction de `stairFunctions` ;
  - Tour de sorcier avec `existing` : renvoie exactement `existing` (colimaçon commun) ;
  - plan sans zone 3×3 libre : renvoie quand même une zone (repli), toujours dans le sol d'une salle accessible ;
  - `allowedZone` et `drawUpperBands` : contenance vérifiée sur 50 seeds ; `drawUpperBands` contient `mustContain`.
- [ ] **Step 2:** Lancer → FAIL.
- [ ] **Step 3:** Implémenter. Le repli quand aucune zone 3×3 n'est libre est au choix du constructeur (par exemple accepter le chevauchement du numéro, qui sera déplacé au rendu), dans les limites de la spec : jamais dans la roche ni dans une salle inaccessible.
- [ ] **Step 4:** Tests verts ; suite et `tsc` verts.
- [ ] **Step 5:** Commit « Multi-niveaux : placement logique des escaliers et zones permises ».

### Task 5: Opérations de pile

**Files:**
- Create: `src/core/stackOps.ts`
- Test: `tests/stack-ops.test.ts`, extension de `tests/invariants.ts` (`checkStackInvariants`)

**Interfaces:**
- Consumes: tâches 1 à 4.
- Produces:
  - `generateStack(stack: DungeonStack): { levels: Map<number, Dungeon>; warnings: { floor: number; warning: GenerationWarning }[] }` (cache par niveau sur la clé `paramsToQuery + contour + ancres`).
  - `addLevel(stack, direction: 'up' | 'down', seedFor: (floor: number) => string): DungeonStack`.
  - `removeLevel(stack, floor: number): DungeonStack` (plus haut ou plus bas seulement, jamais 0).
  - `rerollLevel(stack, floor: number, seed: string): DungeonStack` (efface les retouches de ce niveau ; libère le contour si le niveau est seul).
  - `updateLevel(stack, floor: number, params: GenerationParams, ambiance): DungeonStack` (conversion de contour symétrique ↔ non symétrique, §5.3 de la spec).
  - `newDungeon(stack, seedFor): DungeonStack` (nouvelles seeds, puis rez-de-chaussée, étages en montant, sous-sols en descendant, via `addLevel`).
  - `stairKind(upper: LevelSpec): 'stairs' | 'spiral' | 'ladder' | 'shaft' | 'ramp'` (table des Global Constraints).

- [ ] **Step 1: Écrire les tests** (`checkStackInvariants` sur chaque résultat : extrémités dans des salles accessibles, mêmes zones sur les deux niveaux, pas de porte extérieure hors rez-de-chaussée, étage contenu dans le contour figé du dessous, une cage `stairs` ⇒ un escalier sauf niveau non relancé depuis son premier voisin) :
  - `addLevel` puis `removeLevel` : le `hashDungeon` du rez-de-chaussée et ses retouches sont identiques avant et après, et identiques pendant ;
  - `rerollLevel(s, -1)` sur une pile de 3 niveaux : `hashDungeon` des niveaux 1 et 0 inchangés ;
  - `rerollLevel(s, 0)` sur une pile de 3 niveaux : niveaux 1 et −1 inchangés, contour du 0 inchangé, ancres accessibles (Review Focus 3) ;
  - `updateLevel` d'un niveau à voisins de symétrique vers Grottes puis retour : contour respecté, ancres accessibles, au pire `stair-fallback` (Review Focus 4) ;
  - limites : 5 niveaux maximum, `removeLevel(s, 0)` renvoie la pile inchangée ; nouvel étage = `max(4, round(0.6 × voisin))` salles, mode Variées si le voisin est en grottes ; nouveau sous-sol = même nombre ;
  - tour de sorcier sur 3 niveaux : les deux escaliers du niveau du milieu ont les mêmes zones ;
  - `stairKind` : un cas par ligne de la table ;
  - lien abîmé : un escalier dont une zone sort du contour d'un niveau est ignoré par `stackFromQuery` puis `generateStack` (Review Focus 2).
- [ ] **Step 2:** Lancer → FAIL.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** Tests verts ; suite et `tsc` verts.
- [ ] **Step 5:** Commit « Multi-niveaux : opérations sur la pile de niveaux ».

### Task 6: Rendu des escaliers, étiquettes et décor

**Files:**
- Modify: `src/render/svg.ts` (`RenderRequest.stairs?: { at: Rect[]; label: string; kind; end: 'top' | 'bottom' }[]`), `src/render/decor/symbols.ts`, `src/render/parts/` (nouvelle partie `stairs.ts`), `src/decor/place.ts` (zones libres), `src/decor/assign.ts` (fonctions préférées), `src/render/parts/hits.ts` (zone cliquable `data-stair`)
- Test: `tests/render-stairs.test.ts`

**Interfaces:**
- Consumes: `stairKind`, `Stairway`, `placeStairway` (fonctions préférées).
- Produces: `renderLevel(level, seed, options, { ...req, stairs })` dessine chaque escalier dans sa zone, selon sa forme et son extrémité, dans les 4 dessins ; étiquette « A▼ »/« A▲ » près de la zone, jamais sur un numéro de salle ; `data-stair="A"` et `data-target-floor` sur la zone cliquable ; `title` = « vers <nom du niveau> ».

- [ ] **Step 1: Écrire les tests** : sans `stairs`, SVG identique à aujourd'hui (régression) ; avec `stairs`, présence des symboles par forme et extrémité, des étiquettes, de `data-stair` ; aucun objet de décor ne chevauche une zone d'escalier ni ses abords ; la salle qui contient l'escalier descendant reçoit une fonction de `stairFunctions` quand le thème en a une libre ; un niveau du milieu de tour porte « A▲ » et « B▼ » sur la même zone.
- [ ] **Step 2:** Lancer → FAIL.
- [ ] **Step 3:** Implémenter les symboles : escalier droit (volée de marches, flèche), colimaçon, échelle et trappe, puits avec corde / éboulis au pied, rampe hachurée ; escalier d'honneur = deux volées symétriques vers le même palier.
- [ ] **Step 4:** Tests verts ; suite et `tsc` verts.
- [ ] **Step 5:** Commit « Multi-niveaux : dessin des escaliers et étiquettes ».
- [ ] **Step 6: ⏸ Point d'arrêt visuel.** Produire et montrer à l'utilisateur : une planche des 5 formes × 2 extrémités × 4 dessins, puis un château sur 3 niveaux (étage, rez-de-chaussée en activité, sous-sol occupé) et une tour de sorcier sur 3 niveaux, plan entier et zoom à 5 mm par case. Attendre son retour avant la tâche 7.

### Task 7: Interface

**Files:**
- Modify: `src/ui/app.ts` (`View` porte la pile et le niveau sélectionné), `src/main.ts`, `src/ui/panel.ts`, `src/ui/history.ts`, `src/ui/placePresets.ts`, `index.html`, `src/style.css`, `src/i18n/fr.ts`
- Create: `src/ui/levelTabs.ts`
- Test: `tests/app.test.ts`, `tests/panel-logic.test.ts`, `tests/ui-history.test.ts`

**Interfaces:**
- Consumes: tâches 1, 5, 6.
- Produces: `computeView(query, fallbackSeed, opts)` renvoie aussi `stack`, `floor` (niveau affiché, clé `lv` dans le lien, absente pour 0) et `levels: Map<number, Dungeon>`.

- [ ] **Step 1: Écrire les tests** :
  - onglets dans l'ordre du plus haut au plus bas ; un seul niveau → seulement « + étage » et « + sous-sol » ; 5 niveaux → boutons d'ajout désactivés ; croix seulement sur le plus haut et le plus bas, jamais sur le rez-de-chaussée ;
  - le bloc du haut et les volets Plan et Portes reflètent le niveau sélectionné ; « Entrée » masquée hors rez-de-chaussée ; « Environnement » masqué sur un sous-sol ; modes en grottes masqués sur un étage ; Symétrique verrouillée sur un étage au-dessus d'un symétrique ; Emprise masquée quand le contour est figé ;
  - « Autre tirage » ne change que le niveau sélectionné ; « Nouveau donjon » change tous les niveaux ;
  - historique : ◀ après « + sous-sol » puis « Autre tirage » sur le sous-sol rend exactement l'état précédent, retouches comprises (Review Focus 5) ; 20 états maximum ;
  - retouches d'un niveau conservées quand on ajoute ou retire un autre niveau ;
  - clic sur une zone `data-stair` → `floor` devient le niveau d'arrivée ;
  - avertissements préfixés du nom du niveau.
- [ ] **Step 2:** Lancer → FAIL.
- [ ] **Step 3:** Implémenter la barre d'onglets au-dessus de l'aperçu, le lien « Nouveau donjon » sous la seed, l'historique de la pile entière.
- [ ] **Step 4:** Tests verts ; suite et `tsc` verts.
- [ ] **Step 5:** Commit « Multi-niveaux : onglets de niveaux et réglages par niveau ».

### Task 8: Exports multi-niveaux

**Files:**
- Modify: `src/export/pdf.ts` (`ExportContext` devient `{ levels: { floor; level; params; render; retouches; stairs }[]; common: RenderOptions }`), `src/export/pages.ts` (`footerText` avec nom de niveau), `src/export/legend.ts`, `src/export/png.ts`, `src/export/svgFile.ts`, `src/ui/exportPanel.ts`
- Test: `tests/pages.test.ts`, `tests/legend.test.ts`, `tests/png.test.ts`, `tests/export-ui.test.ts`

**Interfaces:**
- Consumes: `generateStack`, `levelName`, rendu de la tâche 6.
- Produces: `exportPdf`, `exportPng`, `exportSvg` acceptent la pile ; un seul niveau ⇒ sortie identique à aujourd'hui.

- [ ] **Step 1: Écrire les tests** :
  - un niveau : PDF (3 types), PNG et SVG identiques octet pour octet à la version actuelle (même fixture) ;
  - trois niveaux, Plan MJ : une page de plan par niveau puis une page Légende par niveau, du plus haut au plus bas ; pied de page avec le nom du niveau ; lignes « A▼ vers Sous-sol 1 » et « A▲ vers Rez-de-chaussée » ;
  - une salle par page : titre « Sous-sol 1 — 3. Caserne » ;
  - grand format : tuiles de chaque niveau à la suite, plan d'assemblage par niveau ;
  - PNG : une image par niveau, toutes de même taille en pixels et même cadre (rectangle englobant tous les niveaux) ; noms `…-etage-1.png`, `…-rez-de-chaussee.png`, `…-sous-sol-1.png`, téléchargés l'un après l'autre ;
  - SVG : un fichier par niveau, même cadre commun.
- [ ] **Step 2:** Lancer → FAIL.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** Tests verts ; suite et `tsc` verts.
- [ ] **Step 5:** Commit « Multi-niveaux : exports de tous les niveaux ».

### Task 9: Vérification dans le navigateur et README

**Files:**
- Modify: `README.md` (section « Plusieurs niveaux », tableau des paramètres d'adresse : `nv`, `lv`, clés préfixées, contours, escaliers)
- Test: script CDP jetable dans le scratchpad (non commité)

- [ ] **Step 1:** Lancer un second Vite sur 5199 ; dérouler : ancien lien à un niveau (aperçu identique à `main`), « + sous-sol », « + étage », onglets, réglages par niveau, Autre tirage par niveau, ◀, clic sur un escalier, retrait d'un niveau, Nouveau donjon, export PDF Plan MJ et PNG sur 3 niveaux. Captures dans `apercus-prototype/multi-ui-*.png`.
- [ ] **Step 2:** Mettre à jour le README.
- [ ] **Step 3:** Suite complète et `tsc` verts ; arrêter le Vite 5199 et Chromium par PID.
- [ ] **Step 4:** Commit « Multi-niveaux : README ».
