# Étape 2 — Rendu encré, grille, formats et exports : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** remplacer l'aperçu sobre par un moteur de rendu SVG à quatre styles (dont deux styles encrés validés par prototype), avec grille et roche grisée en option, et ajouter les exports PDF (plan MJ, grand format en tuiles, une salle par page), PNG et SVG.

**Architecture :** une passe de géométrie commune (`Level` → contours, distances, poches) alimente des styles interchangeables qui produisent des calques SVG ; `renderLevel` assemble un SVG pur (sans DOM) cadré sur le donjon. Les exports recadrent ce SVG (`viewBox`) page par page ; la pagination est un module pur ; le PDF passe par jsPDF + svg2pdf.js (vectoriel), le PNG par un canvas.

**Tech Stack :** existant (Vite, TypeScript strict, Vitest, Node 22 via nvm) + `jspdf`, `svg2pdf.js`. Police OFL réduite aux chiffres via `pyftsubset` (installé sur la machine).

**Spec :** `docs/superpowers/specs/2026-12-08-etape2-rendu-exports-design.md` — à lire avant chaque tâche. **Référence visuelle et numérique des styles encrés :** `docs/superpowers/specs/etape2-references/prototype-encre.ts` et les images `.jpg` du même dossier.

## Global Constraints

- Dépendances ajoutées : `jspdf`, `svg2pdf.js` uniquement.
- `src/core`, `src/gen`, `src/render`, `src/export/pages.ts` : aucun accès au DOM ; `src/render` ne modifie jamais le flux aléatoire de génération (le rendu utilise `new Rng(seed).fork('render')` et des générateurs dérivés par élément).
- Même `(level, seed, options)` ⇒ SVG identique octet pour octet. Nombres écrits avec au plus 2 décimales.
- Géométrie de rendu en cases (1 case = 1 unité SVG) ; mm/px seulement à l'export.
- Tout texte visible via `t()` ; identifiants en anglais, textes en français.
- Valeurs fixées par la spec (§5–6) : murs 0,30 (encrés) / 0,15 (Sobre) ; Encre chaotique et Encre tissée selon le prototype ; remplissage tissé : distance 2, poches ≤ 6 ; roche grisée `#c9c9c9`, disque r = 0,85 par case ; porte : montants 0,17 × 0,72, battant 0,68 × 0,52 trait 0,08, ligne médiane 0,045 ; cartouche trait 0,08 ; marge papier 6 mm, bande de pied 4 mm ; A4 210×297, A3 297×420, Letter 215,9×279,4 ; case grand format défaut 25,4 mm [10–40] ; PNG défaut 100 px/case [20–300] ; défauts de rendu : `ink-woven`, roche grisée non, grille carrés, tracé pointillés.
- Commits en français, terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (ou le modèle qui a réellement écrit le commit).

## Review Focus

1. **Grand donjon (60 salles, Encre tissée)** : l'aperçu reste fluide à la saisie (rendu < 150 ms ou redessin différé de 150 ms), et le PDF grand format (≈ 50 pages A4) ne gèle pas l'interface plus d'une seconde d'affilée → mesure dans la tâche 3, test de performance du rendu dans la tâche 4, découpage par page vérifié dans la tâche 7.
2. **PNG trop grand** (60 salles à 300 px/case) : message d'erreur français explicite, pas d'image vide → test dans la tâche 7.
3. **Salle plus grande que la page** (salle 8×8 + 2 cases de marge = 12 cases, A4 à 25,4 mm : 7×11 en portrait) : bascule paysage puis découpage en tuiles « Salle N — 1/2 » → test dans la tâche 6.
4. **Seed exotique** (emoji, `/`, `\`, `:`, espaces, 500 caractères) dans le nom de fichier et le pied de page PDF (police standard sans emoji) → nom sûr et texte de pied sans caractère hors Latin-1 → test dans la tâche 6.
5. **URL de rendu trafiquée** (`style=foo`, `rock=2`, `grid=tri`) : valeurs par défaut, plan inchangé, aucune erreur → test dans la tâche 1.

---

### Task 1 : Options de rendu et URL

**Files :**
- Create : `src/render/options.ts`
- Modify : `src/ui/app.ts` (la query transporte aussi les options de rendu)
- Test : `tests/render-options.test.ts`, `tests/app.test.ts`

**Interfaces :**
- Produces :
  ```ts
  export type StyleId = 'ink-chaotic' | 'ink-woven' | 'plain' | 'blueprint';
  export type GridKind = 'none' | 'square' | 'hex';
  export type GridLine = 'dots' | 'dashes';
  export interface RenderOptions { style: StyleId; rockTone: boolean; grid: GridKind; gridLine: GridLine }
  export const STYLE_IDS: readonly StyleId[];          // dans cet ordre : ink-woven, ink-chaotic, plain, blueprint
  export const DEFAULT_RENDER: RenderOptions;          // { style: 'ink-woven', rockTone: false, grid: 'square', gridLine: 'dots' }
  export function normalizeRender(p: Partial<RenderOptions>): RenderOptions;
  export function renderToQuery(o: RenderOptions): string;      // clés style, rock (0|1), grid, gline
  export function renderFromQuery(q: string): RenderOptions;
  ```
  `View` (dans `app.ts`) gagne `render: RenderOptions` ; `computeView(query, fallbackSeed)` lit les deux familles de clés dans la même query et renvoie `query = paramsToQuery(params) + '&' + renderToQuery(render)`.

- [ ] **Step 1 : tests qui échouent**

```ts
test('défauts', () => {
  expect(renderFromQuery('')).toEqual({ style: 'ink-woven', rockTone: false, grid: 'square', gridLine: 'dots' });
});
test('aller-retour', () => {
  for (const style of STYLE_IDS) for (const grid of ['none', 'square', 'hex'] as const) {
    const o = { style, rockTone: true, grid, gridLine: 'dashes' as const };
    expect(renderFromQuery(renderToQuery(o))).toEqual(o);
  }
});
test.each([['style=foo', 'style', 'ink-woven'], ['rock=2', 'rockTone', false], ['grid=tri', 'grid', 'square'], ['gline=x', 'gridLine', 'dots']])(
  'URL trafiquée %s', (q, key, v) => { expect(renderFromQuery(q)[key as keyof RenderOptions]).toBe(v); });
// tests/app.test.ts
test('les options de rendu ne changent pas le plan et restent dans la query', () => {
  const a = computeView('seed=z&rooms=9', () => 'x'), b = computeView('seed=z&rooms=9&style=plain&grid=hex', () => 'x');
  expect(b.params).toEqual(a.params); expect(b.render.style).toBe('plain'); expect(b.query).toContain('grid=hex');
});
```

- [ ] **Step 2 : lancer** `npx vitest run tests/render-options.test.ts tests/app.test.ts` — FAIL attendu.
- [ ] **Step 3 : implémenter** `options.ts` et la modification de `app.ts` (le SVG reste produit par `renderPreview` à ce stade).
- [ ] **Step 4 : lancer** — PASS ; puis suite complète + `npx tsc --noEmit`.
- [ ] **Step 5 : commit** — `"Ajoute les options de rendu et leur synchronisation URL"`.

---

### Task 2 : Passe de géométrie commune

**Files :**
- Create : `src/render/geometry.ts`
- Test : `tests/render-geometry.test.ts`

**Interfaces :**
- Consumes : `Level`, `Point`, `Rect`, `pointKey`, `rectCells`.
- Produces :
  ```ts
  export interface RenderGeometry {
    isFloor(x: number, y: number): boolean;
    isRoomCell(x: number, y: number): boolean;
    floorCells: readonly Point[];          // triés (y puis x)
    contours: readonly Point[][];          // boucles fermées, sommets d'angle uniquement, sens horaire écran, ordre déterministe
    frame: Rect;                           // boîte englobante du sol + 3 cases
    dist(x: number, y: number): number;    // Chebyshev au sol le plus proche, 0 sur le sol, plafonné à 9
    closedPocketSize(x: number, y: number): number | null; // taille de la composante (4-connexe) des cases à dist ≥ 3 contenant (x,y) si elle ne touche pas le bord du frame ; null sinon ou si dist < 3
  }
  export function buildGeometry(level: Level, floorFilter?: ReadonlySet<string>): RenderGeometry;
  ```
  Sol = cases de salles + cases de couloirs + cases de portes ; avec `floorFilter` (clés `pointKey`), seules les cases du filtre sont du sol. Algorithme des contours : celui du prototype (arêtes orientées, chaînage, suppression des sommets colinéaires).

- [ ] **Step 1 : tests qui échouent** (niveaux construits à la main avec un helper `levelOf(rooms: Rect[], corridors: Point[][], doors: Point[])`)

```ts
test('une salle seule : un contour de 4 sommets, cadre = salle + 3', () => {
  const g = buildGeometry(levelOf([{ x: 5, y: 5, w: 4, h: 3 }], [], []));
  expect(g.contours).toHaveLength(1); expect(g.contours[0]).toHaveLength(4);
  expect(g.frame).toEqual({ x: 2, y: 2, w: 10, h: 9 });
});
test('deux salles reliées par une porte : un seul contour', () => { /* salles (1,1,3,3) et (5,1,3,3), porte (4,2) ⇒ 1 contour */ });
test('dist', () => { /* dist(sol)=0, case voisine=1, diagonale à 2=2 */ });
test('poches : petite poche fermée mesurée, extérieur null', () => {
  // anneau de salles/couloirs entourant une zone 3×3 à distance ≥ 3 ⇒ closedPocketSize = taille attendue ; coin du frame ⇒ null
});
test('floorFilter : seules les cases filtrées sont du sol', () => { /* couloir coupé ⇒ contour fermé autour de la partie gardée */ });
test('déterministe : deux appels ⇒ contours identiques', () => { /* sur generate(normalizeParams({seed:'g', roomCount: 20})) */ });
```

- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS, suite complète, tsc.
- [ ] **Step 5 : commit** — `"Ajoute la passe de géométrie commune du rendu"`.

---

### Task 3 : Moteur `renderLevel`, éléments partagés, police, styles Sobre et Plan bleu

**Files :**
- Create : `scripts/subset-font.sh`, `assets/fonts/<Police>-OFL.txt`, `src/render/fontData.ts` (généré, commité), `src/render/svg.ts`, `src/render/styles/index.ts`, `src/render/styles/plain.ts`, `src/render/styles/blueprint.ts`, `src/render/parts/walls.ts`, `src/render/parts/doors.ts`, `src/render/parts/labels.ts`, `src/render/parts/grid.ts`, `src/render/parts/rockTone.ts`
- Test : `tests/render-svg.test.ts`

**Interfaces :**
- Consumes : `buildGeometry`, `RenderOptions`, `Rng`, `Level`.
- Produces :
  ```ts
  // fontData.ts (généré par scripts/subset-font.sh à partir d'une police OFL, chiffres 0–9 uniquement)
  export const LABEL_FONT_FAMILY: string;     // nom de famille utilisé dans le SVG
  export const LABEL_FONT_WOFF2_BASE64: string;
  export const LABEL_FONT_TTF_BASE64: string; // pour jsPDF (tâche 7)
  // styles/index.ts
  export interface StyleContext { level: Level; geom: RenderGeometry; options: RenderOptions; seed: string; rng: Rng }
  export interface StylePalette { ink: string; paper: string; rock: string; grid: string }
  export interface RenderStyle { id: StyleId; palette: StylePalette; layers(ctx: StyleContext): string } // calques sous les portes et cartouches
  export function getStyle(id: StyleId): RenderStyle;
  // parts/*.ts — chaque part renvoie une chaîne SVG
  export function wallsPath(geom: RenderGeometry, rng: Rng, o: { width: number; jitter: number; color: string }): string;
  export function doorsSvg(level: Level, palette: StylePalette, filter?: ReadonlySet<string>): string;    // porte normale + porte extérieure avec flèche d'entrée
  export function labelsSvg(level: Level, palette: StylePalette, filter?: ReadonlySet<string>): string;   // cartouches
  export function gridSvg(geom: RenderGeometry, o: RenderOptions, color: string): string;                 // découpée au sol ; hex : origine (0,0) du niveau
  export function rockToneSvg(cells: readonly Point[]): string;
  // svg.ts
  export interface RenderRequest { view?: Rect; floorFilter?: ReadonlySet<string>; pxPerCell?: number; embedFont?: boolean }
  export function renderLevel(level: Level, seed: string, options: RenderOptions, req?: RenderRequest): string;
  ```
  `renderLevel` : construit la géométrie (avec le filtre éventuel), dessine **tout le frame**, puis fixe `viewBox` = `req.view ?? geom.frame`, `width/height` = taille du viewBox × `pxPerCell` (défaut 26). `embedFont` (défaut `false`) insère un `<style>@font-face{…base64…}</style>`. Ordre des calques : fond, roche grisée (si option et style encré), calques du style, sol, grille, débris (style), murs, portes, cartouches. Portes et cartouches limités aux salles/portes du filtre quand il y en a un.
  Sobre et Plan bleu selon la spec §5.3.

- [ ] **Step 1 : produire la police** — `scripts/subset-font.sh` télécharge (ou prend en argument) un TTF OFL (ex. Montserrat ExtraBold depuis le dépôt `google/fonts`), lance `pyftsubset … --text=0123456789` en sortie TTF et WOFF2, et écrit `src/render/fontData.ts`. Commiter le script, la licence et le fichier généré (pas le TTF complet). Vérifier `fontData.ts` < 30 Ko.
- [ ] **Step 2 : tests qui échouent**

```ts
const level = generate(normalizeParams({ seed: 'r', roomCount: 10 })).levels[0]!;
test.each(['plain', 'blueprint'] as const)('%s : SVG bien formé, viewBox = frame, un cartouche par salle', (style) => {
  const svg = renderLevel(level, 'r', normalizeRender({ style }));
  const f = buildGeometry(level).frame;
  expect(svg).toContain(`viewBox="${f.x} ${f.y} ${f.w} ${f.h}"`);
  expect(svg.match(/class="label"/g)).toHaveLength(10);
  expect(svg.match(/class="door( door-outside)?"/g)).toHaveLength(level.doors.length);
});
test('déterminisme', () => { expect(renderLevel(level, 'r', DEFAULT_RENDER)).toBe(renderLevel(level, 'r', DEFAULT_RENDER)); });
test('view : même dessin, seul le viewBox change', () => {
  const full = renderLevel(level, 'r', normalizeRender({ style: 'plain' }));
  const part = renderLevel(level, 'r', normalizeRender({ style: 'plain' }), { view: { x: 3, y: 3, w: 7, h: 11 } });
  expect(part.replace(/<svg[^>]*>/, '')).toBe(full.replace(/<svg[^>]*>/, ''));
});
test('embedFont : @font-face présent seulement si demandé', () => { /* … */ });
test('grille none : aucun élément class="grid"', () => { /* … */ });
test('nombres à 2 décimales au plus', () => { expect(renderLevel(level, 'r', DEFAULT_RENDER)).not.toMatch(/\d\.\d{3,}/); });
```
(Le style par défaut `ink-woven` n'existe qu'à la tâche 4 : en attendant, `getStyle` renvoie Sobre pour les styles encrés et le test de déterminisme utilise `plain`. La tâche 4 retire ce repli.)

- [ ] **Step 3 : lancer** — FAIL. **Step 4 : implémenter.** **Step 5 : lancer** — PASS ; suite, tsc.
- [ ] **Step 6 : mesurer** le temps de `renderLevel` (plain) sur 60 salles et le noter dans le rapport.
- [ ] **Step 7 : commit** — `"Ajoute le moteur de rendu SVG, les éléments partagés et les styles Sobre et Plan bleu"`.

---

### Task 4 : Styles Encre chaotique et Encre tissée

**Files :**
- Create : `src/render/styles/inkChaotic.ts`, `src/render/styles/inkWoven.ts`, `src/render/parts/debris.ts`, `src/render/parts/hatching.ts` (outils communs : découpe de segment par polygone convexe, sommets partagés)
- Modify : `src/render/styles/index.ts` (enregistrer les deux styles, retirer le repli de la tâche 3)
- Test : `tests/render-ink.test.ts`

**Interfaces :**
- Consumes : `RenderStyle`, `StyleContext`, `RenderGeometry` (`dist`, `closedPocketSize`), `wallsPath`.
- Produces : `inkChaotic: RenderStyle`, `inkWoven: RenderStyle` ; `rockCells(geom, style, rng): Point[]` exporté de `hatching.ts` (cases de roche dessinées, utilisées aussi pour la roche grisée) ; constantes exportées `WOVEN_FILL_DISTANCE = 2`, `WOVEN_MAX_POCKET = 6`.
  Valeurs et algorithmes : reprendre exactement ceux de `etape2-references/prototype-encre.ts` (chaos : d = 1, ou d = 2 avec p = 0,6, 3 paquets de 4–7 traits écart 0,11, longueur 0,6–1,1, épaisseur 0,055 ; tissé : tuile par case à coins décalés ±0,225 tirés par `new Rng(\`${seed}:v:${x},${y}\`)`, traits écart 0,18, épaisseur 0,085, débord 0,04, remplissage : d ≤ 2, ou poche fermée ≤ 6, et une case à d = 2 voisine (4-connexe) d'une case à d ≥ 3 non comblée est gardée avec p = 0,55). Débris : cases de salle seulement, cercle p = 0,07 (r 0,06–0,14), point p = 0,05 ; jamais sur la case d'un cartouche ni d'une porte.

- [ ] **Step 1 : tests qui échouent**

```ts
test('tissé : toute case à distance ≤ 1 est dessinée ; aucune case à distance ≥ 3 hors petite poche', () => {
  const lvl = generate(normalizeParams({ seed: 'w', roomCount: 30, loopRate: 0.25 })).levels[0]!; const g = buildGeometry(lvl);
  const cells = new Set(rockCells(g, 'ink-woven', new Rng('w').fork('render')).map(pointKey));
  for (let y = g.frame.y; y < g.frame.y + g.frame.h; y++) for (let x = g.frame.x; x < g.frame.x + g.frame.w; x++) {
    const d = g.dist(x, y), drawn = cells.has(pointKey({ x, y }));
    if (d === 1) expect(drawn).toBe(true);
    if (d >= 3) expect(drawn).toBe((g.closedPocketSize(x, y) ?? Infinity) <= WOVEN_MAX_POCKET);
  }
});
test('tissé : une petite poche fermée est comblée, une grande ne l\'est pas', () => { /* niveaux faits main : poche 2×2 et poche 6×6 */ });
test.each(['ink-chaotic', 'ink-woven'] as const)('%s : déterministe, et indépendant de la view', (style) => { /* comme tâche 3 */ });
test('empreintes de référence par style', () => {
  expect(STYLE_IDS.map(style => hashString(renderLevel(level, 'r', normalizeRender({ style }))).join('-'))).toMatchInlineSnapshot();
});
test('performance : 60 salles en Encre tissée < 300 ms en Node', () => { /* une passe de chauffe puis mesure */ });
```

- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite, tsc.
- [ ] **Step 5 : contrôle visuel** — écrire un petit script (hors dépôt, dans le scratchpad) qui rend les mêmes seeds que les images de référence et les capture en PNG (Chromium headless : `chromium --headless --screenshot`, fichiers servis depuis `~/snap/chromium/common/`) ; comparer à l'œil avec `etape2-references/*.jpg` et le dire dans le rapport (l'aspect doit correspondre ; les traits ne seront pas identiques au pixel près).
- [ ] **Step 6 : commit** — `"Ajoute les styles Encre chaotique et Encre tissée"`.

---

### Task 5 : Aperçu et section « Rendu » de l'interface

**Files :**
- Modify : `src/ui/app.ts` (utilise `renderLevel(level, params.seed, render)`), `src/ui/panel.ts` (section Rendu), `src/main.ts` (redessin différé si besoin), `src/i18n/fr.ts`, `src/style.css`
- Delete : `src/render/svg/preview.ts`, `tests/preview.test.ts` (remplacés par `renderLevel` et ses tests)
- Test : `tests/app.test.ts`, `tests/i18n.test.ts`

**Interfaces :**
- Consumes : `renderLevel`, `RenderOptions`, `normalizeRender`, `STYLE_IDS`.
- Produces : `mountPanel(root, initial: { params: GenerationParams; render: RenderOptions }, onChange: (p: GenerationParams, r: RenderOptions) => void)` ; clés i18n `section.render`, `label.style`, `option.style.<id>` (Encre tissée, Encre chaotique, Sobre, Plan bleu), `label.rockTone` (Roche grisée), `label.grid`, `option.grid.none|square|hex` (Aucune, Carrés, Hexagones), `label.gridLine`, `option.gridLine.dots|dashes` (Pointillés, Tirets).

- [ ] **Step 1 : tests qui échouent** — `computeView('seed=a&style=blueprint')` produit un SVG contenant la couleur du Plan bleu ; changer seulement le style garde `params` identique ; chaque nouvelle clé i18n existe.
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter** (changer une option de rendu ne relance pas `generate` si les paramètres de génération n'ont pas changé : garder le dernier `Dungeon` en mémoire dans `main.ts` ou `app.ts`). Si le rendu tissé de 60 salles dépasse 150 ms dans le navigateur, différer le redessin de 150 ms après la dernière saisie.
- [ ] **Step 4 : lancer** — PASS ; suite ; `npm run build`.
- [ ] **Step 5 : vérification navigateur** — `npm run dev`, capture Chromium headless de quatre URL (un style chacune, 20 salles) dans `apercus-prototype/etape2-<style>.png` (dossier exclu de git) ; vérifier que les contrôles s'affichent et que l'URL change.
- [ ] **Step 6 : commit** — `"Branche le moteur de rendu sur l'aperçu et ajoute la section Rendu"`.

---

### ⏸ Point d'arrêt (contrôleur) : validation des quatre styles

Après la tâche 5, le contrôleur montre à l'utilisateur les images `apercus-prototype/etape2-*.png` (les quatre styles, avec et sans roche grisée, grille pointillés et tirets, une hex) et attend sa validation (spec §1). Les retours deviennent des corrections avant la tâche 6.

---

### Task 6 : Pagination, pied de page et noms de fichiers (pur)

**Files :**
- Create : `src/export/pages.ts`
- Test : `tests/pages.test.ts`

**Interfaces :**
- Consumes : `Level`, `Rect`, `Point`, `RenderGeometry`, `GenerationParams`, `GENERATOR_VERSION`.
- Produces :
  ```ts
  export type PaperId = 'a4' | 'a3' | 'letter';
  export const PAPERS: Record<PaperId, { w: number; h: number }>; // mm, portrait
  export const MARGIN_MM = 6, FOOTER_MM = 4;
  export interface PageSpec {
    widthMm: number; heightMm: number;      // orientation appliquée
    view: Rect;                              // en cases
    mmPerCell: number;
    drawXmm: number; drawYmm: number;        // coin haut-gauche du dessin sur la page
    label: string;                           // « Plan », « A2 », « Salle 4 », « Salle 4 — 1/2 »
    floorFilter?: ReadonlySet<string>;       // pages de salle masquées
    cropMarks: boolean;
  }
  export function gmPage(frame: Rect, paper: PaperId): PageSpec;
  export function tilePages(frame: Rect, paper: PaperId, cellMm: number, isDrawn: (x: number, y: number) => boolean):
    { assembly: PageSpec; tiles: (PageSpec & { row: number; col: number })[]; omitted: string[] };
  export function roomFloorFilter(level: Level, roomId: number): Set<string>; // salle + ses portes + cases de couloir à ≤ 2 (chemin) de ses portes
  export function roomPages(level: Level, paper: PaperId, cellMm: number, mask: boolean): PageSpec[];
  export function assemblyOverlay(tiles: { view: Rect; label: string }[], omitted: string[]): string; // calque SVG (en cases) des rectangles et repères
  export function footerText(params: GenerationParams, label: string, index: number, total: number): string; // Latin-1 uniquement
  export function exportFileName(seed: string, type: 'plan-mj' | 'grand-format' | 'salles' | 'vtt' | 'plan', ext: 'pdf' | 'png' | 'svg'): string;
  ```
  Règles (spec §6) : zone imprimable = page − 2×6 mm ; hauteur de dessin = zone − 4 mm ; plan MJ : orientation qui maximise `mmPerCell` (égalité → portrait), dessin centré ; tuiles : `cols = floor(largeur / cellMm)`, `rows = floor((hauteur − 4) / cellMm)`, orientation qui minimise le nombre de pages (égalité → portrait), tuiles alignées sur `frame.x/frame.y`, repères `A1` (lettre = ligne, chiffre = colonne), tuile omise si aucune case `isDrawn` ; page d'assemblage = plan MJ avec `label` « Assemblage » ; salles : cadre = rectangle de la salle + 2, portrait si ça tient, sinon paysage, sinon découpage en tuiles comme ci-dessus, labels « Salle N » ou « Salle N — i/n ». `footerText` : `seed <seed> · <n> salles · v<version> · <label> · <i>/<total>`, caractères hors Latin-1 remplacés par `?`, seed tronquée à 40. `exportFileName` : `donjon-<seed sûre>-<type>.<ext>`, seed sûre = `[A-Za-z0-9]` gardés, le reste → `-`, tirets consécutifs fusionnés, tronquée à 40, vide → `sans-seed`.

- [ ] **Step 1 : tests qui échouent**

```ts
test('tuiles A4 1 pouce : 7 colonnes × 11 lignes en portrait', () => {
  const r = tilePages({ x: 0, y: 0, w: 7, h: 11 }, 'a4', 25.4, () => true);
  expect(r.tiles).toHaveLength(1); expect(r.tiles[0]!.widthMm).toBe(210); expect(r.tiles[0]!.view).toEqual({ x: 0, y: 0, w: 7, h: 11 });
});
test('les coupes tombent sur la grille et couvrent tout le cadre sans recouvrement', () => { /* frame 30×30 : union des views = frame, intersections vides, x/y entiers */ });
test('orientation qui minimise les pages', () => { /* frame 22×7 ⇒ paysage */ });
test('tuile vide omise et listée', () => { /* isDrawn faux sur une zone ⇒ omitted contient son repère */ });
test('salle trop grande : paysage puis découpage', () => {
  // salle 8×8 ⇒ cadre 12×12 : ni portrait (7×11) ni paysage (11×7) ⇒ 4 pages « Salle N — i/4 »
});
test('roomFloorFilter : salle + portes + 2 cases de couloir, pas plus', () => { /* niveau fait main */ });
test('masque désactivé : pas de floorFilter', () => { /* … */ });
test('footerText : Latin-1 seulement, seed tronquée', () => {
  expect(footerText(normalizeParams({ seed: 'Crypte 🐉 ' + 'x'.repeat(80) }), 'A1', 1, 3)).not.toMatch(/[^\u0000-ÿ]/);
});
test.each([['a/b\\c:d', 'donjon-a-b-c-d-plan-mj.pdf'], ['🐉', 'donjon-sans-seed-plan-mj.pdf']])('exportFileName %s', (seed, name) => {
  expect(exportFileName(seed, 'plan-mj', 'pdf')).toBe(name);
});
test('plan MJ : échelle maximale et dessin dans la zone imprimable moins la bande de pied', () => { /* … */ });
```

- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite, tsc.
- [ ] **Step 5 : commit** — `"Ajoute la pagination des exports, le pied de page et les noms de fichiers"`.

---

### Task 7 : Production PDF, PNG et SVG

**Files :**
- Create : `src/export/pdf.ts`, `src/export/png.ts`, `src/export/svgFile.ts`, `src/export/download.ts`
- Modify : `package.json` (`jspdf`, `svg2pdf.js`)
- Test : `tests/png.test.ts` (logique pure de taille), vérification manuelle pour le reste

**Interfaces :**
- Consumes : `renderLevel`, `PageSpec`, `gmPage`, `tilePages`, `roomPages`, `assemblyOverlay`, `footerText`, `exportFileName`, `LABEL_FONT_TTF_BASE64`, `LABEL_FONT_FAMILY`.
- Produces :
  ```ts
  export interface ExportContext { level: Level; params: GenerationParams; render: RenderOptions }
  export async function exportPdf(kind: 'plan-mj' | 'grand-format' | 'salles', ctx: ExportContext,
    o: { paper: PaperId; cellMm: number; maskRooms: boolean }, onProgress?: (done: number, total: number) => void): Promise<Blob>;
  export function pngSize(frame: Rect, pxPerCell: number): { width: number; height: number };
  export const MAX_CANVAS_SIDE = 16384, MAX_CANVAS_AREA = 268_435_456;
  export class CanvasTooLargeError extends Error {}
  export function checkPngSize(size: { width: number; height: number }): void; // lève CanvasTooLargeError
  export async function exportPng(ctx: ExportContext, o: { pxPerCell: number; grid: boolean }): Promise<Blob>;
  export function exportSvg(ctx: ExportContext): Blob; // embedFont: true
  export function downloadBlob(blob: Blob, fileName: string): void;
  ```
  PDF : un `jsPDF({ unit: 'mm' })` ; police des numéros enregistrée (`addFileToVFS` + `addFont`) ; pour chaque `PageSpec` : page au bon format, SVG `renderLevel(…, { view, floorFilter })` placé en `drawXmm/drawYmm` à `view.w × mmPerCell` de large via `svg2pdf` (élément obtenu par `DOMParser`), traits de coupe si `cropMarks`, pied de page en Helvetica 7 pt dans la bande de 4 mm. Grand format : page d'assemblage (plan + `assemblyOverlay`) puis tuiles. Rendre le SVG complet **une fois** par export quand il n'y a pas de filtre, et réutiliser la chaîne en changeant seulement le `viewBox`. Céder la main au navigateur entre deux pages (`await new Promise(r => setTimeout(r))`) et appeler `onProgress`. Si une page de tuile prend plus de 2 s, le noter dans le rapport (une optimisation de découpe des éléments hors page pourra suivre). PNG : `pngSize` puis `checkPngSize`, rendu avec `{ pxPerCell, embedFont: true }` et la grille selon `o.grid`, chargement dans une `Image`, dessin sur canvas, `toBlob('image/png')`.

- [ ] **Step 1 : tests qui échouent** (`tests/png.test.ts`)

```ts
test('pngSize', () => { expect(pngSize({ x: 0, y: 0, w: 30, h: 20 }, 100)).toEqual({ width: 3000, height: 2000 }); });
test('60 salles à 300 px/case : trop grand', () => {
  const lvl = generate(normalizeParams({ seed: 'big', roomCount: 60 })).levels[0]!;
  expect(() => checkPngSize(pngSize(buildGeometry(lvl).frame, 300))).toThrow(CanvasTooLargeError);
});
test('taille raisonnable acceptée', () => { expect(() => checkPngSize({ width: 4000, height: 4000 })).not.toThrow(); });
```

- [ ] **Step 2 : lancer** — FAIL. **Step 3 : `npm i jspdf svg2pdf.js` ; implémenter.** **Step 4 : lancer** — PASS ; suite ; `npm run build`.
- [ ] **Step 5 : vérification manuelle** — page de test temporaire (non commitée) ou console du navigateur via `npm run dev` : produire les cinq exports pour `seed=demo` (12 salles) et `seed=big` (60 salles) ; ouvrir les PDF (ex. `xdg-open` ou capture `pdftoppm` si disponible) et vérifier : vectoriel, numéros dans la bonne police, pied de page lisible, tuiles alignées, page d'assemblage, pages de salle masquées et non masquées, PNG à la bonne taille. Durées mesurées dans le rapport.
- [ ] **Step 6 : commit** — `"Ajoute les exports PDF, PNG et SVG"`.

---

### Task 8 : Section « Export » de l'interface

**Files :**
- Modify : `src/ui/panel.ts` (ou nouveau `src/ui/exportPanel.ts`), `src/main.ts`, `src/i18n/fr.ts`, `src/style.css`
- Test : `tests/i18n.test.ts`, `tests/export-ui.test.ts` (logique pure : options visibles par type)

**Interfaces :**
- Consumes : `exportPdf`, `exportPng`, `exportSvg`, `downloadBlob`, `exportFileName`, `CanvasTooLargeError`, `PAPERS`.
- Produces :
  ```ts
  export type ExportKind = 'plan-mj' | 'grand-format' | 'salles' | 'vtt' | 'plan';
  export interface ExportSettings { kind: ExportKind; paper: PaperId; cellMm: number; maskRooms: boolean; pxPerCell: number; pngGrid: boolean }
  export const DEFAULT_EXPORT: ExportSettings; // plan-mj, a4, 25.4, true, 100, false
  export function visibleExportFields(kind: ExportKind): (keyof ExportSettings)[];
  // plan-mj: paper ; grand-format: paper, cellMm ; salles: paper, cellMm, maskRooms ; vtt: pxPerCell, pngGrid ; plan: (rien)
  export function normalizeExport(p: Partial<ExportSettings>): ExportSettings; // cellMm [10–40], pxPerCell [20–300]
  ```
  Bouton « Télécharger » ; pendant un PDF : bouton désactivé et « Génération du PDF… (i/n) » ; erreur `CanvasTooLargeError` → message « Image trop grande pour le navigateur : réduisez les pixels par case. » ; toute autre erreur → message d'erreur générique via `t()`. Les réglages d'export ne vont pas dans l'URL.

- [ ] **Step 1 : tests qui échouent** — `visibleExportFields` pour chaque type ; `normalizeExport` bornes ; clés i18n présentes.
- [ ] **Step 2 : lancer** — FAIL. **Step 3 : implémenter.** **Step 4 : lancer** — PASS ; suite ; `npm run build`.
- [ ] **Step 5 : vérification navigateur** — capture de la section Export pour chaque type ; un téléchargement réel de chaque type (le fichier apparaît, s'ouvre) ; le message d'erreur PNG trop grand s'affiche avec 60 salles à 300 px/case.
- [ ] **Step 6 : commit** — `"Ajoute la section Export de l'interface"`.
