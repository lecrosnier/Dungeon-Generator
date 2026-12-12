# Étape 5a — Thèmes, fonctions de salle, décor et états : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** habiller un plan généré d'un thème de lieu (crypte, forteresse naine, égouts inondés, antre de dragon) et d'un état (classique, épuré, à l'abandon, toiles), avec une fonction par salle, un décor dessiné dans les 4 styles, les noms dans les exports et un changement de fonction au clic.

**Architecture :**
- Tout le décor vit dans un nouveau dossier `src/decor/`, qui ne touche pas au DOM :
  - les données des thèmes : fonctions et recettes ;
  - l'attribution des fonctions, fonction pure ;
  - le placeur, qui produit des objets posés (données pures) ;
  - l'eau, les gravats et les toiles.
- Le rendu (`src/render/parts/decor.ts`) dessine ces données. Thème et état sont deux champs de `RenderOptions`.
- Rien n'est stocké dans `Level`, sauf `Room.big`. Fonctions et décor sont recalculés à chaque rendu, comme les retouches.

**Tech Stack :** existant (Vite, TypeScript strict, Vitest, Node 22 via `source ~/.nvm/nvm.sh`, jsPDF, svg2pdf.js). Aucune dépendance nouvelle.

**Spec :** `docs/superpowers/specs/2026-12-12-etape5a-themes-design.md`, à lire avant chaque tâche. Les maquettes jetables (`apercus-prototype/etape5-maquette-*.png`) et leur script `/tmp/claude-1000/s/938744306698/scratchpad/themes/proto.ts` donnent des idées de symboles. Ce n'est pas du code à reprendre.

## Global Constraints

- Aucune dépendance ajoutée.
- `src/core`, `src/gen`, `src/decor`, `src/render`, `src/export/pages.ts` : aucun accès au DOM.
- Le décor ne consomme aucun tirage des flux existants. Ses tirages viennent de `new Rng(seed).fork('decor')`, avec les sous-flux suivants :
  - `fork('functions')` pour l'attribution ;
  - `fork('room-<id>')` par salle pour le placement, de sorte qu'une salle retouchée ne change pas le décor des autres ;
  - `fork('water')`, `fork('rubble')` et `fork('webs')` pour les calques du thème et de l'état.
- **Rendu inchangé par défaut.** Avec `theme: 'none'` et `state: 'classic'`, le SVG est identique octet pour octet à celui d'avant 5a. Les empreintes de rendu de `tests/regression.test.ts` ne changent pas.
- **Le plan ne change pas.** `generate()` est identique, et `GENERATOR_VERSION` reste inchangé. Le seul ajout au modèle est `Room.big?: true`, posé seulement sur les grandes salles. Les empreintes `hashDungeon` des plans avec grandes salles sont mises à jour avec un commentaire ; celles sans grande salle ne bougent pas.
- **Déterminisme.** Mêmes `(params, retouches, options de rendu, requête)` ⇒ même SVG. Les nombres ont 2 décimales au plus (`f()` de `src/render/fmt.ts`).
- **URL.**
  - `th=crypt|dwarf|sewer|dragon`, omis pour `none` ;
  - `et=bare|ruined|webs`, omis pour `classic` ;
  - `fn=<idSalle>.<idFonction>,…`, avec des identifiants de salle triés, omis si vide ;
  - une valeur inconnue revient à la valeur par défaut ou est ignorée, sans erreur.
- **Fonctions.** Les listes, les marqueurs E/F/G/P et les \* sont ceux de l'annexe §11 de la spec, dans l'ordre. Les identifiants sont en kebab-case anglais et les noms en français dans `fr.ts`, sous `function.<theme>.<id>`.
- **Placement.** Densité d'environ 25 % des cases libres (constante `DECOR_DENSITY = 0.25`), sauf pour les éléments `fill`. Aucun objet ne se pose :
  - sur une ouverture ou une case voisine d'une ouverture ;
  - sur le cartouche du numéro, marge d'une demi-case comprise ;
  - sur une case partielle ;
  - sur un pilier ;
  - dans l'eau, sauf la grille d'égout.
  
  Les ouvertures d'une salle restent reliées entre elles par des cases libres.
- **Lisibilité.** Aucun détail de symbole sous 0,08 case.
- **Textes.** Tout texte visible passe par `t()`. Identifiants en anglais, textes en français.
- **Commits.** En français, terminés par `Co-Authored-By: <modèle qui a écrit le commit> <noreply@anthropic.com>`.

## Review Focus

1. **Petits plans et formes étroites.**
   - Cas : 1 ou 2 salles, une salle en L avec une branche de 2 cases, une grotte de 6 cases, une zone de caverne très découpée.
   - Attendu : aucune exception ; un objet qui ne tient pas est omis ; les ouvertures restent libres et reliées.
   - Tests : tâche 3 (balayage de 200 plans, tous modes).
2. **Plus de salles que de fonctions.**
   - Cas : 40 salles en Crypte, ou 60 zones de caverne en Antre de dragon.
   - Attendu : les fonctions \* se répètent en boucle, et chaque salle a une fonction.
   - Tests : tâche 2.
3. **URL trafiquée.**
   - Cas : `th=foo`, `et=x`, `fn=99.armory`, `fn=3.forge` avec `th=crypt`, `fn=3.`, `fn=a.b`.
   - Attendu : valeurs par défaut ou entrées ignorées, sans erreur.
   - Tests : tâches 1 et 6.
4. **Changement de thème avec des retouches.**
   - Attendu : les retouches `fn` disparaissent, les piliers et les portes restent. Un changement d'état garde `fn`.
   - Tests : tâche 6.
5. **Rendu par défaut inchangé.**
   - Cas : `none` + `classic`.
   - Attendu : empreintes de `tests/regression.test.ts` identiques.
   - Vérifié à chaque tâche par la suite complète, et par le test dédié de la tâche 4.

---

### Task 1 : Options de thème et d'état, URL, `Room.big`

**Files :**
- Modify : `src/render/options.ts`, `src/core/model.ts`, `src/gen/finalize.ts`, `src/gen/layout.ts` (type `Draft`, si besoin), `src/decor/ids.ts` (nouveau)
- Test : `tests/render-options.test.ts`, `tests/big.test.ts`, `tests/generate.test.ts`

**Interfaces :**
- Produces :
  - `src/decor/ids.ts` : `export type ThemeId = 'crypt' | 'dwarf' | 'sewer' | 'dragon'` ; `export const THEME_IDS: readonly ThemeId[]` ; `export type StateId = 'classic' | 'bare' | 'ruined' | 'webs'` ; `export const STATE_IDS`.
  - `RenderOptions` gagne `theme: ThemeId | 'none'` et `state: StateId`, avec pour défauts `'none'` et `'classic'`.
  - `normalizeRender`, `renderToQuery` et `renderFromQuery` gèrent `th` et `et`, omis à leur valeur par défaut.
  - `Room.big?: true`.

- [ ] **Step 1 : tests.**
  - `renderToQuery(DEFAULT_RENDER)` ne contient ni `th` ni `et`.
  - L'aller-retour fonctionne pour `{theme:'sewer', state:'ruined'}`.
  - `renderFromQuery('th=foo&et=x')` donne `none` / `classic`.
  - Dans `tests/big.test.ts` : un plan avec `big=2` a exactement 2 salles avec `big === true` dans les modes `rect`, `varied`, `caves`, `cavern` et `mixed` (quand elles sont posées). Un plan avec `big=0` n'a aucun champ `big`.
- [ ] **Step 2 :** lancer `npx vitest run tests/render-options.test.ts tests/big.test.ts` → FAIL.
- [ ] **Step 3 :** implémenter.
  - `finalize` pose `big: true` sur les salles dont la clé est dans `draft.bigRooms`.
  - Le champ est omis ailleurs, pour que la sérialisation de l'existant ne change pas.
- [ ] **Step 4 :** suite complète.
  - Seules les empreintes `hashDungeon` de plans avec grandes salles peuvent changer : les mettre à jour avec un commentaire « 5a : Room.big ».
  - Les empreintes de rendu ne changent pas.
  - `npx tsc --noEmit` est propre.
- [ ] **Step 5 :** commit.

### Task 2 : Données des 4 thèmes et attribution des fonctions

**Files :**
- Create : `src/decor/types.ts`, `src/decor/themes/{crypt,dwarf,sewer,dragon,index}.ts`, `src/decor/assign.ts`
- Modify : `src/i18n/fr.ts`
- Test : `tests/decor-assign.test.ts`

**Interfaces :**
- Produces (`src/decor/types.ts`) :
  - `export type Placement = 'E' | 'F' | 'G' | 'P'` ;
  - `export type Rule = 'wall' | 'row' | 'center' | 'corner' | 'scatter'` ;
  - `export type PropId = string` (le catalogue est en tâche 4) ;
  - `export interface RecipeItem { prop: PropId; rule: Rule; count: readonly [number, number] | 'fill' }` ;
  - `export type WaterItem = 'pool' | 'flood'` ;
  - `export interface RoomFunction { id: string; place: readonly Placement[]; repeat: boolean; recipe: readonly RecipeItem[]; water?: WaterItem }` ;
  - `export interface Theme { id: ThemeId; functions: readonly RoomFunction[]; floodCorridors: boolean }`.
- Produces (`src/decor/themes/index.ts`) : `export function getTheme(id: ThemeId): Theme`.
- Produces (`src/decor/assign.ts`) : `export function assignFunctions(level: Level, theme: Theme, seed: string, overrides?: ReadonlyMap<number, string>): Map<number, string>`, qui renvoie une table identifiant de salle ⇒ identifiant de fonction.

- [ ] **Step 1 : tests.**
  - **Prise des fonctions :**
    - avec 3 salles en `dwarf`, les fonctions prises sont exactement `guard-room`, `armory` et `prison` (exemple de l'utilisateur) ;
    - avec 1 salle, c'est `guard-room`, sur la salle d'entrée.
  - **Débordement :** 20 salles en `crypt` donnent la liste complète, puis les fonctions \* en boucle (`ossuary`, `vault`, `ossuary`…).
  - **Placement :**
    - `G` va à la grande salle (`big`) si elle existe, sinon à la plus grande aire ;
    - `E` va à la salle d'entrée ;
    - `F` va à la salle la plus profonde.
  - **Déterminisme :** même `(level, theme, seed)` ⇒ même table.
  - **Overrides :** un override `3 → 'forge'` ne change que la salle 3.
  - **Couverture :** chaque salle d'un plan Caverne de 40 salles a une fonction.
  - **Textes :** chaque fonction des 4 thèmes a sa clé `function.<theme>.<id>` dans `fr.ts`.
- [ ] **Step 2 :** lancer le test → FAIL.
- [ ] **Step 3 :** implémenter.
  - Algorithme : §5 de la spec. Passes G, F, E, P, puis le reste au hasard sur `fork('decor').fork('functions')`. Égalité ⇒ plus petite `room.id`. Aire = `shapeCells(room.shape).length`.
  - Recettes : celles de l'annexe §11, avec des `PropId` provisoires dont les noms seront ceux du catalogue de la tâche 4 : `sarcophagus`, `coffin`, `urn`, `candles`, `bones`, `skull`, `altar`, `chest`, `statue`, `barrel`, `crate`, `table-benches`, `table`, `forge`, `anvil`, `weapon-rack`, `bedroll`, `throne`, `coins`, `cell-bars`, `chains`, `grate`, `valve`, `scorch`, `eggs`, `carcass`, `shelf`, `refuse`.
  - Eau : `water: 'flood'` pour le collecteur, `'pool'` pour la citerne et le bassin de décantation. `floodCorridors: true` seulement pour `sewer`.
- [ ] **Step 4 :** suite complète, puis `tsc`.
- [ ] **Step 5 :** commit.

### Task 3 : Ouvertures, cases libres et placeur

**Files :**
- Create : `src/decor/openings.ts`, `src/decor/place.ts`, `src/decor/water.ts`
- Test : `tests/decor-place.test.ts`

**Interfaces :**
- Consumes : `Theme`, `RoomFunction` et `assignFunctions` (tâche 2), `labelRect` (`src/render/parts/labels.ts`), `pillarCells` (ou l'équivalent existant de `src/render/parts/pillars.ts` qui donne les cases des piliers d'une salle).
- Produces :
  - `src/decor/openings.ts` : `export function roomOpenings(level: Level, roomId: number): Point[]`. Ce sont les cases de la salle qui touchent (4-voisinage) une case de sol hors de la salle : couloir, porte, autre salle ou zone.
  - `src/decor/water.ts` : `export function waterCells(level: Level, theme: Theme, functions: ReadonlyMap<number, string>, seed: string): Set<string>`. Elle renvoie des clés `pointKey`. Ce sont les couloirs si `floodCorridors`, plus le `pool` (bloc central d'environ la moitié de l'aire) ou le `flood` (moitié de la salle, d'un côté tiré au sort sur `fork('decor').fork('water')`) des salles concernées.
  - `src/decor/place.ts` :
    - `export interface PlacedProp { prop: PropId; x: number; y: number; w: number; h: number; rot: 0 | 90 | 180 | 270; roomId: number }`, en coordonnées de cases, `(x, y)` étant le coin haut gauche de l'empreinte ;
    - `export function placeDecor(level: Level, theme: Theme, functions: ReadonlyMap<number, string>, pillarRooms: readonly number[], water: ReadonlySet<string>, seed: string): PlacedProp[]` ;
    - `export const PROP_FOOTPRINT: Record<PropId, { w: number; h: number; smaller?: PropId }>`, l'empreinte de chaque objet et sa variante plus petite.

- [ ] **Step 1 : tests.** Balayage de 200 plans : seeds `p0`…`p199`, avec 1 à 40 salles, les 5 modes de formes, les 4 thèmes, et des piliers sur toutes les salles éligibles pour la moitié des plans. Pour chaque plan :
  - aucun objet n'est hors de la salle, ni sur une case partielle, une ouverture, une voisine d'ouverture, le cartouche (marge 0,5), un pilier, ou de l'eau (sauf `grate`) ;
  - deux objets ne se chevauchent jamais ;
  - les ouvertures de chaque salle restent reliées par des cases libres (BFS) ;
  - hors éléments `fill`, la couverture est au plus de `DECOR_DENSITY` des cases libres, plus une empreinte ;
  - aucune exception.

  Tests séparés :
  - déterminisme ;
  - changer la fonction de la salle 3 ne change que les objets dont `roomId === 3` ;
  - une `nécropole` (`row` + `fill`) d'au moins 6×6 reçoit au moins 2 rangées de sarcophages ;
  - `waterCells` en `sewer` contient toutes les cases de couloir, et aucune case de roche.
- [ ] **Step 2 :** lancer le test → FAIL.
- [ ] **Step 3 :** implémenter les règles de §6.1.
  - Recettes traitées dans l'ordre. `count` tiré dans `[min, max]` sur le sous-flux de la salle.
  - Rotation : `wall` est orienté dos au mur ; `row` suit le grand côté.
  - Si une empreinte ne tient pas ⇒ on essaie `smaller`, sinon l'objet est omis.
- [ ] **Step 4 :** suite complète, puis `tsc`. Le balayage doit tourner en moins de 10 s.
- [ ] **Step 5 :** commit.

### Task 4 : Symboles, eau, ordre de dessin, états Classique et Épuré

**Files :**
- Create : `src/render/decor/symbols.ts` (catalogue `PropId` → dessin), `src/render/parts/decor.ts`
- Modify : `src/render/svg.ts`, `src/render/styles/{inkWoven,inkChaotic}.ts` (débris selon l'état), `src/render/styles/index.ts` (épaisseur de trait du décor, si besoin)
- Test : `tests/render-decor.test.ts`, `tests/regression.test.ts`

**Interfaces :**
- Consumes : tâches 2 et 3.
- Produces :
  - `export type PropDraw = (p: PlacedProp, ink: string, paper: string, stroke: number, rng: Rng | null) => string`. `rng` n'est pas null pour les styles encrés, qui décalent légèrement les sommets.
  - `export const SYMBOLS: Record<PropId, PropDraw>`.
  - `export function decorSvg(level: Level, options: RenderOptions, seed: string, ctx: { pillars: readonly number[]; functionOverrides: ReadonlyMap<number, string>; palette: StylePalette; style: RenderStyle; floorFilter?: ReadonlySet<string> }): { water: string; props: string }`. Avec `theme === 'none'` et `state === 'classic'`, les deux chaînes sont vides.

- [ ] **Step 1 : tests.**
  - **Rendu par défaut :** `renderLevel` avec `DEFAULT_RENDER` est identique à l'empreinte de `tests/regression.test.ts`, déjà en place. Ajouter un test explicite « 5a : none+classic inchangé » sur 5 seeds × 4 styles.
  - **Présence :** `th=crypt` ajoute `<g class="decor">`, et `th=sewer` ajoute `<g class="water">`.
  - **Épuré :** `et=bare` retire `class="debris"` en encre tissée et n'émet ni décor ni eau.
  - **Clip :** le décor et l'eau sont dans un `clipPath` (ou découpés) au sol. Aucun objet n'a son centre hors d'une case de sol.
  - **Tirages isolés :** le reste du SVG, une fois `decor` et `water` retirés, est identique à celui de `none` pour le même état. Le décor ne décale donc aucun tirage existant.
  - **Couverture :** chaque `PropId` utilisé par les 4 thèmes a un symbole.
  - **Page par salle :** avec un `floorFilter`, on ne dessine que les objets des cases filtrées.
- [ ] **Step 2 :** lancer le test → FAIL.
- [ ] **Step 3 :** implémenter.
  - Ordre de dessin : §6.4 de la spec. L'eau vient après les limites de zone et avant les débris ; le décor vient après les piliers et avant les barricades.
  - Débris : le style lit `options.state`. `bare` ⇒ pas de débris. `ruined` ⇒ deux fois plus de débris (probabilités doublées), ce qui est accepté comme changement de rendu de cet état seulement.
  - Symboles : lisibles à 5 mm par case. Le Plan bleu n'a pas de remplissage noir.
- [ ] **Step 4 :** suite complète (empreintes de rendu inchangées), puis `tsc`.
- [ ] **Step 5 :** commit.

### Task 5 : États À l'abandon et Toiles d'araignées, puis images du point d'arrêt

**Files :**
- Create : `src/decor/states.ts`
- Modify : `src/render/parts/decor.ts`, `src/render/decor/symbols.ts`
- Test : `tests/render-decor.test.ts`

**Interfaces :**
- Produces (`src/decor/states.ts`) :
  - `export function ruinProps(props: PlacedProp[], seed: string): PlacedProp[]`. Environ 1 objet sur 5 est renversé (rotation libre, ajouter `tilt?: number` à `PlacedProp`) ou cassé (variante `<prop>-broken` si elle existe, sinon retiré).
  - `export function rubbleProps(level: Level, occupied: ReadonlySet<string>, seed: string): PlacedProp[]`. Des tas de gravats le long des murs, qui respectent les mêmes cases interdites que le placeur.
  - `export function webAnchors(level: Level, seed: string): { x: number; y: number; corner: 'nw' | 'ne' | 'sw' | 'se' }[]`. Environ la moitié des angles convexes des salles, plus quelques coudes de couloir.

- [ ] **Step 1 : tests.**
  - `et=ruined` : au moins un objet `tilt` sur un plan de 12 salles en `dwarf`, et des gravats présents.
  - `et=webs` : `<g class="webs">` présent, et chaque ancre est un angle convexe de sol.
  - `th=none&et=webs` et `th=none&et=ruined` dessinent leurs éléments sur le plan nu (gravats et toiles, sans objets).
  - Déterminisme.
  - Aucun gravat sur une ouverture.
- [ ] **Step 2 :** lancer le test → FAIL.
- [ ] **Step 3 :** implémenter, avec les sous-flux `fork('decor').fork('rubble')` et `fork('webs')`.
- [ ] **Step 4 :** suite complète, puis `tsc`.
- [ ] **Step 5 :** commit.
- [ ] **Step 6 : images du point d'arrêt.**
  - Générer avec un script jetable dans le scratchpad, via Chromium headless sous `~/snap/chromium/common/`.
  - **Thèmes :** le même plan (seed `theme`, 12 salles, Variées) pour les 4 thèmes en encre tissée.
  - **Styles :** un thème (`dwarf`) dans les 4 styles.
  - **États :** les 4 états en `crypt`.
  - **Formes :** un plan Caverne en `dragon`, et un plan Grottes en `sewer`.
  - **Zoom :** un zoom à 5 mm par case, échelle d'impression.
  - Copier dans `apercus-prototype/etape5a-*.png`.

**⏸ Point d'arrêt utilisateur** après la tâche 5 : montrer les images, recueillir les corrections (densité, symboles, eau), puis les appliquer avant la tâche 6.

### Task 6 : Retouches de fonction et clé du plan

**Files :**
- Modify : `src/core/retouches.ts`, `src/ui/app.ts`, `src/render/svg.ts`, `src/export/*.ts` (passage des overrides, si `ctx.retouches` ne suffit pas)
- Test : `tests/retouches.test.ts`, `tests/app.test.ts`

**Interfaces :**
- Produces :
  - `Retouches` gagne `functions: ReadonlyMap<number, string>`, et `NO_RETOUCHES` la contient vide. `togglePillars` et `cycleDoorRetouche` la conservent.
  - `retouchesToQuery` écrit `fn=3.armory,7.forge`, avec des identifiants triés.
  - `retouchesFromQuery(q, level, eligible, theme?: Theme)` lit `fn`. Sans thème, ou pour une fonction hors du thème ou une salle inconnue, l'entrée est ignorée.
  - `export function cycleFunction(r: Retouches, level: Level, theme: Theme, seed: string, roomId: number): Retouches`. Elle passe à la fonction suivante de la liste du thème (ids uniques, dans l'ordre), en partant de la fonction affichée. Après la dernière, la retouche est retirée (« Automatique »). Si l'on revient sur la fonction tirée, la retouche est aussi retirée.
  - `renderLevel` passe `req.retouches.functions` à `decorSvg`.
  - `computeView` (`src/ui/app.ts`) garde `fn` seulement si le thème n'a pas changé depuis l'appel précédent. Il le compare à `lastTheme`, à côté de `lastPlanKey`. Les piliers et les portes suivent la règle actuelle.

- [ ] **Step 1 : tests.**
  - Aller-retour de l'URL.
  - Entrées invalides ignorées : `fn=99.armory`, `fn=3.forge` en `crypt`, `fn=3.`, `fn=a.b`.
  - `cycleFunction` parcourt toute la liste, puis revient à Automatique.
  - `computeView` :
    - changer `th` efface `fn`, mais garde `pil` et `dk` ;
    - changer `et` garde `fn` ;
    - changer la seed efface tout, comme aujourd'hui.
  - Le décor d'une salle retouchée change, et celui des autres non.
- [ ] **Step 2 :** lancer les tests → FAIL.
- [ ] **Step 3 :** implémenter.
- [ ] **Step 4 :** suite complète, puis `tsc`.
- [ ] **Step 5 :** commit.

### Task 7 : Noms des fonctions dans les exports

**Files :**
- Modify : `src/export/pages.ts`, `src/export/pdf.ts`, `src/i18n/fr.ts`
- Create : `src/export/legend.ts`
- Test : `tests/pages.test.ts`, `tests/export-ui.test.ts` (ou un nouveau `tests/legend.test.ts`)

**Interfaces :**
- Produces :
  - `export function functionName(theme: ThemeId, functionId: string): string`, dans `src/decor/themes/index.ts`, via `t()` ;
  - `roomPages(level, paper, cellMm, mask, names?: ReadonlyMap<number, string>)` : le titre devient `Salle {n} — {nom}` (clé `page.roomNamed`), et `Salle {n} — {nom} — {i}/{total}` (`page.roomNamedPart`) pour une salle coupée ;
  - `export function legendLines(level: Level, names: ReadonlyMap<number, string>): string[]` (`["1. Salle des gardes", …]`, ordre des numéros) ;
  - la page « Légende » (`page.legend`) est ajoutée après le plan dans le PDF `plan-mj` quand un thème est choisi. Elle est en texte jsPDF, sur une ou deux colonnes, avec en titre le nom du thème (`theme.<id>`).
- Le SVG, le PNG et le plan dans le PDF n'affichent toujours que les numéros.

- [ ] **Step 1 : tests.**
  - `roomPages` avec des noms donne des titres nommés.
  - Sans thème, les titres sont inchangés.
  - `legendLines` est triée et complète.
  - Le PDF `plan-mj` avec `th=crypt` a une page de plus qu'avec `th=none`.
  - Le SVG exporté avec `th=crypt` ne contient aucun nom de fonction.
- [ ] **Step 2 :** lancer les tests → FAIL.
- [ ] **Step 3 :** implémenter. Les noms sont calculés une fois par export : `assignFunctions` + overrides des retouches.
- [ ] **Step 4 :** suite complète, puis `tsc`.
- [ ] **Step 5 :** commit.

### Task 8 : Clic sur le numéro, info-bulles, panneau, vérification navigateur

**Files :**
- Modify : `src/render/parts/hits.ts`, `src/render/svg.ts`, `src/main.ts`, `src/style.css`, `src/ui/panel.ts`, `src/i18n/fr.ts`
- Test : `tests/render-svg.test.ts`, `tests/panel-logic.test.ts`

**Interfaces :**
- Produces :
  - `export function labelZonesSvg(level: Level, names: ReadonlyMap<number, string>): string`. Elle produit un rectangle transparent par cartouche (`labelRect`) avec `data-label-room="<id>"` et une info-bulle `{n}. {nom} — cliquer pour changer` (clé `tooltip.function`). Elle n'est émise qu'en mode `interactive` avec un thème, et dessinée **après** `roomZonesSvg`, pour que le clic sur le numéro l'emporte.
  - Grottes et zones de caverne : la zone du numéro est émise aussi, alors qu'elles n'ont toujours pas de zone de piliers.
  - Info-bulle de piliers : avec un thème, elle commence par `{n}. {nom} — `.
  - `main.ts` : `[data-label-room]` ⇒ `cycleFunction` ; le sélecteur devient `'[data-label-room], [data-door], [data-room]'`.
  - Panneau, section Rendu : deux menus « Thème » (Aucun, Crypte, Forteresse naine, Égouts inondés, Antre de dragon) et « État » (Classique, Épuré, À l'abandon, Toiles d'araignées). Ils sont reliés à `RenderOptions` et ne régénèrent pas le plan.
  - `help.preview` : ajouter « ou son numéro pour changer sa fonction ».

- [ ] **Step 1 : tests.**
  - SVG interactif avec thème : un `data-label-room` par salle, grottes comprises.
  - Sans thème : aucun.
  - Export (non interactif) : aucun.
  - Le panneau lit et écrit `theme` et `state`.
- [ ] **Step 2 :** lancer les tests → FAIL.
- [ ] **Step 3 :** implémenter.
- [ ] **Step 4 :** suite complète, puis `tsc`.
- [ ] **Step 5 : vérification navigateur.**
  - Lancer un Vite séparé sur le port 5199. Ne jamais toucher au port 5173 de l'utilisateur, ni utiliser `pkill`.
  - Contrôler :
    - les menus Thème et État ;
    - le clic sur un numéro (la fonction et le décor changent, l'URL contient `fn`) ;
    - le clic hors numéro (les piliers) ;
    - le changement de thème (`fn` effacé) ;
    - les exports PDF Plan MJ (page Légende), une salle par page (titres) et PNG.
  - Captures sous `apercus-prototype/etape5a-ui-*.png`.
  - Arrêter le serveur par son PID.
- [ ] **Step 6 :** commit.
