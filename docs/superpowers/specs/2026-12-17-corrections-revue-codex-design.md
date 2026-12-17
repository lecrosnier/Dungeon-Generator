# Corrections de la revue Codex — conception courte

Source : `docs/revue-code-2026-12-17.md` (revue du commit `d183909`). Décision de l'utilisateur : corriger les points P1 et P2 1 à 5 sur une branche dédiée ; le clavier (P2 3 de la revue) et les « améliorations de fond » font l'objet d'étapes séparées.

## Approches

Une seule raisonnable : corriger chaque défaut là où il naît, avec un test qui le reproduit d'abord. Pour la symétrie de l'étage, deux voies étaient possibles :
- A. régénérer l'étage en symétrique quand le niveau du dessous le devient (contredit « un changement ne redessine pas les autres niveaux ») ;
- **B. (retenue par l'utilisateur)** laisser l'étage tel quel et rendre toutes les opérations cohérentes avec ce choix.

## Corrections

1. **Tuiles du PDF grand format.** Une tuile est imprimée dès qu'elle contient quelque chose de dessiné : sol, roche hachurée, mais aussi le décor extérieur (herbe, dallage, terre battue, arbres, y compris 2×2). Test : pour un château symétrique en extérieur (seed `review`, 30 salles, Herbe, cases de 40 mm, A4), chaque arbre visible sur le plan d'assemblage est entièrement couvert par les tuiles imprimées. Un donjon souterrain garde exactement les mêmes tuiles qu'aujourd'hui.
2. **Seed vide d'un niveau.** Une seed de niveau vide (`e1.seed=`) est traitée comme absente : elle est dérivée de celle du rez-de-chaussée. Une seed vide au rez-de-chaussée garde le comportement actuel de l'application (seed tirée au hasard). Si le calcul de la vue initiale échoue malgré tout, l'application monte quand même le panneau sur un donjon par défaut et affiche un message, au lieu de rester bloquée. Tests : seeds absentes, vides et explicites sur les niveaux secondaires ; lien qui échoue → panneau présent.
3. **Symétrie de l'étage (B).** Un étage n'est jamais forcé en symétrique par une opération autre que son propre réglage :
   - rendre symétrique le niveau du dessous ne change pas l'étage ;
   - « Nouveau donjon » garde la symétrie de chaque étage telle qu'elle est (il ne réapplique pas la règle d'ajout) ;
   - un nouvel étage ajouté au-dessus d'un niveau symétrique reste symétrique par défaut (règle d'ajout inchangée) ;
   - la case « Symétrique » d'un étage n'est plus verrouillée : le MJ choisit. Un étage non symétrique au-dessus d'un bâtiment symétrique reste contenu dans son contour figé.
   - Tests : la séquence de la revue (étage sur rez-de-chaussée classique, rez-de-chaussée → symétrique, puis Nouveau donjon) laisse l'étage classique ; un lien avec un étage classique au-dessus d'un niveau symétrique s'ouvre et se régénère à l'identique.
4. **Partage de zone entre escaliers.** Deux escaliers ne partagent une zone que s'ils sont tous deux des colimaçons. Un niveau qui devient Tour de sorcier et reçoit un nouvel escalier place celui-ci sur une zone libre si l'escalier existant n'est pas un colimaçon. Même règle pour le placement, les contraintes de génération et le rendu. Tests : la séquence de la revue (`seed=review&shapes=varied&round=3`, + sous-sol, rez-de-chaussée en Tour de sorcier, + étage) donne deux zones distinctes, dessinées chacune avec sa forme ; réouverture du lien identique.
5. **Entrée et contour figé.** Quand le contour du rez-de-chaussée est figé, le réglage « Entrée » est grisé et affiche le côté réel du bâtiment (pour un plan symétrique) ; le lien garde la valeur qu'il avait. Un rez-de-chaussée non figé garde le comportement actuel. Test de panneau.

## Contraintes

- Un donjon à un seul niveau reste identique octet pour octet (lien, plan, rendu, exports), sauf le point 1 en extérieur, qui ajoute des tuiles manquantes au PDF grand format.
- Déterministe ; textes via `t()` ; pas de nouvelle dépendance.
