# Refonte de l'interface — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** réorganiser le panneau autour du nombre de salles, de l'ambiance et du bouton « Autre tirage ». Le reste est rangé dans des volets, et le lieu applique une forme de plan par défaut.

**Architecture :**
- Trois modules purs et testés :
  - `placePresets.ts` : forme de plan par défaut de chaque lieu ;
  - `history.ts` : pile des tirages ;
  - `panelVisibility` : ce qui est masqué selon le mode.
- `panel.ts` est réorganisé (bloc du haut et volets `<details>`), et `main.ts` branche l'historique.
- Pas de dépendance. Le générateur, le rendu, les exports et le format du lien ne changent pas.

**Tech Stack :** TypeScript strict, Vite, Vitest. Pas de jsdom : le DOM est vérifié dans le navigateur (tâche 4).

**Spec :** `docs/superpowers/specs/2026-12-15-refonte-ui-design.md`

## Global Constraints

- Aucune nouvelle dépendance. Aucun changement dans `src/core`, `src/gen`, `src/decor`, `src/render` ni `src/export`, sauf `src/ui/app.ts` (§6). Le format du lien est inchangé, et un même lien donne le même SVG et les mêmes exports.
- Tous les textes visibles passent par `t()` (`src/i18n/fr.ts`).
- Noms fixés par la spec :
  - `PLACE_PLAN_PRESETS` dans `src/ui/placePresets.ts` ;
  - `src/ui/history.ts`, avec `pushDraw`, `popDraw` et un plafond de 20 ;
  - `panelVisibility` ;
  - la clé `localStorage` `dg.panels`.
- La forme du lieu est appliquée seulement quand l'utilisateur change le menu Lieu. Elle n'est jamais appliquée à l'ouverture d'un lien.
- Le serveur Vite de l'utilisateur, sur le port 5173, n'est jamais touché. Tout serveur de vérification tourne sur le port 5199 avec `--strictPort` et est arrêté par son PID.
- Les commits sont en français et se terminent par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Ancien lien avec un lieu à forme par défaut**, par exemple `th=temple&shapes=rect&sym=0` : il s'ouvre avec Rectangulaires, non symétrique. Aucune forme n'est appliquée. Test dans la tâche 2 (contrôle navigateur en tâche 4).
2. **◀ après un changement de seed :** il restaure aussi les retouches du tirage précédent (portes et fonctions). Test dans la tâche 1, sur `computeView` avec l'option `fresh`.
3. **`localStorage` indisponible ou contenu illisible :** les volets restent fermés, sans exception. Tâche 2.
4. **Passer d'un lieu en grottes à un lieu taillé :** la case Symétrique réapparaît et reprend la valeur de la forme par défaut. Test sur `applyPlacePreset` en tâche 1.
5. **Seed vide via « modifier » :** une seed aléatoire est tirée comme aujourd'hui, sans générer de plan à seed vide.

---

### Task 1 : modules purs (formes par défaut, historique, visibilité, vue « fraîche »)

**Files :**
- Create: `src/ui/placePresets.ts`, `src/ui/history.ts`
- Modify: `src/ui/panel.ts` (ajout de `panelVisibility`, à côté de `lockedInShapes`), `src/ui/app.ts`
- Test: `tests/ui-presets.test.ts`, `tests/ui-history.test.ts`, `tests/panel-logic.test.ts`, `tests/app.test.ts`

**Interfaces :**
- Produces:
  - `PLACE_PLAN_PRESETS: Record<ThemeId, PlanPreset>`, avec `type PlanPreset = Pick<GenerationParams, 'roomShapes' | 'symmetric' | 'footprint' | 'roundRooms' | 'bigRooms' | 'bigRoomSize' | 'connectionPreference'>`.
  - `applyPlacePreset(params: GenerationParams, theme: ThemeId | 'none'): GenerationParams` : `'none'` renvoie `params` inchangé ; sinon `{ ...params, ...PLACE_PLAN_PRESETS[theme] }`.
  - `history.ts` :
    - `type DrawHistory = readonly string[]` ;
    - `pushDraw(h: DrawHistory, query: string): DrawHistory` : le plus récent est à la fin, et au-delà de 20 entrées on retire la plus ancienne ;
    - `popDraw(h: DrawHistory): { history: DrawHistory; query: string } | null` (`null` si `h` est vide).
  - `panelVisibility(p: GenerationParams): Record<PanelFieldId, boolean>` (`true` = visible), avec `type PanelFieldId = 'symmetric' | 'footprint' | 'environment' | 'zoneBounds' | 'connection' | 'corridors' | 'round' | 'big' | 'passage'`.
  - `computeView(query, fallbackSeed, opts?: { fresh?: boolean })` : avec `fresh: true`, `lastPlanKey` et `lastTheme` sont remis à `null` avant le calcul, ce qui garde les retouches de la requête.

- [ ] **Step 1 : tests qui échouent**
  - `tests/ui-presets.test.ts` :
    - les 11 `THEME_IDS` ont chacun une forme par défaut ;
    - valeurs exactes de la spec §5, par exemple temple : `{ roomShapes: 'varied', symmetric: true, footprint: 't', roundRooms: 'auto', bigRooms: 0, bigRoomSize: 'large', connectionPreference: 'corridor' }`, dragon : `{ roomShapes: 'caves', bigRooms: 1, bigRoomSize: 'xlarge', symmetric: false, … }`, wizard : `roundRooms: 3`, crypt : `footprint: 'cross'` ;
    - `applyPlacePreset(p, 'none')` renvoie `p` ;
    - `applyPlacePreset` ne touche ni `seed`, ni `roomCount`, ni `entrance`, ni `loopRate`, ni `corridorCount`, ni `doorMix`, ni `passageDoors` ;
    - `applyPlacePreset(cavesParams, 'castle').symmetric === true` (Review Focus 4).
  - `tests/ui-history.test.ts` :
    - empiler 25 requêtes garde les 20 dernières ;
    - `popDraw([])` renvoie `null` ;
    - `popDraw(pushDraw(pushDraw([], 'a'), 'b'))` renvoie `{ query: 'b', history: ['a'] }`.
  - `tests/panel-logic.test.ts`, avec `panelVisibility` :
    - rect non symétrique : footprint, environment et zoneBounds masqués ; connection, corridors, round, big et passage visibles ;
    - rect symétrique : footprint et environment visibles ; connection, corridors, round, big et passage masqués ;
    - caves : symmetric, footprint, environment, connection, corridors et round masqués ; zoneBounds visible ;
    - mixed : round visible, symmetric masqué, zoneBounds visible.

    Les règles reprennent celles de `lockedInShapes` (masqué = verrouillé), plus footprint et environment visibles seulement si `symmetric && !CAVE_MODES`, et zoneBounds visible seulement en `CAVE_MODES`.
  - `tests/app.test.ts` :
    - ouvrir une requête A avec une retouche de porte, puis une requête B d'une autre seed ;
    - puis `computeView(A, …, { fresh: true })` : `retouches` contient encore la porte de A ;
    - sans `fresh`, elle est vidée (Review Focus 2).
- [ ] **Step 2 :** `npx vitest run tests/ui-presets.test.ts tests/ui-history.test.ts tests/panel-logic.test.ts tests/app.test.ts`. Résultat attendu : échec, car les modules ou exports n'existent pas encore.
- [ ] **Step 3 : implémenter.** `panelVisibility` s'appuie sur `lockedInShapes`.
- [ ] **Step 4 :** `npx tsc --noEmit && npx vitest run`. Tout doit passer.
- [ ] **Step 5 : commit** « Interface : formes par défaut des lieux, historique des tirages et visibilité des réglages ».

### Task 2 : panneau réorganisé et historique branché

**Files :**
- Modify: `src/ui/panel.ts`, `src/ui/exportPanel.ts` (seulement l'élément racine où il se monte), `src/main.ts`, `src/i18n/fr.ts`, `src/style.css`
- Test: `tests/i18n.test.ts` (si elle vérifie les clés), sinon aucun nouveau test unitaire : le DOM est vérifié en tâche 4.

**Interfaces :**
- Consumes: tâche 1 (`applyPlacePreset`, `panelVisibility`, `pushDraw`, `popDraw`, `computeView(…, { fresh })`).
- Produces: `mountPanel(root, initial, onChange, hooks: { onReroll(): void; onBack(): void })`, qui renvoie en plus `setBackEnabled(on: boolean): void` et `exportRoot: HTMLElement` (le corps du volet Export, passé à `mountExportPanel`).

- [ ] **Step 1 : bloc du haut** (spec §6), dans un conteneur `.top`, dans l'ordre :
  1. le nombre de salles (curseur et champ actuels) ;
  2. le Lieu (menu `theme`, libellé `label.theme` = « Lieu ») ;
  3. la case Symétrique ;
  4. l'État ;
  5. le Dessin ;
  6. les boutons `button.reroll` = « ⟲ Autre tirage » et `button.back` = « ◀ », avec `title` = `button.backTitle` = « Tirage précédent » ;
  7. la ligne de seed : « Seed : <b>valeur</b> » et un bouton-lien `button.editSeed` = « modifier », qui affiche le champ texte actuel (comportement `resolveSeed` inchangé).

  Le bouton `button.randomSeed` et sa clé sont supprimés.
- [ ] **Step 2 : changement de lieu.** Sur `change` du menu Lieu : `params = applyPlacePreset(read(), theme)`, contrôles du plan resynchronisés, puis `emit`. Rien n'est appliqué à l'initialisation ni dans `set()` (Review Focus 1).
- [ ] **Step 3 : volets** `<details>` « Plan », « Portes », « Export » (clés `section.plan`, `section.doors`, `section.export`), dans l'ordre et avec le contenu de la spec §7.
  - L'état ouvert est lu dans `localStorage['dg.panels']` (JSON `{ plan?: boolean, doors?: boolean, export?: boolean }`) et écrit sur `toggle`.
  - Toute exception de lecture, d'écriture ou de parsing est ignorée, et les volets restent alors fermés (Review Focus 3).
- [ ] **Step 4 : masqué plutôt que grisé.** Après chaque synchronisation, chaque `field` de `PanelFieldId` reçoit `hidden = !panelVisibility(p)[id]`. Les champs dépendant d'un « Auto » gardent leur `disabled` actuel (spec §8).
- [ ] **Step 5 : `main.ts`.**
  - `onReroll` : `history = pushDraw(history, current.query)`, nouvelle seed `randomSeed()`, puis vue recalculée.
  - `onBack` : `popDraw`, puis `show(tryComputeView(query, randomSeed, { fresh: true }))` et `panel.set(...)` avec les réglages restaurés.
  - `setBackEnabled(history.length > 0)` après chaque changement.
  - L'export se monte dans `exportRoot`.
- [ ] **Step 6 :** `npx tsc --noEmit && npx vitest run`. Tout doit passer, et les tests de rendu et d'export ne changent pas.
- [ ] **Step 7 : commit** « Interface : bloc du haut, volets repliables et historique des tirages ».

### Task 3 : bulle d'aide et mise en forme

**Files :**
- Modify: `index.html`, `src/main.ts`, `src/style.css`, `src/i18n/fr.ts`

- [ ] **Step 1 : bulle d'aide.** `#preview-help` devient un encadré masqué par défaut, ouvert ou fermé par un bouton rond « ? » (`button.help`, `title` = « Aide »), placé en bas à droite de `.preview-area`.
  - Échap ou un clic hors de l'encadré le ferme.
  - Le texte reste `help.preview`.
- [ ] **Step 2 : style.**
  - Le bloc `.top` a un fond légèrement teinté et une bordure arrondie.
  - « Autre tirage » est le bouton principal, coloré, sur toute la largeur moins ◀.
  - La ligne de seed est en petit.
  - Les `summary` des volets sont en gras, avec un triangle.

  Prendre la maquette `apercus-prototype/ui-maquette-volets-fermes.png` comme référence. La mise en page sous 800 px reste en colonne.
- [ ] **Step 3 :** `npx tsc --noEmit && npx vitest run`. Tout doit passer.
- [ ] **Step 4 : commit** « Interface : bulle d'aide et mise en forme du panneau ».

### Task 4 : vérification dans le navigateur

**Files :** aucun fichier attendu, seulement des corrections si un défaut est trouvé, avec un test quand c'est possible.

- [ ] **Step 1 : vérifier** sur un Vite à part (port 5199, `--strictPort`, arrêté par son PID) :
  - le bloc du haut complet ;
  - le changement de lieu qui applique la forme : Temple → varied, symétrique, en T ; Caverne → cavern, et Symétrique masquée ;
  - l'ouverture de `?seed=x&th=temple&shapes=rect&sym=0`, qui reste en Rectangulaires non symétrique ;
  - « Autre tirage » trois fois, puis ◀ trois fois : on retrouve chaque vue. Une porte retouchée avant un « Autre tirage » est retrouvée après ◀. ◀ est désactivé à la fin ;
  - les volets ouverts sont mémorisés après rechargement ;
  - les champs masqués selon le mode (rect, rect symétrique, caves, mixed) ;
  - la bulle « ? », qu'on ouvre, puis qu'on ferme avec Échap ;
  - la mise en page à 600 px de large ;
  - un export PDF et un export PNG qui fonctionnent depuis le volet Export.
- [ ] **Step 2 : captures** `apercus-prototype/ui-*.png`. Rapport, puis commit des éventuelles corrections.
