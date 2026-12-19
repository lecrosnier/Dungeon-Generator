# Bibliothèques en travées — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** règle de pose `stacks` : rayonnages contre les murs dans une petite bibliothèque, en travées ou autour d'une table centrale dans une grande.
**Architecture:** nouvelle valeur de `Rule` (`src/decor/types.ts`), traitée dans `placeItem` (`src/decor/place.ts`) avec une méthode `RoomPlacer.placeStacks` ; recettes `library` de `wizard.ts`, `temple.ts`, `elven.ts` ; `stateRecipe` (états).
**Spec:** docs/superpowers/specs/2026-12-19-bibliotheques-design.md

## Global Constraints
- Plans sans thème identiques octet pour octet (`tests/regression.test.ts`, `tests/fixtures/exportSingleLevel.ts`) ; seules les empreintes avec bibliothèque peuvent changer, listées dans le commit.
- Seuil « grande » : petit côté de l'emprise ≥ 6 cases. Variante tirée à 50/50 sur le flux de la salle.
- `source ~/.nvm/nvm.sh` ; `npx vitest run --maxWorkers=4` ; `npx tsc --noEmit`.
- Commits en français terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
- Salle en forme (rotonde, octogone, L) de petit côté ≥ 6 : pas de rangée qui coupe le passage entre les ouvertures.
- Salle avec piliers ou escalier : les rangées les évitent sans planter.
- Très grande salle : deux tables au plus, densité respectée.
- État À l'abandon / Occupé : plus de rangées au milieu.

### Task 1: règle `stacks`

**Files:** Modify `src/decor/types.ts`, `src/decor/place.ts`, `src/decor/themes/{wizard,temple,elven}.ts`, `src/decor/place.ts` (`stateRecipe`) ; Test `tests/decor-library.test.ts` (nouveau).

- [ ] Tests : (a) bibliothèque de petit côté 5 → chaque rayonnage a son dos contre un mur ; (b) bibliothèque 12×8, variante travées → ≥ 2 rangées de rayonnages dont aucun ne touche un mur, parallèles au grand côté, une case d'écart au moins entre rangées, et une `table` posée ; (c) même salle, variante salle de lecture → `table` à ≤ 1,5 case du centre, rayonnages hors murs des deux côtés opposés de la table ; (d) sur 200 seeds de grandes bibliothèques, les deux variantes apparaissent et les ouvertures restent reliées ; (e) très grande salle → 1 ou 2 tables ; (f) état `ruined` et `occupied` → aucun rayonnage hors mur ; (g) même seed → même disposition.
- [ ] Lancer → échecs.
- [ ] Implémenter : `Rule` gagne `'stacks'` ; `placeItem` : petit côté < 6 → comme `wall` ; sinon `placer.placeStacks(prop, n, allowed, variant)` qui pose rangées + table(s) + rayonnages muraux ; recettes `library` : rayonnage en `stacks` (nombre : `[5, 10]` en petite salle, rempli jusqu'à la densité en grande), table de travail gérée par la règle (le `desk` central ne s'ajoute qu'en petite salle) ; `stateRecipe` : `stacks` → `wall` pour `ruined` (comme `wall-row`) et `occupied`.
- [ ] Verts ; suite et tsc ; mettre à jour les empreintes de référence touchées en les listant.
- [ ] Images : une grande bibliothèque par variante, une petite, une à l'abandon (Tour de sorcier, encre tissée) dans `apercus-prototype/bibliotheques-*.png` (captures Chromium sous `~/snap/chromium/common/`).
- [ ] Commit « Décor : bibliothèques en travées ».
