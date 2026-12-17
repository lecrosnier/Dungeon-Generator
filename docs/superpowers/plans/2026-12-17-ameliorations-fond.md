# Améliorations de fond — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Retouches conservées sans état global, recalcul différé pendant la saisie, version de Node et hébergement en sous-dossier.

**Architecture:** Trois changements indépendants dans l'interface et la configuration.

**Tech Stack:** TypeScript, Vite 8, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-ameliorations-fond-design.md`

## Global Constraints

- Aucun changement visible pour un donjon à un seul niveau ; `tests/regression.test.ts` et `tests/fixtures/exportSingleLevel.ts` inchangés.
- Textes via `t()` ; aucune nouvelle dépendance.
- `source ~/.nvm/nvm.sh` avant npx ; suite `npx vitest run --maxWorkers=4` ; `npx tsc --noEmit`.
- Commits en français terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Ne jamais toucher au Vite de l'utilisateur (port 5173) ni aux processus non lancés par soi.

## Review Focus

1. ◀ après une modification de niveau rend exactement l'état d'avant, retouches comprises → tâche 1.
2. Ajouter ou retirer un niveau garde les retouches des autres niveaux → tâche 1.
3. Un `change` arrivant pendant une attente de 150 ms recalcule une seule fois → tâche 2.

---

### Task 1: Retouches sans variables de module

**Files:** Modify `src/ui/app.ts` (`computeView`, `tryComputeView`, `startView`, fonctions `…Query`), `src/main.ts` (appels) ; Test `tests/app.test.ts`, `tests/ui-history.test.ts`.

- [ ] Tests : ouverture d'un lien multi-niveaux avec `pil`/`dk`/`fn` sur deux niveaux → tout est lu ; modification d'un réglage de plan du niveau 0 avec `previous` → retouches du niveau 0 vidées, celles des autres gardées ; changement de lieu → seules les fonctions de ce niveau vidées ; ajout puis retrait d'un niveau → retouches des autres niveaux gardées ; ◀ (recalcul sans `previous` de la requête empilée) → état identique, retouches comprises ; un niveau dont les ancres d'escalier changent sans changement de réglages perd ses retouches ; deux appels successifs à `computeView` sans `previous` sur des requêtes différentes ne s'influencent pas (preuve qu'aucun état de module ne subsiste).
- [ ] Lancer → échecs.
- [ ] Implémenter `computeView(query: string, fallbackSeed: () => string, previous?: View): View` (et `tryComputeView` / `startView` alignés) ; identité de plan par niveau = `planKey(params)` + contour figé + ancres de génération (exposer depuis `src/core/stackOps.ts` une fonction pure `levelPlanIdentity(stack, gen, floor): string` si nécessaire) ; supprimer `lastPlanKeys`, `lastThemes` et l'option `fresh`.
- [ ] Verts ; suite et tsc. Commit « Interface : retouches conservées sans état global ».

### Task 2: Recalcul différé pendant la saisie

**Files:** Create `src/ui/schedule.ts` ; Modify `src/ui/panel.ts` (événements `input`/`change`), `src/main.ts` (court-circuit si la requête ne change pas) ; Test `tests/ui-schedule.test.ts`, `tests/panel-logic.test.ts`.

- [ ] Tests (minuteries simulées `vi.useFakeTimers`) : `createScheduler(ms = 150)` → plusieurs `input` en moins de 150 ms ⇒ un seul appel 150 ms après le dernier ; un `change` pendant l'attente ⇒ appel immédiat unique, l'attente annulée ; requête calculée identique à la vue affichée ⇒ ni recalcul ni remplacement de l'aperçu.
- [ ] Lancer → échecs.
- [ ] Implémenter `createScheduler(delayMs: number): { later(run: () => void): void; now(run: () => void): void; cancel(): void }` et l'utiliser dans le panneau pour les `input` (seed, curseurs) ; `change` passe par `now`.
- [ ] Verts ; suite et tsc. Commit « Interface : recalcul différé pendant la saisie ».

### Task 3: Version de Node et hébergement en sous-dossier

**Files:** Modify `package.json` (`engines`), `vite.config.ts` (`base: './'`), `README.md`.

- [ ] Lire `engines.node` dans `node_modules/vite/package.json` et `node_modules/vitest/package.json` ; déclarer dans `package.json` la contrainte la plus stricte, au moins 22.
- [ ] `base: './'` dans `vite.config.ts` ; `npm run build` puis vérifier que `dist/index.html` référence `./assets/…` ; servir `dist/` depuis un sous-dossier (ex. copie dans un dossier `sous/` du scratchpad, `npx vite preview --outDir … --port 5198 --strictPort` ou un serveur statique Node) et vérifier que la page se charge (code 200 sur les assets) ; arrêter le serveur par PID.
- [ ] README : version minimale de Node (même valeur que `engines`) et section « Mettre en ligne ».
- [ ] Suite et tsc. Commit « Configuration : version de Node et hébergement en sous-dossier ».
