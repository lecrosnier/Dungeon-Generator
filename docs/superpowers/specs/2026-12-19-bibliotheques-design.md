# Bibliothèques : rayonnages en travées — conception courte

## Intention
Une grande bibliothèque doit ressembler à une vraie : des rayonnages en rangées au milieu de la salle et une table de travail, et non une salle vide bordée d'étagères. Une petite bibliothèque garde ses rayonnages contre les murs (demande de l'utilisateur, 2026-12-19, validée avec un croquis, plus la variante « table au milieu, rayonnages tout autour »).

## Approches
- **Retenue : une règle de pose `stacks`** pour le rayonnage des trois salles « bibliothèque » (Tour de sorcier, Temple, Demeure elfique). Elle choisit la disposition selon la taille de la salle. Une seule règle, réutilisable par de futurs lieux (académie, archives).
- Écartée : des recettes différentes selon la taille, qui dupliquent les trois recettes et ne savent pas exprimer « rangées laissant la place à une table ».
- Écartée : réutiliser `row` (bancs d'église) tel quel, qui remplit toute la salle sans place pour la table ni rayonnages muraux.

## Comportement
- **Petite salle** (petit côté de l'emprise < 6 cases) : comme aujourd'hui, rayonnages contre les murs (`wall`), bureau au centre.
- **Grande salle** (petit côté ≥ 6) : une des deux variantes, tirée à pile ou face sur le flux de la salle :
  1. **Travées** : rangées de rayonnages parallèles au grand côté, au milieu de la salle (ni dos au mur), une allée d'au moins une case entre deux rangées et le long des murs ; une **table de travail** (`table`) dans un espace dégagé à un bout des travées.
  2. **Salle de lecture** : la **table** au centre de la salle, des rangées de rayonnages tout autour (au moins de part et d'autre de la table), une allée d'une case autour de la table.
  Dans les deux variantes, quelques rayonnages se posent aussi contre les murs restés libres.
- **Très grande salle** (facteur de taille ≥ 2) : plus de rangées ; jusqu'à deux tables.
- Les règles communes restent : ouvertures et leurs abords libres, passage entre les ouvertures, cartouche du numéro, piliers, eau, limite de densité `DECOR_DENSITY`, escaliers.
- **États** : À l'abandon → les rayonnages redeviennent désordonnés (règle `wall`, puis renversés/cassés comme aujourd'hui), comme les lits et cercueils. Occupé → poussés contre les murs (règle existante pour le mobilier). En activité, Araignées, Inondé → disposition ordonnée.
- Les autres salles avec quelques étagères (laboratoire, cabinet…) ne changent pas.

## Contraintes
- Plans sans thème : identiques octet pour octet. Seul le décor des salles « bibliothèque » change ; les empreintes de référence touchées sont mises à jour et listées dans le commit.
- Déterminisme : même seed, même disposition.
- Aucune nouvelle dépendance ; textes via `t()`.

## Laissé au réalisateur
Le détail géométrique (où commencent les rangées, quel bout reçoit la table, répartition des rayonnages muraux), tant que les tests ci-dessus et le rendu visuel tiennent.
