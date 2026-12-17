# Améliorations de fond — conception courte

Source : améliorations proposées par la revue de code du 2026-12-17. Décision de l'utilisateur : faire les points 1 à 3 sur une même branche, avant l'étape 4 (boss et clés). Les tests en vrai navigateur et l'accès au clavier sont reportés.

## Approches

Une seule raisonnable par point, dans le prolongement du code existant ; aucune nouvelle dépendance.

## 1. Conservation explicite des retouches

**Aujourd'hui** : `src/ui/app.ts` garde deux variables de module (`lastPlanKeys`, `lastThemes`) ; `computeView` les lit pour décider si les retouches (piliers, portes, fonctions) d'un niveau restent valables, et l'option `fresh` les remet à zéro.

**Demain** :
- `computeView(query, fallbackSeed, previous?: View)` : la vue précédente est passée explicitement ; plus aucune variable de module.
- **Identité du plan d'un niveau** : ses réglages de tracé (`planKey`), son contour figé et ses zones d'escalier imposées (les ancres réellement utilisées par sa génération). Les retouches d'un niveau sont gardées si son identité n'a pas changé depuis `previous`, ou s'il n'y a pas de `previous` pour ce niveau ; sinon elles sont vidées. Les fonctions sont en plus vidées si le lieu du niveau a changé.
- Trois situations, testées :
  - **ouverture d'un lien** (démarrage, lien collé) : pas de `previous`, toutes les retouches du lien sont lues ;
  - **retour arrière ◀** : l'état restauré est repris tel quel, retouches comprises (pas de `previous`) ;
  - **modification d'un niveau** (réglage, lieu, relance, ajout ou retrait d'un niveau) : `previous` = vue affichée ; seuls les niveaux dont l'identité a changé perdent leurs retouches.
- Le comportement visible ne change pas, sauf un cas corrigé : un niveau dont les escaliers imposés changent sans que ses réglages changent perd désormais ses retouches (elles pouvaient viser des salles qui n'existent plus).

## 2. Fluidité pendant la saisie

- Pendant qu'on tape une seed ou qu'on fait glisser un curseur (événements `input`), le recalcul attend une pause de **150 ms** ; un événement `change` (fin du glissement, Entrée) recalcule tout de suite et annule l'attente.
- Si le lien calculé est identique à celui de la vue affichée, rien n'est recalculé ni redessiné.
- Testé avec des minuteries simulées.

## 3. Version de Node et hébergement

- `package.json` déclare `engines.node` : la version minimale qu'exigent Vite et Vitest installés (lue dans leurs `package.json`), et au moins 22.
- La construction (`npm run build`) produit une application servable depuis un sous-dossier (chemins relatifs, `base: './'`) ; le serveur de développement ne change pas.
- README : version minimale de Node et courte section « Mettre en ligne » (dossier `dist/`, sous-dossier possible, exemple GitHub Pages).

## Contraintes

- Aucun changement visible pour un donjon à un seul niveau (lien, plan, rendu, exports) ; textes via `t()` ; aucune nouvelle dépendance.
