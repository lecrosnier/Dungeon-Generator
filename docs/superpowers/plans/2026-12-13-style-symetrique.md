# Style symétrique — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une option « Plan symétrique » qui génère des bâtiments (emprise découpée en pièces, moitié reflétée, galeries, vides), sans rien changer aux plans existants.

**Architecture :** un nouveau générateur `src/gen/building/` produit un `Draft` (comme la croissance et les grottes), finalisé par `finalize()` puis `finish()` dans `src/gen/generate.ts`. Les galeries sont des salles (`Room.gallery`). Les vides non-salles vont dans `Level.features`. Le rendu dessine les features ; le décor ignore les galeries.

**Tech Stack :** TypeScript strict, Vitest, aucune dépendance ajoutée.

**Spec :** `docs/superpowers/specs/2026-12-13-style-symetrique-design.md`

## Global Constraints

- Aucune dépendance ajoutée ; `src/core`, `src/gen`, `src/decor`, `src/render`, `src/export/pages.ts` sans DOM.
- **Plans non symétriques inchangés** : `generate()` donne le même `Dungeon` pour `symmetric: false` ; les empreintes de `tests/regression.test.ts` et du gel des thèmes ne bougent pas. `GENERATOR_VERSION` inchangé. Le générateur de bâtiment tire sur `root.fork('building')` uniquement.
- URL : `sym=1` (omis si faux), `emp=rect|t|croix|u` (omis si `auto`) ; valeur inconnue ⇒ défaut.
- `symmetric` est ignoré (traité comme faux) en `caves`, `cavern`, `mixed`.
- Nombres du SVG à 2 décimales au plus ; libellés français via `t()`.
- Ne jamais toucher au Vite de l'utilisateur (port 5173), jamais `pkill` ; captures Chromium sous `~/snap/chromium/common/`.

## Review Focus

1. Un plan symétrique doit passer `checkInvariants` (cases non partagées, portes sur murs, accessibilité) : test sur un balayage de seeds × emprises × modes (tâche 2, puis 3 et 4).
2. Le reflet ne doit jamais faire chevaucher une pièce et son miroir près de l'axe : test de non-chevauchement dans le balayage (tâche 2).
3. Petites pièces à porte unique sauf traversantes, même après les boucles : test (tâche 3).
4. Thème appliqué à un bâtiment : les galeries n'ont ni fonction ni décor de recette, la légende les nomme « Galerie » (tâche 5).
5. Rotation vers les 4 bords : portes et features tournées avec le plan, entrée sur le bon bord (tâche 4).

---

### Task 1 : Paramètres, URL, modèle

**Files :** Modify `src/core/model.ts`, `src/core/params.ts`, `src/gen/generate.ts` (aiguillage seulement), `tests/params.test.ts` (ou équivalent).

**Interfaces — Produces :**
- `GenerationParams.symmetric: boolean` (défaut `false`), `GenerationParams.footprint: 'auto' | 'rect' | 't' | 'cross' | 'u'` (défaut `'auto'`).
- `Room.gallery?: true` ; `Level.features?: { kind: 'stairwell' | 'solid'; rect: Rect }[]`.
- `normalizeParams` : `symmetric` vrai seulement si `roomShapes` ∈ {`rect`, `varied`}.
- `paramsToQuery` / `paramsFromQuery` : `sym`, `emp` (voir Global Constraints).

- [ ] **Step 1 :** tests : défauts ; aller-retour URL ; `sym=1&shapes=caves` ⇒ `symmetric: false` ; `emp=foo` ⇒ `auto` ; `generate()` avec `symmetric: false` identique (empreinte `hashDungeon` d'un plan existant inchangée).
- [ ] **Step 2 :** → FAIL. **Step 3 :** implémenter (l'aiguillage `symmetric` dans `generate()` peut lever « non implémenté » jusqu'à la tâche 2). **Step 4 :** suite, `tsc`. **Step 5 :** commit.

### Task 2 : Générateur de bâtiment — emprise, découpe, reflet, galeries

**Files :** Create `src/gen/building/{footprint,cut,build}.ts`, `tests/building.test.ts`. Modify `src/gen/generate.ts`, `src/gen/layout.ts` (`Draft.features?`), `src/gen/finalize.ts` (recopie `gallery` et `features`).

**Interfaces — Produces :**
- `export type Band = { h: number; hw: number }` ; `export function pickFootprint(rng, kind, roomCount): Band[]` (spec §5.1, dimensionnée pour approcher `roomCount`, galeries non comptées, pièces secrètes comptées).
- `export function growBuilding(rng: Rng, params: GenerationParams, imposed?: { bands: Band[]; stairwells?: Rect[] }): Draft` — repère canonique (axe nord-sud, entrée au sud), salle d'entrée = galerie d'axe (clé 0), grande salle du fond `big`, galeries `gallery`, murs d'une case.
- Dans `generate()` : si `params.symmetric`, quelques tentatives (taille ajustée) puis `finish()` ; avertissement `rooms-short` existant si besoin.

Dans cette tâche, les portes peuvent suivre une règle simple (une par nouvelle pièce, arbre depuis la galerie d'entrée) ; les règles fines sont la tâche 3.

- [ ] **Step 1 : tests** (balayage ≥ 60 plans : 4 emprises × 15 seeds × `rect`) :
  - symétrie : toute salle hors axe a son miroir (forme reflétée) ; toute salle sur l'axe est symétrique ;
  - pas d'espace perdu : toute case intérieure de l'emprise est salle, mur ou vide déclaré ;
  - aucune case partagée ; accessibilité depuis l'entrée ; `checkInvariants` sans erreur ;
  - nombre de salles (galeries exclues) à 3 près de `roomCount`, ou `rooms-short` ;
  - emprise imposée respectée ; cage d'escalier imposée conservée.
- [ ] **Step 2 :** → FAIL. **Step 3 :** implémenter (le prototype `/tmp/claude-1000/s/938744306698/scratchpad/sym/proto.ts` est une référence, pas un modèle de structure). **Step 4 :** suite, `tsc`. **Step 5 :** commit.

### Task 3 : Portes et vides

**Files :** Modify `src/gen/building/*`, `src/gen/doorKinds.ts` (porte secrète imposée), `tests/building.test.ts`.

**Interfaces — Produces :** règles de la spec §5.3 et §5.4 ; `Draft.features` rempli (`stairwell`, `solid`) ; la porte d'une pièce secrète marquée pour rester `secret` à travers `assignDoorKinds` (ex. `DraftDoor.forced?: 'secret'` recopié en `Door` ; à choisir, sans changer les plans non symétriques).

- [ ] **Step 1 : tests :**
  - petites pièces (< 16 cases) : une seule porte sauf traversantes (salle dont le retrait déconnecte d'autres salles) ;
  - boucles selon `loopRate`, jamais sur petite pièce ni vide ; deux portes à 3 cases au moins (sauf paire sur l'axe) ; aucune porte contre un croisement de murs ;
  - vides : 0 à 3, en paires symétriques ou sur l'axe, jamais traversants ; pièce secrète à porte unique `secret` même avec `doorMix.secret = 0` ; features hors de toute salle ;
  - porte d'entrée extérieure sur l'axe dans le mur d'entrée.
- [ ] **Step 2–5 :** FAIL, implémenter, suite + `tsc`, commit.

### Task 4 : Orientation, emprise en U, mode Variées

**Files :** Modify `src/gen/building/*`, `tests/invariants.ts` (cas symétrique de l'entrée `center`/`edge-any`), `tests/building.test.ts`.

**Interfaces — Produces :**
- rotation du plan canonique vers `edge-n`/`edge-e`/`edge-w` (spec §5.5) ; `center` et `edge-any` ⇒ bord tiré ; salles, portes, features et bornes tournées ;
- emprise en U (spec §5.1, galerie d'axe murée à travers la cour) ;
- `varied` : grande salle ou pièce d'axe carrée assez grande ⇒ `round` (7 ou 9) ou `octagon`.

- [ ] **Step 1 : tests :** les 4 bords d'entrée (entrée sur le bon bord, symétrie conservée par rapport à l'axe tourné) ; U : cour non bâtie, galerie murée, entrée dans le mur extérieur ; `varied` : au moins une rotonde ou un octogone sur l'axe dans une part notable du balayage, toujours symétrique ; balayage `checkInvariants` sur `rect` et `varied`, 4 emprises, 4 bords.
- [ ] **Step 2–5 :** FAIL, implémenter, suite + `tsc`, commit.

### Task 5 : Rendu des vides, décor, noms ; point d'arrêt

**Files :** Create `src/render/parts/features.ts`. Modify `src/render/svg.ts`, `src/decor/assign.ts`, `src/decor/names.ts`, `src/export/legend.ts`, `src/i18n/fr.ts`, tests de rendu et de décor.

**Interfaces — Produces :**
- `featuresSvg(level, palette, style, floorFilter?)` : cage d'escalier (rectangle au papier, marches, flèche) et massif plein (bloc d'encre ; Plan bleu : trait clair hachuré), dans les 4 styles, dessinés après le sol et avant les murs ;
- `assignFunctions` ignore les salles `gallery` (aucune fonction, aucun décor de recette) ; `roomNames` renvoie « Galerie » (clé `room.gallery`) pour elles ; légende et titres de pages en conséquence ; les états (débris, gravats, toiles) s'appliquent aux galeries comme aux couloirs.

- [ ] **Step 1 : tests :** features dessinées (une par feature, dans le cadre, ≤ 2 décimales) ; plan non symétrique : SVG identique ; galeries sans décor de recette et nommées « Galerie » ; grande salle attirant G/F.
- [ ] **Step 2–4 :** FAIL, implémenter, suite + `tsc`.
- [ ] **Step 5 : images du point d'arrêt** (script hors dépôt) : les 4 emprises en `rect` et en `varied`, encre tissée et Sobre, sans thème et en thèmes `castle` et `temple` → `apercus-prototype/symetrique-<emprise>-<mode>-<style|thème>.png`. Les regarder et corriger ce qui cloche.
- [ ] **Step 6 :** commit.

**⏸ Point d'arrêt :** images montrées à l'utilisateur avant la tâche 6.

### Task 6 : Panneau et vérification navigateur

**Files :** Modify `src/ui/panel.ts`, `src/i18n/fr.ts`, `src/style.css`, `tests/panel-logic.test.ts`.

**Interfaces — Produces :** case « Plan symétrique » et menu « Emprise » (Auto, Rectangle, En T, En croix, En U) dans « Formes des salles » ; menu grisé si la case est décochée ; case grisée en Grottes, Caverne, Mixte ; en mode symétrique, grisés : Connexion préférée, Nombre de couloirs, Salles rondes, Grandes salles, Portes de passage.

- [ ] **Step 1 : tests** de la logique du panneau (lecture/écriture, grisage).
- [ ] **Step 2–4 :** FAIL, implémenter, suite + `tsc`.
- [ ] **Step 5 : navigateur** (Vite séparé port 5199, `--bypass-lock`, arrêté par PID ; Chromium par DevTools) : cocher la case, changer d'emprise, de bord d'entrée, de mode ; vérifier grisages, URL, retouches (piliers, portes, menu de fonction) et exports (PDF Plan MJ avec légende « Galerie », une salle par page, PNG). Captures `apercus-prototype/symetrique-ui-*.png`.
- [ ] **Step 6 :** commit.
