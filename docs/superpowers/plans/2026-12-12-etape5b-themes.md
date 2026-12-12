# Étape 5b — les 7 autres thèmes : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** ajouter les thèmes Château, Caverne, Temple abandonné, Repaire gobelin, Tour de sorcier, Mine abandonnée et Ruines elfiques, avec leurs 24 nouveaux objets, sur le mécanisme de 5a.

**Architecture :** données de thème dans `src/decor/themes/<id>.ts`, empreintes dans `PROP_FOOTPRINT` (`src/decor/place.ts`), dessins dans `SYMBOLS` (`src/render/decor/symbols.ts`), libellés dans `src/i18n/fr.ts`. Aucun changement du placeur, de l'attribution ni du rendu.

**Tech Stack :** TypeScript strict, Vitest, aucune dépendance ajoutée.

**Spec :** `docs/superpowers/specs/2026-12-12-etape5b-themes-design.md` (et, pour le mécanisme, `docs/superpowers/specs/2026-12-12-etape5a-themes-design.md`).

## Global Constraints

- Aucune dépendance ajoutée ; `src/core`, `src/gen`, `src/decor`, `src/render`, `src/export/pages.ts` sans DOM.
- Sans thème (`none` + `classic`), SVG identique octet pour octet : empreintes de `tests/regression.test.ts` inchangées.
- Les 4 thèmes de 5a (`crypt`, `dwarf`, `sewer`, `dragon`) gardent exactement leur rendu : aucune modification de leurs fichiers, de leurs recettes ni des symboles existants.
- `generate()` et `GENERATOR_VERSION` inchangés.
- Nombres du SVG à 2 décimales au plus (`f()` de `src/render/fmt.ts`) ; aucun détail de symbole sous 0,08 case.
- URL : `th=castle|crypt|sewer|cave|temple|dwarf|goblin|dragon|wizard|mine|elven`, omis pour `none` ; identifiant inconnu ⇒ `none`.
- Libellés en français, via `t()`.
- Ne jamais toucher au Vite de l'utilisateur sur le port 5173, jamais `pkill` ; captures Chromium uniquement sous `~/snap/chromium/common/`.

## Review Focus

1. Un objet de recette sans empreinte ou sans symbole ferait planter le rendu d'un thème : test qui parcourt toutes les recettes de tous les thèmes (tâche 2).
2. Un nouvel objet trop gros pour les petites salles laisserait des salles vides : chaque objet de plus d'une case a une variante plus petite ou est posé `center`/`wall` seulement dans des fonctions G/F (tâche 2, balayage).
3. Un symbole illisible à 5 mm par case : planche imprimée au point d'arrêt (tâche 2).
4. Changer l'ordre de `THEME_IDS` ne doit changer le rendu d'aucun thème (l'attribution ne dépend que du thème et de la seed) : empreintes des 4 thèmes de 5a (tâche 2).
5. Le menu de fonction et la légende pour un thème à 9 ou 10 fonctions : vérification navigateur (tâche 3).

---

### Task 1 : Les 24 nouveaux objets (empreintes et symboles)

**Files :**
- Modify : `src/decor/place.ts` (`PROP_FOOTPRINT`), `src/render/decor/symbols.ts` (`SYMBOLS`)
- Test : `tests/render-decor.test.ts` (ou `tests/symbols.test.ts`)

**Interfaces :**
- Produces : les `PropId` `torture-rack`, `brazier`, `desk`, `well`, `boulder`, `nest`, `mushrooms`, `chasm`, `crystals`, `pew`, `bed`, `bookshelf`, `firepit`, `cage`, `totem`, `cauldron`, `summoning-circle`, `telescope`, `minecart`, `ore`, `tool-rack`, `tree`, `fountain`, `round-table`, avec les empreintes et variantes plus petites de la spec 5b §5, et une fonction de dessin chacun dans `SYMBOLS`, sur le même modèle que les symboles existants (`Pen`, encre et trait du style, décalage d'encre sur le sous-flux reçu).

- [ ] **Step 1 : tests.** Pour chaque nouvel id : empreinte présente et conforme à §5 ; `smaller` existe dans `PROP_FOOTPRINT` ; le symbole se dessine dans les 4 styles, à chacune des 4 rotations, sans `NaN`, sans nombre à plus de 2 décimales, et reste dans son empreinte (boîte englobante des coordonnées ≤ empreinte + 0,05).
- [ ] **Step 2 :** lancer → FAIL.
- [ ] **Step 3 :** implémenter. Le gouffre est une tache d'encre pleine aux bords irréguliers ; le cercle d'invocation, un double cercle avec un pentacle ; la fontaine, un bassin rond avec vasque centrale ; l'arbre, une couronne de feuillage festonnée ; les bancs d'église, une planche et un dossier. Lisibles à 5 mm par case.
- [ ] **Step 4 :** planche de contrôle jetable (script hors dépôt) : tous les nouveaux objets dans les 4 styles, à 59 px par case, image `apercus-prototype/etape5b-planche-objets-<style>.png`. Regarder les 4 images et corriger ce qui ne se lit pas.
- [ ] **Step 5 :** suite complète, `tsc`, empreintes de régression inchangées ; commit.

### Task 2 : Les 7 thèmes (données, identifiants, libellés, menu)

**Files :**
- Create : `src/decor/themes/{castle,cave,temple,goblin,wizard,mine,elven}.ts`
- Modify : `src/decor/ids.ts`, `src/decor/themes/index.ts`, `src/i18n/fr.ts`
- Test : `tests/decor-assign.test.ts`, `tests/decor-place.test.ts`, `tests/render-options.test.ts`, `tests/regression.test.ts`

**Interfaces :**
- Consumes : les `PropId` de la tâche 1.
- Produces :
  - `ThemeId` et `THEME_IDS` dans l'ordre du menu : `castle, crypt, sewer, cave, temple, dwarf, goblin, dragon, wizard, mine, elven` ;
  - clés i18n `theme.<id>` et `option.theme.<id>` : Château, Caverne, Temple abandonné, Repaire gobelin, Tour de sorcier, Mine abandonnée, Ruines elfiques ;
  - clés `function.<id>.<fonction>` pour toutes les fonctions ci-dessous (libellés de la spec 5a §11) ;
  - `floodCorridors: false` pour les 7.

Identifiants de fonctions (ordre et marqueurs de la spec 5a §11 ; recettes de la spec 5b §4) :
- `castle` : `guard-room` (E), `cells` (P), `torture-chamber`, `armory`, `barracks`\*, `storeroom`\*, `jailer-office`, `well-room`, `audience-hall` (G), `treasury` (F, P)
- `cave` : `entrance-cave` (E), `den`\*, `mushroom-farm`, `underground-lake` (G, `water: 'pool'`), `chasm`, `crystal-gallery`, `lair` (F)
- `temple` : `narthex` (E), `nave` (G), `sacristy`, `monk-cells`\* (P), `refectory`, `library`, `reliquary`, `crypt`, `sanctuary` (F)
- `goblin` : `guard-post` (E), `dormitory`\*, `larder`, `wolf-kennel`, `feast-hall` (G), `dungeon` (P), `shaman-hut`, `chief-hall` (F), `loot` (F, P)
- `wizard` : `guarded-vestibule` (E), `library`, `laboratory`, `ingredient-store`, `menagerie`, `summoning-circle`, `apartments`, `observatory`, `vault` (F, P)
- `mine` : `pithead` (E), `extraction-gallery`\*, `ore-depot`\*, `tool-store`, `miners-dormitory`, `foundry`, `collapsed-shaft`, `cursed-vein` (F)
- `elven` : `portico` (E), `inner-garden` (G), `hall-of-songs`, `library`, `baths` (`water: 'pool'`), `apartments`\*, `council-chamber`, `moon-sanctuary` (F)

Les nombres d'objets (`count`) sont au choix de l'implémenteur, dans l'esprit des thèmes de 5a (1 objet central ; 2 à 6 objets de mur ; `scatter` 3 à 6).

- [ ] **Step 1 : tests.**
  - Chaque thème : ids et marqueurs conformes à la liste ci-dessus, au moins une fonction `repeat`.
  - Toutes les recettes de tous les thèmes : chaque `prop` a une empreinte et un symbole.
  - Chaque fonction de chaque thème a un libellé `function.<thème>.<id>`.
  - URL : aller-retour `th=` pour les 11 thèmes ; `th=foo` ⇒ `none`.
  - Balayage du placeur (`tests/decor-place.test.ts`) étendu pour couvrir les 11 thèmes avec au moins autant de plans par thème qu'avant.
  - Empreintes des 4 thèmes de 5a : ajouter un test qui fige le SVG (hash) de `crypt`, `dwarf`, `sewer`, `dragon` sur 2 seeds **calculé sur la base `3258d2a` avant toute modification de cette tâche**, et vérifie qu'il ne change pas.
- [ ] **Step 2 :** lancer → FAIL.
- [ ] **Step 3 :** implémenter.
- [ ] **Step 4 :** images du point d'arrêt (script hors dépôt) : le plan `seed=theme, roomCount=12, roomShapes=varied` en encre tissée dans chacun des 7 thèmes (`apercus-prototype/etape5b-theme-<id>.png`), `cave` et `mine` aussi en mode `cavern` (`etape5b-forme-caverne-<id>.png`), et un zoom à 59 px par case sur `temple` et `wizard`. Les regarder et corriger ce qui cloche (salles vides, objets qui se chevauchent, symboles illisibles).
- [ ] **Step 5 :** suite complète, `tsc` ; commit.

**⏸ Point d'arrêt :** planches d'objets et images des 7 thèmes montrées à l'utilisateur avant la tâche 3.

### Task 3 : Vérification navigateur et finitions

**Files :**
- Modify : selon les constats (aucun fichier imposé)

- [ ] **Step 1 :** Vite séparé sur le port 5199 (`npx vite --port 5199 --strictPort --bypass-lock`), arrêté par son PID ; Chromium headless par DevTools. Contrôler : le menu Thème liste Aucun puis les 11 thèmes dans l'ordre ; pour chacun des 7 nouveaux, le plan se dessine, le menu de fonction s'ouvre et liste toutes les fonctions du thème, un choix change le décor et l'URL ; l'état À l'abandon et l'état Toiles s'appliquent ; export PDF Plan MJ avec la page Légende (noms du thème) et une salle par page. Captures `apercus-prototype/etape5b-ui-*.png`.
- [ ] **Step 2 :** corriger ce qui est trouvé, avec test quand c'est testable.
- [ ] **Step 3 :** suite complète, `tsc` ; commit.
