# Corrections de la revue Codex — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corriger les cinq défauts confirmés de la revue Codex du 2026-12-17.

**Architecture:** Corrections locales, chacune avec un test qui reproduit d'abord le défaut.

**Tech Stack:** TypeScript, Vite 8, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-corrections-revue-codex-design.md` (source : `docs/revue-code-2026-12-17.md`)

## Global Constraints

- Un donjon à un seul niveau reste identique octet pour octet (lien, plan, rendu, exports) ; seule exception : le PDF grand format en extérieur gagne les tuiles qui contiennent du décor.
- `tests/regression.test.ts` et `tests/fixtures/exportSingleLevel.ts` inchangés (sauf ajout justifié d'un cas extérieur au point 1).
- Déterministe ; textes via `t()` (`src/i18n/fr.ts`) ; aucune nouvelle dépendance.
- Suite complète : `npx vitest run --maxWorkers=4` ; `npx tsc --noEmit`. `source ~/.nvm/nvm.sh` avant npx.
- Commits en français terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Ne jamais toucher au Vite de l'utilisateur (port 5173) ni aux processus non lancés par soi.

## Review Focus

1. Un ancien lien multi-niveaux (étage symétrique sur rez-de-chaussée symétrique, colimaçons partagés d'une tour) s'ouvre et se régénère à l'identique après les points 3 et 4 → tests dans les tâches 3 et 4.
2. Un lien dont la vue initiale échoue pour une autre raison qu'une seed vide laisse quand même le panneau utilisable → test dans la tâche 2.
3. Un donjon souterrain garde exactement les mêmes tuiles grand format → test dans la tâche 1.

---

### Task 1: Tuiles du PDF grand format et décor extérieur

**Files:** Modify `src/export/pdf.ts` (~L96, `isDrawn`), au besoin `src/render/parts/exterior.ts` (exposer les cases couvertes par le décor extérieur) ; Test `tests/pages.test.ts` ou `tests/export-levels.test.ts`.

- [ ] Test : seed `review`, château symétrique 30 salles, environnement Herbe, A4, cases 40 mm : chaque arbre (1×1 et 2×2) visible sur le plan d'assemblage est entièrement couvert par l'union des tuiles imprimées ; même vérification pour les cases de dallage. Test : un donjon souterrain (10 seeds) garde exactement la même liste de tuiles qu'avant.
- [ ] Lancer → le premier test échoue.
- [ ] Implémenter : `isDrawn` vrai aussi pour toute case couverte par le décor extérieur effectivement dessiné (même source que le rendu, pas une estimation séparée).
- [ ] Tests verts, suite complète et tsc verts. Commit « Grand format : les tuiles couvrent le décor extérieur ».

### Task 2: Seed de niveau vide et démarrage robuste

**Files:** Modify `src/core/stackQuery.ts` (~L200), `src/main.ts` (~L138), `src/i18n/fr.ts` ; Test `tests/stack-query.test.ts`, `tests/app.test.ts` ou `tests/app-render-failure.test.ts`.

- [ ] Tests : `seed=test&nv=1,0&e1.seed=` → l'étage reçoit la seed dérivée `test-e1` et `generateStack` ne lève pas ; seed absente → idem ; seed explicite conservée ; aller-retour du lien sans `e1.seed=` vide. Test de démarrage : si le calcul de la vue initiale lève, le panneau est monté sur un donjon par défaut et un message (clé i18n nouvelle, par ex. `message.linkInvalid`) est affiché.
- [ ] Lancer → échecs.
- [ ] Implémenter : seed vide = absente pour les niveaux ≠ 0 ; repli au démarrage sur `computeView('')` (ou équivalent existant) avec le message.
- [ ] Verts ; suite et tsc. Commit « Lien : seed de niveau vide dérivée, démarrage jamais bloqué ».

### Task 3: Symétrie de l'étage cohérente (choix B)

**Files:** Modify `src/core/stackOps.ts` (`newDungeon` ~L237, `insertLevel`), `src/ui/panel.ts` (`panelLevel` ~L74, `symmetricLocked`) ; Test `tests/stack-ops.test.ts`, `tests/panel-logic.test.ts`.

- [ ] Tests : séquence de la revue (seed `review`, + étage sur rez-de-chaussée classique, rez-de-chaussée → symétrique, puis `newDungeon`) → l'étage reste non symétrique à chaque étape ; un nouvel étage ajouté au-dessus d'un niveau symétrique est symétrique par défaut ; un lien avec un étage classique au-dessus d'un niveau symétrique se régénère à l'identique et l'étage reste contenu dans le contour figé du dessous (`checkStackInvariants`) ; `panelLevel` ne verrouille plus « Symétrique ».
- [ ] Lancer → échecs.
- [ ] Implémenter : `newDungeon` reconstruit les étages avec leurs propres réglages de symétrie (la règle « symétrique par défaut » ne s'applique qu'à un niveau nouvellement ajouté par l'utilisateur) ; retirer le verrouillage du panneau (supprimer `symmetricLocked` ou le laisser à faux, au choix, en nettoyant ses usages).
- [ ] Verts ; suite et tsc. Commit « Multi-niveaux : la symétrie d'un étage ne dépend que de son propre réglage ».

### Task 4: Partage de zone réservé aux colimaçons

**Files:** Modify `src/gen/stairPlacement.ts` (~L71), `src/core/stackOps.ts` (contraintes : zone partagée), `src/render/parts/stairs.ts` (~L128, fusion des symboles) ; Test `tests/stack-ops.test.ts`, `tests/render-stairs.test.ts`.

- [ ] Tests : séquence de la revue (`seed=review&shapes=varied&round=3`, + sous-sol, rez-de-chaussée → Tour de sorcier, + étage) → les deux escaliers du rez-de-chaussée ont des zones distinctes, chacun dessiné avec sa propre forme ; aller-retour du lien identique ; une tour sur 3 niveaux créée en Tour de sorcier dès le départ partage toujours un même colimaçon (non-régression) ; `checkStackInvariants` vert.
- [ ] Lancer → échec.
- [ ] Implémenter : la reprise de `existing` n'a lieu que si l'escalier existant porte `spiral` ; le rendu ne fusionne deux extrémités que si les deux sont des colimaçons.
- [ ] Verts ; suite et tsc. Commit « Multi-niveaux : seuls deux colimaçons partagent une zone ».

### Task 5: Entrée grisée quand le contour est figé

**Files:** Modify `src/ui/panel.ts` (~L85, `levelVisibility`, ~L332 et ~L364), `src/i18n/fr.ts` ; Test `tests/panel-logic.test.ts`.

- [ ] Tests : rez-de-chaussée symétrique au contour figé → « Entrée » est grisé et affiche le côté réel du bâtiment (côté du contour figé, traduit en `edge-n|s|e|w`) ; rez-de-chaussée non figé → comportement actuel ; le lien garde sa valeur `entry`.
- [ ] Lancer → échec.
- [ ] Implémenter.
- [ ] Verts ; suite et tsc. Commit « Panneau : Entrée grisée quand le contour du rez-de-chaussée est figé ».
