# Lieux et états — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :**
- des noms de lieux neutres ;
- cinq états qui modifient l'agencement du décor (En activité, À l'abandon, Envahi par les araignées, Inondé, Occupé par des monstres) ;
- une case « Décor » ;
- le réglage « Style » renommé « Dessin ».

**Architecture :**
- Une table d'étiquettes par objet (`stock`, `furniture`, `light`, `other`) et un module d'effets d'état (`src/decor/stateEffects.ts`) s'insèrent dans `decorLayout` (`src/render/parts/decor.ts`) autour de `placeDecor`, dans l'ordre fixé par la spec §11 point 7.
- Les ajouts d'état (fissures, éboulis, camps, butin, os, eau en paliers) sont des objets placés ou des couches de rendu.
- Les torches murales et les barricades sont des marques hors placeur.

**Tech Stack :** TypeScript strict, Vitest, aucune dépendance ajoutée.

**Spec :** `docs/superpowers/specs/2026-12-14-etats-lieux-design.md` (§11 tranche les points techniques).

## Global Constraints

- Aucune dépendance ajoutée ; `src/core`, `src/gen`, `src/decor`, `src/render`, `src/export/pages.ts` sans DOM.
- Le tracé du plan ne change jamais : `generate()` est inchangé. Les empreintes de `tests/regression.test.ts` liées à la génération ne bougent pas.
- Le rendu **sans thème + En activité + Décor coché** reste identique octet pour octet. Les autres empreintes de rendu peuvent changer : chaque mise à jour est listée dans le rapport de la tâche.
- Lien de partage :
  - `et=ruined|webs|flooded|occupied` ; `active` est omis ;
  - `dec=0` quand le décor est décoché ;
  - `et=bare` donne `active` + `dec=0` ;
  - `et=classic` ou une valeur inconnue donnent `active`.
- Les nouveaux effets tirent sur `new Rng(seed).fork('decor').fork('state').fork('<effet>')`. La ruine, les gravats et les toiles gardent leurs flux.
- Invariants du décor : au plus 50 % des cases libres occupées, abords des ouvertures et passage entre elles libres, numéro jamais couvert. Les fissures et l'eau sont sous les objets.
- Nombres du SVG à 2 décimales au plus ; libellés français via `t()`.
- Ne jamais toucher au Vite de l'utilisateur (port 5173), jamais `pkill` ; captures Chromium sous `~/snap/chromium/common/`.

## Review Focus

1. **Lien de partage :** un ancien lien `et=bare` / `et=classic` / `th=temple` s'ouvre sans erreur, avec le bon état et le bon décor. Test aller-retour du lien (tâche 1).
2. **Petites salles :** une salle qui a de la place n'est jamais vide dans aucun état, y compris À l'abandon et Occupé. Balayage de seeds × 11 thèmes × 5 états (tâche 2, complété en 3).
3. **Ouvertures :** aucun ajout d'état (camp, butin, éboulis, os, débris flottants) ne bouche une ouverture ni le passage entre deux ouvertures ; l'éboulis laisse un passage. Balayage (tâches 3 et 4).
4. **Fissures :** chacune tient dans une case et n'est jamais sur le numéro. Test (tâche 3).
5. **Pages « une salle par page » :** torches, barricades, fissures et eau d'état suivent leur salle ; rien d'une salle voisine n'y apparaît. Test (tâche 4).

---

### Task 1 : Noms, réglages et lien de partage

**Files :** `src/decor/ids.ts`, `src/render/options.ts`, `src/i18n/fr.ts`, `src/ui/panel.ts`, `src/render/parts/decor.ts` (bascule `decor`), `tests/render-options.test.ts`, `tests/panel-logic.test.ts`, `tests/regression.test.ts` (si une empreinte bouge : seulement celles à thème).

**Interfaces :**
- Produces :
  - `StateId = 'active' | 'ruined' | 'webs' | 'flooded' | 'occupied'`, avec `STATE_IDS` dans cet ordre ;
  - `RenderOptions.decor: boolean` (défaut `true`) ;
  - `DEFAULT_RENDER.state = 'active'`.
- À ce stade, `flooded` et `occupied` se comportent comme `active`. Leurs effets viennent aux tâches 3 et 4.

- [ ] **Step 1 : tests du lien** (`tests/render-options.test.ts`)
  - `renderFromQuery('et=bare')` donne `{ state: 'active', decor: false }`.
  - `et=classic` donne `active`, et `et=xyz` donne `active`.
  - `renderToQuery` des valeurs par défaut ne contient ni `et=` ni `dec=`.
  - `{ state: 'flooded', decor: false }` donne `et=flooded` et `dec=0`, et survit à l'aller-retour.
- [ ] **Step 2 : les tests échouent.**
- [ ] **Step 3 : implémenter les identifiants, la lecture et l'écriture du lien.**
- [ ] **Step 4 : `decorLayout`.**
  - `decor === false` : aucun objet, aucune toile, aucun effet d'état.
  - L'eau propre au lieu est gardée (égouts, caverne, elfes : spec §11 point 3).
  - `state === 'active'` sans thème donne le rendu actuel de `classic` sans thème, soit aucun objet.
- [ ] **Step 5 : libellés.**
  - Lieux : Temple, Mine, Égouts, Demeure elfique, dans `option.theme.*` et `theme.*`.
  - `function.mine.collapsed-shaft` : « Puits de mine ». Revoir les 11 thèmes et lister dans le rapport toute autre fonction renommée.
  - `label.style` : « Dessin ».
  - États : En activité, À l'abandon, Envahi par les araignées, Inondé, Occupé par des monstres.
  - Case : « Décor ».
- [ ] **Step 6 : panneau.** Le menu État a les 5 états. Une case « Décor » est placée sous le menu État ; elle est lue, écrite et reprise dans `sync`. Ajouter un test dans `panel-logic` si la logique est pure.
- [ ] **Step 7 : vérifier.** `npx vitest run` et `npx tsc --noEmit` sont verts. Le rendu sans thème + En activité est inchangé (empreintes existantes).
- [ ] **Step 8 : commit.**

### Task 2 : Étiquettes, pipeline des effets, En activité et retraits

**Files :**
- Create `src/decor/tags.ts` et `src/decor/stateEffects.ts`.
- Modify `src/decor/place.ts`, `src/decor/states.ts`, `src/render/parts/decor.ts`, `src/render/decor/symbols.ts`.
- Tests : `tests/decor-state.test.ts` (nouveau) et `tests/regression.test.ts`.

**Interfaces :**
- Produces :
  - `PROP_TAG: Record<PropId, 'stock' | 'furniture' | 'light' | 'other'>`, qui couvre tous les identifiants de `PROP_FOOTPRINT` ;
  - `applyStateEffects(...)` : étapes 2, 3, 5 et 6 de la spec §11 point 7 ;
  - `placeDecor` reçoit l'état et applique le ×1,5 sur les fourchettes des objets « stock ».
- `PlacedProp` gagne `lit?: boolean` pour l'éclairage allumé ou éteint.
- Nouveaux objets : `ore-full` et `ore-remnant` (et `<stock>-full` / `-remnant` pour les autres stocks qui ont un symbole), avec leurs empreintes.

- [ ] **Step 1 : tests** (`tests/decor-state.test.ts`).
  - Tout objet de `PROP_FOOTPRINT` a une étiquette.
  - En activité, le nombre d'objets « stock » d'un dépôt de minerai est au moins celui de l'ancien `classic` pour la même seed.
  - À l'abandon, le nombre d'objets non « other » vaut environ 60 % (±15 %) sur un balayage.
  - Les objets « other » ne sont jamais retirés.
  - L'éclairage est `lit` en activité et en état Occupé, et non `lit` ailleurs.
  - Balayage de 30 seeds × 11 thèmes × 5 états : densité ≤ 50 %, abords des ouvertures libres, numéro libre, aucune salle vide si elle a de la place.
- [ ] **Step 2 : les tests échouent.**
- [ ] **Step 3 : implémenter.**
  - Ordre de la spec §11 point 7.
  - Valeurs de départ de la spec §7 : gardés 60 % (abandon), 70 % (araignées et inondé), 100 % (activité et occupé).
  - Renversés ou cassés : 60 % (abandon), 45 % (araignées), 50 % (occupé, après « repoussés contre les murs », qui revient à reposer le mobilier en règle `wall`).
  - Stocks : `-full` en activité ; `-remnant` ou retrait à l'abandon, en araignées et en inondé ; retrait en occupé (le butin vient à la tâche 3).
- [ ] **Step 4 : symboles.** Dessiner `ore-full`, `ore-remnant` et les autres variantes de stock, ainsi que l'éclairage éteint (le même symbole sans `flame()`), dans les 4 styles de dessin.
- [ ] **Step 5 : vérifier**, puis mettre à jour les empreintes de rendu à thème et les lister. Les empreintes sans thème + En activité ne bougent pas.
- [ ] **Step 6 : commit.**

### Task 3 : Ajouts d'état — fissures, éboulis, os, camps, butin, torches, barricades, rails

**Files :**
- `src/decor/stateEffects.ts`
- un nouveau `src/decor/marks.ts` pour les torches et les barricades
- `src/render/parts/decor.ts`
- `src/render/decor/symbols.ts`
- `tests/decor-state.test.ts`

**Interfaces :**
- Produces :
  - `cracks: { x: number; y: number; d: string }[]` : chaque fissure est contenue dans sa case ;
  - `rockfall` : les cases d'un couloir, avec un passage laissé ;
  - `marks: { kind: 'torch' | 'barricade'; roomId?: number; doorId?: number; at: Point; dir: Dir }[]`.
- Nouveaux objets placés : `loot`, `bones`, `campfire`, `fur-bedroll`.

- [ ] **Step 1 : tests.**
  - **Fissures (À l'abandon) :**
    - environ une pour 6 cases libres ;
    - chaque tracé est dans sa case ;
    - jamais sur la case du numéro.
  - **Éboulis :**
    - un seul par plan, dans un couloir d'au moins 4 cases ;
    - au plus 3 cases ;
    - le couloir reste traversable, donc tout reste accessible.
  - **Occupé :**
    - un camp (`campfire` entouré de `fur-bedroll`) pour environ 8 salles, dans les plus grandes salles ;
    - des `loot` remplacent les stocks retirés ;
    - deux portes portent une marque `barricade` ;
    - les ouvertures restent libres.
  - **Araignées :** des `bones` apparaissent dans les salles envahies.
  - **En activité :**
    - des marques `torch` sont posées sur les murs des salles et des couloirs ;
    - dans le thème Mine, des wagonnets sont orientés sur de courts rails.
- [ ] **Step 2 : les tests échouent.**
- [ ] **Step 3 : implémenter** selon la spec §7.
- [ ] **Step 4 : symboles, dans les 4 styles de dessin.** Fissure, `loot`, `bones`, `campfire`, `fur-bedroll`, torche murale, planches de barricade, rails, et les variantes cassées manquantes. Les torches et les barricades doivent se lire au plan entier (spec §8).
- [ ] **Step 5 : vérifier, mettre à jour et lister les empreintes, commit.**

### Task 4 : Inondé — eau en paliers

**Files :** `src/decor/water.ts` (ou un nouveau `src/decor/flood.ts`), le rendu de l'eau (`src/render/parts/decor.ts` ou `src/render/decor/*`), `src/render/decor/symbols.ts`, `tests/decor-state.test.ts`, `tests/render-decor.test.ts`.

**Interfaces :**
- Produces : `floodLevels(level, seed): Map<number, 0 | 1 | 2 | 3>`, le palier de chaque salle et de chaque couloir selon la distance de marche depuis l'entrée. 0 = sec, 1 = flaques, 2 = eau peu profonde, 3 = noyé.
- Le placement l'ignore (spec §11 point 4).

- [ ] **Step 1 : tests.**
  - Les paliers croissent avec la distance.
  - L'entrée est au palier 0 ou 1.
  - Les salles les plus éloignées sont au palier 3.
  - Les objets en palier 2 portent `submerged: 'half'`, ceux en palier 3 `submerged: 'full'`.
  - Les débris flottants sont seulement en palier 3, hors des ouvertures.
  - **Pages par salle :** l'eau, les fissures, les torches et les barricades d'une autre salle n'apparaissent pas.
- [ ] **Step 2 : les tests échouent.**
- [ ] **Step 3 : implémenter.**
  - Trois opacités de l'aspect existant de l'eau.
  - Contours lissés le long des murs, sans escalier.
  - Flaques aux bords arrondis.
  - Ligne de flottaison sur les objets à demi immergés, objets pâlis en palier 3.
  - Dans les égouts, l'eau propre au lieu n'est pas doublée.
- [ ] **Step 4 : symbole des débris flottants** dans les 4 styles de dessin.
- [ ] **Step 5 : vérifier, mettre à jour et lister les empreintes, commit.**

**⏸ Point d'arrêt (spec §9)** : captures pour l'utilisateur :
- la même mine dans les 5 états, avec un plan entier et un zoom d'environ 5 mm par case ;
- un autre thème dans 2 ou 3 états ;
- les 4 styles de dessin pour un état.

### Task 5 : Vérification dans le navigateur

**Files :** aucun fichier de code attendu ; seulement des corrections si la vérification trouve un défaut.

- [ ] **Step 1 : vérifier** sur un Vite à part (port 5199, `--strictPort`), arrêté par son PID.
  - Le menu Dessin.
  - Les 5 états.
  - La case Décor.
  - Les liens anciens `et=bare` et `th=temple`.
  - Les retouches (menu de fonction, portes, piliers).
  - Les exports PDF (Plan MJ et une salle par page) et PNG, dans chaque état.
- [ ] **Step 2 : captures** `apercus-prototype/etats-ui-*.png`. Rapport, puis commit des éventuelles corrections.
