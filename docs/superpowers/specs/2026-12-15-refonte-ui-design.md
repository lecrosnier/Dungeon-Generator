# Refonte de l'interface — conception

## 1. Intention

Le panneau de gauche est devenu trop chargé : une colonne de 300 px d'une trentaine de réglages, dont plusieurs grisés selon le mode.

La séance type de l'utilisateur tient en trois gestes :
1. régler le **nombre de salles**, qui fixe la durée de l'exploration ;
2. choisir l'**ambiance** ;
3. **changer de tirage** jusqu'à une configuration qui plaît.

Le reste est secondaire. La refonte met ces trois gestes sous la main et range tout le reste. Elle prépare aussi le multi-niveau, qui ajoutera plus tard un sélecteur d'étage dans le bloc du haut.

## 2. Buts, non-buts, anti-buts

**Buts**
- Un bloc du haut toujours visible : nombre de salles, lieu, case Symétrique, état, dessin, bouton « Autre tirage », retour au tirage précédent.
- Le choix du lieu propose sa forme de plan par défaut (§5), et la symétrie reste modifiable.
- Le reste est rangé dans trois volets repliables : Plan, Portes, Export.
- Un réglage sans effet dans le mode courant est masqué, pas grisé.
- L'aide des clics passe dans une bulle « ? » sur l'aperçu.

**Non-buts**
- Aucune bibliothèque d'interface (décision de l'utilisateur : approche A, réévaluée après le multi-niveau).
- Aucun changement du générateur, du rendu ni des exports. Pour un même lien, le plan et les fichiers exportés sont identiques octet pour octet.
- Pas de nouvelle clé dans le lien de partage.
- Pas encore de sélecteur d'étage.

**Anti-buts** (ce serait un échec même si ça fonctionne)
- Un ancien lien de partage qui ne s'ouvre plus à l'identique.
- Ouvrir un lien qui réapplique la forme par défaut du lieu et écrase les réglages du lien.
- Un réglage devenu introuvable.

## 3. Contraintes

- Interface en TypeScript sans bibliothèque, comme aujourd'hui. Les volets utilisent l'élément standard `<details>`.
- Tous les textes passent par `t()` (`src/i18n/fr.ts`).
- Le format du lien (`paramsToQuery`, `renderToQuery` et les retouches) est inchangé.
- Mise en page : au-delà de 800 px de large, panneau à gauche de 300 px ; en dessous, panneau au-dessus de l'aperçu, comme aujourd'hui.

## 4. Approches

- **A. Réorganiser le panneau actuel (retenue).** On réorganise le code existant (`src/ui/panel.ts`) : bloc du haut, volets `<details>`, petite table de formes par lieu, historique des tirages en mémoire. Pas de dépendance, et le lien, les exports et les retouches sont intacts.
- **B. Réécrire avec une bibliothèque (Preact, Svelte…).** L'état serait plus facile à gérer à grande taille, mais il faudrait tout réécrire et ajouter une dépendance. Les risques de régression sont nombreux pour un gain encore invisible. L'utilisateur la réévaluera après le multi-niveau.
- **C. Deux modes, Simple et Expert.** C'est le même confort que les volets de A, avec deux présentations à maintenir. Écartée.

## 5. Forme de plan par défaut de chaque lieu

Choisir un lieu dans le menu **applique sa forme par défaut**. Les sept réglages de forme du plan sont écrasés : formes des salles, symétrique, emprise, salles rondes, grandes salles (nombre et taille), connexion préférée.

Les autres réglages ne bougent pas : nombre de salles, entrée, boucles, nombre de couloirs, portes, rendu, export.

| Lieu | Formes | Symétrique | Emprise | Salles rondes | Grandes salles | Connexion |
|---|---|---|---|---|---|---|
| Château | rect | oui | auto | auto | 0 | couloir |
| Temple | varied | oui | t | auto | 0 | couloir |
| Demeure elfique | varied | oui | auto | auto | 0 | couloir |
| Crypte | varied | oui | cross | auto | 0 | couloir |
| Forteresse naine | rect | non | auto | auto | 0 | couloir |
| Égouts | rect | non | auto | auto | 0 | couloir |
| Tour de sorcier | varied | non | auto | 3 | 0 | couloir |
| Mine | mixed | non | auto | auto | 0 | couloir |
| Repaire gobelin | mixed | non | auto | auto | 0 | couloir |
| Antre de dragon | caves | non | auto | auto | 1, très grande | couloir |
| Caverne | cavern | non | auto | auto | 0 | couloir |
| Aucun | *rien n'est changé* | | | | | |

Les valeurs non listées par l'utilisateur, comme la connexion et les tailles, sont mon choix, pris pour ne surprendre personne.

**Règles :**
- La forme est appliquée **seulement quand l'utilisateur change le lieu dans le menu**. Elle n'est jamais appliquée à l'ouverture d'un lien, ni quand le lieu vient d'un lien.
- Tout reste modifiable ensuite, dans le volet Plan ou avec la case Symétrique.
- *Mon choix :* rechoisir le lieu déjà sélectionné ne réapplique rien (le menu ne signale aucun changement) ; pour revenir à la forme par défaut, on passe par un autre lieu.
- La table est une donnée pure et testée : `PLACE_PLAN_PRESETS` dans `src/ui/placePresets.ts`. Elle donne un `Partial<GenerationParams>` par lieu.

## 6. Bloc du haut

Dans l'ordre :
1. **Nombre de salles** : le curseur actuel.
2. **Lieu** : le menu « Thème » actuel, renommé « Lieu ».
3. **Symétrique** : la case actuelle, juste sous le lieu. Elle est visible seulement quand les formes sont rect ou varied.
4. **État**.
5. **Dessin**.
6. **« ⟲ Autre tirage »**, gros bouton principal, et **◀** « Tirage précédent ».
7. **Ligne de seed**, en petit : « Seed : `<valeur>` » et un lien « modifier ». Ce lien fait apparaître le champ texte actuel, avec son comportement actuel (vide → seed aléatoire), et le bouton dé est supprimé.

**Historique des tirages :**
- Avant chaque « Autre tirage », la requête complète du lien courant (paramètres, rendu et retouches) est empilée dans une pile de 20 au maximum, en mémoire, pour la séance.
- ◀ dépile et rouvre exactement cette vue, retouches comprises, comme si on ouvrait ce lien. ◀ est désactivé quand la pile est vide.
- Les changements de réglage n'empilent rien. Seul « Autre tirage » empile.
- Module pur et testé : `src/ui/history.ts` (`pushDraw`, `popDraw`, plafond 20).
- *Mon choix :* « comme si on ouvrait ce lien » veut dire que la vue est recalculée sans garder la mémoire du plan précédent (`src/ui/app.ts` remet à zéro sa clé de plan et son dernier thème), sinon les retouches du tirage restauré seraient perdues.

## 7. Volets

Trois `<details>`, fermés par défaut. L'état ouvert ou fermé de chacun est mémorisé dans `localStorage` (clé `dg.panels`). Si `localStorage` est indisponible, ils restent fermés, sans erreur.

**Plan**, dans l'ordre :
- formes des salles ;
- emprise *(si symétrique)* ;
- entrée ;
- taux de boucles ;
- salles rondes ;
- grandes salles ;
- environnement *(si symétrique)* ;
- Décor ;
- grille et tracé de la grille ;
- roche grisée ;
- limites de zone *(si mode de grotte)* ;
- connexion préférée et nombre de couloirs, en dernier *(masqués en symétrique et en modes de grotte)*.

**Portes** : les pourcentages par type et les portes de passage *(masquées quand elles sont verrouillées aujourd'hui)*.

**Export** : le contenu actuel de `exportPanel.ts`, sans changement.

## 8. Masqué plutôt que grisé

- Un réglage **sans effet dans le mode courant** est masqué (attribut `hidden` sur son champ complet, libellé compris). Ce sont exactement les cas grisés aujourd'hui par `lockedInShapes` et la symétrie, plus « limites de zone » hors des modes de grotte.
- Un réglage **dépendant d'un « Auto »** reste visible et grisé, car l'utilisateur comprend pourquoi. C'est le cas du nombre de salles rondes quand « Auto » est coché, du nombre de couloirs en Auto, de la taille des grandes salles à 0 et du tracé de grille sans grille.
- La décision « masqué ou non » est une fonction pure et testée : `panelVisibility(params, render) → Record<FieldId, boolean>`.

## 9. Aide des clics

Le paragraphe d'aide sous l'aperçu (`#preview-help`) devient une bulle :
- un bouton rond « ? » en bas à droite de l'aperçu ouvre ou ferme un petit encadré avec le même texte ;
- Échap ou un clic ailleurs le ferme ;
- le texte reste celui d'aujourd'hui, qui dépend du mode.

## 10. Ce qui ne change pas

- Le menu de fonction des salles, les clics sur les portes et les piliers.
- Les avertissements au-dessus de l'aperçu.
- Le rendu, les exports et le format du lien.

Le titre « Générateur de donjons » reste en tête du panneau.

## 11. Laissé au constructeur

- Le style visuel exact du bloc du haut : fond légèrement teinté et bouton principal coloré, comme dans la maquette `apercus-prototype/ui-maquette-volets-fermes.png`.
- Le découpage de `panel.ts` en fichiers.
- Les noms internes, sauf ceux fixés ici : `PLACE_PLAN_PRESETS`, `src/ui/placePresets.ts`, `src/ui/history.ts`, `panelVisibility`, la clé `dg.panels`.

## 12. Vérification

- **Tests unitaires :**
  - la table des formes, avec ses 11 lieux et « Aucun » qui ne change rien ;
  - l'historique : plafond, pile vide, retour exact ;
  - `panelVisibility` dans chaque mode.
- **Non-régression :** un ancien lien ouvre le même plan, le même rendu et les mêmes réglages qu'avant. Les tests de rendu et d'export existants passent inchangés.
- **Navigateur (port à part) :**
  - le bloc du haut ;
  - le changement de lieu qui applique sa forme ;
  - l'ouverture d'un lien qui ne l'applique pas ;
  - Autre tirage puis ◀ qui restaure la vue et ses retouches ;
  - les volets mémorisés après rechargement ;
  - les champs masqués selon le mode ;
  - la bulle « ? » ;
  - la mise en page étroite.

  Captures dans `apercus-prototype/ui-*.png`.
