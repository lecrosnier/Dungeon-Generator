# Générateur de donjons — Étape 2 : rendu encré, grille, formats et exports

*Document de conception — 2026-12-08. S'appuie sur l'étape 1 (`docs/superpowers/specs/2026-12-08-etape1-socle-design.md`), branche `etape-2-rendu` créée depuis `etape-1-socle`.*

## 1. Intention

L'utilisateur veut des plans utilisables à la table, dans l'esprit des plans OSR dessinés à la main (référence : les plans de modules Shadowdark à l'encre hachurée qu'il a fournis — on s'inspire du **genre** de rendu, on ne copie aucun plan). Deux usages d'impression coexistent :

- **le plan du MJ**, en format réduit, sur une page ;
- **le grand format pour figurines** (case de 1 pouce), soit le donjon entier découpé en pages à assembler, soit une salle à la fois à poser sur la table quand les joueurs y entrent.

S'y ajoutent un PNG pour table virtuelle (Foundry, Roll20) et un SVG.

Le style a été arrêté par prototypes successifs validés par l'utilisateur. Le code du prototype et les images validées sont dans `docs/superpowers/specs/etape2-references/` : **ils font foi pour l'aspect des deux styles encrés** (valeurs, proportions, algorithmes). La production n'a pas à reproduire les images trait pour trait : l'ordre des tirages aléatoires peut changer (générateurs par élément, §5.1) ; on compare l'aspect à l'œil.

**Point d'arrêt** : les styles Sobre et Plan bleu n'ont pas été prototypés. Une fois les quatre styles rendus, et avant de construire les exports, des images d'exemple des quatre styles sont montrées à l'utilisateur pour validation.

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs
- Un **moteur de rendu SVG unique** : passe de géométrie commune, puis styles interchangeables (§5.1–5.3).
- **Quatre styles** : Encre chaotique, Encre tissée, Sobre, Plan bleu (§5.3).
- **Options indépendantes du style** : roche grisée (oui/non), grille (aucune / carrés / hex), tracé de grille (pointillés / tirets) (§5.4).
- **Nouvelles portes** (battant + montants) et **entrée signalée** (§5.5).
- **Numéros de salles en cartouche** avec une police libre embarquée (§5.6).
- **Exports** : plan MJ (PDF 1 page), grand format en tuiles (PDF multipage), une salle par page (PDF multipage), PNG table virtuelle, SVG (§6).
- **Interface** : section « Rendu » et section « Export » dans le panneau ; paramètres de rendu dans l'URL (§7).

### Non-objectifs (étapes ultérieures)
- Formes de salles, grottes, types de portes (verrouillée, secrète, herse, arche) → étape 3.
- Multi-niveaux et escaliers → étape 4.
- Thèmes de décor (mobilier, toiles, eau…) → étape 5. Les petits débris au sol des styles encrés ne sont pas du décor de thème : ils font partie du style.
- Légende, feuille de clé, titre, rose des vents, échelle graphique → étape 6.
- Zoom/déplacement dans l'aperçu.

### Anti-objectifs
- **Un changement de style ou d'option de rendu qui modifie le plan** (salles, couloirs, portes, numérotation). Le rendu ne consomme jamais le flux aléatoire de la génération.
- **Un rendu non déterministe** : mêmes paramètres de génération + mêmes options de rendu ⇒ SVG identique, octet pour octet.
- **Un PDF en image** : le PDF reste vectoriel.
- **Des tuiles dont les coupes tombent au milieu d'une case** : les coupes du grand format suivent les lignes de la grille.
- **Un aperçu qui rame** à la saisie (§8).

## 3. Contraintes
- Dépendances ajoutées : `jspdf`, `svg2pdf.js` (dépendances d'exécution). Rien d'autre.
- Police des numéros : une police libre (licence OFL), **réduite aux chiffres 0–9** (sous-ensemble de quelques Ko, produit une fois avec `pyftsubset`, disponible sur la machine, et commité avec la licence). Elle est utilisée dans l'aperçu (`@font-face`), enregistrée dans jsPDF pour le PDF, et **embarquée en base64** dans les SVG et PNG exportés, pour un rendu identique partout. Choix de la police au développeur parmi les sans-serif grasses proches de la référence (ex. Montserrat ExtraBold).
- Navigateurs récents uniquement. Tout tourne côté client.
- Unités : toute la géométrie de rendu est en **cases** (1 case = 1 unité SVG). La conversion en millimètres ou en pixels n'intervient qu'à l'export.

## 4. Approches envisagées

| Approche | Principe | Pour | Contre |
|---|---|---|---|
| **A. Moteur SVG unique, exports dérivés** ✅ | Le même SVG sert à l'aperçu, au SVG exporté, au PNG (via canvas) et au PDF (jsPDF + svg2pdf.js, vectoriel). Chaque page de PDF = le même dessin recadré. | Un seul code par style ; PDF net ; découpage = recadrages. | PDF lent à produire pour un très grand donjon hachuré (quelques secondes) ; police à embarquer. |
| B. Tout en canvas | Dessin raster, PDF fait d'images. | Simple ; PNG immédiat. | PDF lourd et flou à l'impression ; rendu à refaire par résolution. |
| C. SVG pour l'aperçu, PDF dessiné directement | Deux moteurs de dessin. | PDF léger et rapide. | Chaque style écrit deux fois. |

**Choix de l'utilisateur : A.**

## 5. Rendu

### 5.1 Architecture
```
src/render/
  geometry.ts      passe commune : Level → RenderGeometry
  frame.ts         cadrage (boîte englobante + marge)
  styles/
    index.ts       registre des styles, type RenderStyle
    inkChaotic.ts  Encre chaotique
    inkWoven.ts    Encre tissée
    plain.ts       Sobre
    blueprint.ts   Plan bleu
  parts/           éléments partagés : murs, portes, cartouches, grille, débris, roche grisée
  svg.ts           renderLevel(level, options, view?) → string SVG
src/export/
  pages.ts         calcul des pages (plan MJ, tuiles, salles) — pur, testé
  pdf.ts           assemblage PDF (jsPDF + svg2pdf.js)
  png.ts           SVG → PNG via canvas
  download.ts      déclenchement du téléchargement
```
`renderLevel` reste une fonction pure (pas de DOM). `view` est un rectangle en cases qui recadre le dessin (page de tuile, salle) ; par défaut, le cadre complet (§5.2).

**Flux aléatoire du rendu** : `new Rng(seed).fork('render')`, plus des générateurs dérivés par élément quand l'ordre de dessin ne doit pas influencer le résultat (ex. décalage d'un sommet de tuile : `new Rng(\`${seed}:v:${x},${y}\`)` comme dans le prototype). Le rendu **ne doit pas dépendre de `view`** : une tuile ou une page de salle montre exactement les mêmes traits que le plan entier à cet endroit. Donc tout le dessin aléatoire est calculé sur le cadre complet, puis recadré (et non recalculé par page).

### 5.2 Passe de géométrie commune (`geometry.ts`)
À partir d'un `Level` :
- **Sol** : cases des salles, des couloirs et des portes.
- **Contours des murs** : boucles fermées le long des arêtes sol / non-sol, réduites à leurs sommets d'angle (algorithme du prototype). Un mur = un tracé continu, sans « nœuds » aux angles.
- **Distance au sol** de chaque case de roche (distance de Chebyshev, plafonnée).
- **Cases de roche à remplir** selon la règle du style (§5.3), avec la notion de **poche fermée** : composante connexe de cases à distance ≥ 3, qui ne touche pas le bord du cadre.
- **Cadre** : boîte englobante du sol + 3 cases de marge (de quoi contenir la bande de roche).

### 5.3 Styles
Valeurs de référence : `etape2-references/prototype-encre.ts` (épaisseurs en cases).

**Encre chaotique** — conservé tel que validé (`v3-chaotique-*.jpg`) :
- murs : contour noir de 0,30, sommets légèrement décalés (±0,045), sous-segments d'environ 0,8 case ;
- roche : cases à distance 1, et à distance 2 avec une probabilité de 0,6 ; dans chaque case, 3 paquets de 4 à 7 traits parallèles (écart 0,11, longueur 0,6–1,1, épaisseur 0,055, orientation aléatoire) ;
- débris au sol, grille, portes et cartouches communs (§5.4–5.6).

**Encre tissée** — style le plus proche de la référence (`v3-tisse-*.jpg`) :
- murs identiques à l'Encre chaotique ;
- roche : une tuile par case, polygone dont les coins sont décalés (±0,225) et **partagés entre tuiles voisines** (aucun trou) ; traits parallèles écartés de 0,18, épaisseur 0,085, orientation aléatoire par tuile, découpés à la tuile avec un léger débord (0,04) ;
- règle de remplissage : toujours jusqu'à **2 cases** du sol ; au-delà, seules les **petites poches fermées de 6 cases au plus** sont comblées ; le bord extérieur et le bord des grandes poches restent irréguliers (une case à distance 2 voisine de l'extérieur est gardée avec une probabilité de 0,55). La distance (2) et la taille maximale de poche (6) sont des constantes du style, faciles à ajuster.

**Sobre** — économe en encre : sol blanc, murs noirs de 0,15 sans décalage, bande de roche en aplat gris clair sur 1 case, pas de hachures ni de débris.

**Plan bleu** — façon plan old-school : tout le non-sol en bleu uni (`#3d6fb6` ou proche), sol blanc, murs dans un bleu plus soutenu, grille bleue claire, portes blanches cernées de bleu, cartouches blancs à trait bleu.

### 5.4 Options indépendantes du style
- **Roche grisée** (oui/non) : sous la roche, aplat gris `#c9c9c9` aux bords arrondis (un disque de rayon 0,85 par case remplie, comme le prototype). Sans effet sur le Plan bleu.
- **Grille** : aucune / carrés / hex. Toujours limitée au sol (découpe).
  - carrés : lignes sur les bords de cases ;
  - hex : hexagones à pointe en haut, de largeur 1 case entre côtés plats.
- **Tracé de grille** : pointillés (points ronds tous les 0,2 case, gris foncé) ou tirets (0,35 / 0,15, gris moyen). Le Plan bleu utilise les mêmes tracés, en bleu.
- **Défauts** : style Encre tissée, roche grisée non, grille carrés, tracé pointillés.

### 5.5 Portes et entrée
- **Porte normale** (validée, `v3-zoom-portes.jpg`) : deux montants noirs (0,17 × 0,72) ancrés dans le mur, un battant blanc (0,68 × 0,52) cerné d'un trait de 0,08, une ligne médiane de 0,045 ; tourné de 90° pour une porte dans un mur vertical.
- **Porte extérieure** : même dessin, plus une flèche à l'extérieur pointant vers l'entrée (comme sur les plans de référence).
- Couleurs adaptées par style (bleu pour le Plan bleu).

### 5.6 Cartouches de numéros
Rectangle blanc cerné (0,08), numéro dans la police embarquée, centré dans la salle (centre du rectangle de la salle). Largeur adaptée au nombre de chiffres. Couleur noire par défaut (bleue pour le Plan bleu).

### 5.7 Débris au sol (styles encrés)
Dans les cases de salle uniquement : petits cercles (probabilité 0,07 par case, rayon 0,06–0,14) et points (0,05). Jamais sous un cartouche ni une porte (le développeur décale ou supprime).

## 6. Exports

### 6.1 Formats de papier et marges
A4 (210 × 297 mm), A3 (297 × 420 mm), Letter (215,9 × 279,4 mm). Marge non imprimable : **6 mm** de chaque côté. Orientation choisie automatiquement quand elle n'est pas imposée (celle qui donne la plus grande échelle ou le moins de pages).

### 6.2 Pied de page
Le pied de page est **dans la zone imprimable** (sinon l'imprimante peut le couper) : une bande de **4 mm** réservée en bas de la zone imprimable, retirée de la hauteur disponible pour le dessin (plan MJ, tuiles, salles). Sur A4 portrait à 25,4 mm, cela laisse toujours 11 cases en hauteur. Chaque page de PDF y porte en petit : la seed, un résumé des paramètres et la version du générateur (ex. « seed abc · 12 salles · v1 »), et le repère de page (« A2 », « Salle 4 », « 3/12 »).

### 6.3 Plan du MJ (PDF, 1 page)
Le cadre complet, à l'échelle la plus grande qui tient dans la zone imprimable. Format au choix (défaut A4).

### 6.4 Grand format — donjon entier en tuiles (PDF multipage)
- **Taille de case** : 25,4 mm par défaut (1 pouce), modifiable (champ en mm, bornes 10–40).
- Chaque page montre un nombre entier de cases : `floor(largeur imprimable / taille de case)` en largeur et `floor((hauteur imprimable − 4 mm) / taille de case)` en hauteur. Avec une grille hex, les coupes suivent quand même les cases carrées : des hexagones peuvent être coupés au bord des pages (accepté). L'origine de la grille hex est le coin (0, 0) des coordonnées du niveau, pour que toutes les pages s'alignent. Les coupes tombent sur les lignes de grille. Pas de recouvrement entre pages.
- Repères : petits traits de coupe aux coins de la zone imprimée, et repère de tuile en lettres-chiffres (lignes A, B… ; colonnes 1, 2…).
- **Page 1 : plan d'assemblage** — le plan entier en miniature avec la grille des tuiles et leurs repères.
- Les tuiles entièrement vides (aucune case de sol ni de roche dessinée) sont omises et marquées comme telles sur le plan d'assemblage.
- Orientation : celle qui minimise le nombre de pages ; à égalité, portrait.

### 6.5 Grand format — une salle par page (PDF multipage)
- Une page par salle, dans l'ordre des numéros, même taille de case qu'en §6.4.
- **Cadrage** : le rectangle de la salle + 2 cases de marge de chaque côté (on voit les portes et le début des couloirs).
- **Masquage des alentours** (décision de l'utilisateur : **les deux en option**, case « Masquer les alentours », cochée par défaut — défaut choisi par le concepteur) :
  - **masqué** : seuls la salle, ses portes et les cases de couloir à 2 cases ou moins de ses portes sont du sol. La page est un **rendu complet d'un niveau réduit** à ce sol (et non un recadrage) : les couloirs coupés se referment par un mur, la roche est hachurée autour normalement. Les hachures de cette page diffèrent donc de celles du plan complet, c'est attendu. `renderLevel` accepte pour cela un filtre de sol optionnel ;
  - **non masqué** : simple recadrage du rendu complet (règle d'indépendance du §5.1).
- Si le cadre ne tient pas en portrait, passage en paysage ; s'il ne tient toujours pas, la salle est découpée en tuiles comme en §6.4 (« Salle 4 — 1/2 »).

### 6.6 PNG pour table virtuelle
Le cadre complet, sans marge papier. Résolution en **pixels par case** : 70, 100 (défaut) ou 140, ou une valeur libre (bornes 20–300). Grille désactivée par défaut pour cet export (les tables virtuelles ont la leur), modifiable. Si la taille résultante dépasse la limite des canvas du navigateur, message d'erreur explicite en français plutôt qu'une image vide.

### 6.7 SVG
Le SVG du cadre complet, avec la police des numéros **embarquée** (voir §3). Dimensions en cases dans le `viewBox`, et attributs `width`/`height` à 100 px par case.

### 6.8 Noms de fichiers
`donjon-<seed>-<type>.<ext>` avec la seed rendue sûre pour un nom de fichier (caractères non alphanumériques remplacés par `-`, tronquée à 40 caractères). Types : `plan-mj`, `grand-format`, `salles`, `vtt`, `plan`.

## 7. Interface
- Le panneau gagne deux sections sous la génération :
  - **Rendu** : style (liste), roche grisée (case), grille (aucune / carrés / hex), tracé (pointillés / tirets).
  - **Export** : type (Plan MJ PDF, Grand format PDF, Salles PDF, PNG table virtuelle, SVG), format de papier, taille de case (mm), pixels par case, grille dans le PNG ; bouton « Télécharger ».
- Seules les options pertinentes pour le type d'export choisi sont visibles.
- L'aperçu utilise le style et les options choisis.
- Les options de rendu vont dans l'URL (nouvelles clés, ex. `style`, `rock`, `grid`, `gline`) et suivent les mêmes règles que les paramètres de l'étape 1 (bornage, valeurs par défaut, aller-retour sans perte). Les options d'export n'y vont pas.
- Pendant la production d'un PDF : bouton désactivé et indication « Génération du PDF… » ; l'interface reste utilisable.
- Tous les textes via `t()`.

## 8. Performance
- Rendu SVG d'un donjon de 60 salles en Encre tissée : viser < 150 ms dans le navigateur. Au-delà, l'aperçu attend une courte pause dans la saisie (≈ 150 ms) avant de redessiner ; la génération elle-même reste immédiate.
- Production du PDF grand format d'un donjon de 60 salles : quelques secondes acceptables, sans bloquer l'interface plus d'une seconde d'affilée (découper le travail par page).

## 9. Tests
- **Déterminisme** : pour chaque style, même entrée ⇒ même SVG ; empreintes de référence par style (instantanés), à mettre à jour volontairement.
- **Indépendance** : changer de style ou d'option ne change pas `generate()` ; le rendu d'une `view` sans filtre de sol est identique au recadrage du rendu complet (mêmes éléments, mêmes coordonnées). Avec filtre de sol (page de salle masquée) : seules les cases du filtre sont du sol, les couloirs coupés sont fermés par un mur.
- **Géométrie** : contours fermés et cohérents avec le sol ; règle de remplissage de l'Encre tissée (distance 2, poches ≤ 6 comblées, grandes poches non) sur des niveaux construits à la main.
- **Pagination** (`pages.ts`, pur) : nombre de pages, orientation choisie, alignement des coupes sur la grille, tuiles vides omises, cadrage et masquage des pages de salle, découpage d'une salle trop grande.
- **Paramètres de rendu** : bornage et aller-retour URL.
- **PDF et PNG** : vérifiés à la main dans le navigateur (svg2pdf et canvas ont besoin d'un vrai DOM) ; le développeur décrit dans son rapport ce qu'il a ouvert et constaté. Les fonctions pures autour (pagination, noms de fichiers, pied de page) sont testées automatiquement.

## 10. Décisions de l'utilisateur
Direction de style = plans OSR encrés à la main ; conserver le style chaotique tel quel ; nouveau style plus fidèle (« tissé ») ; pas de trous dans les hachures, mais pas de grosses zones remplies : arrêt du remplissage à une distance donnée, petites poches comblées ; roche grisée en option ; grille pointillés et tirets en option ; portes validées ; approche A ; plan MJ + grand format (donjon entier et salle par salle) ; A4 par défaut, autres formats possibles ; PNG table virtuelle.

Décision après relecture : pages de salle avec masquage des alentours **en option** (les deux modes).

## 11. Choix du concepteur
- Styles Sobre et Plan bleu tels que décrits en §5.3 (non prototypés) — soumis au point d'arrêt du §1.
- Pied de page dans une bande de 4 mm de la zone imprimable ; police des chiffres embarquée partout ; aspect (et non pixels) fidèle au prototype ; hexagones coupés aux bords des tuiles acceptés.
- Masquage des alentours coché par défaut.
- Défauts du §5.4 (Encre tissée, sans roche grisée, carrés, pointillés).
- Marge non imprimable 6 mm ; pas de recouvrement entre tuiles ; plan d'assemblage en page 1 ; tuiles vides omises.
- Pages de salle : cadre salle + 2 cases.
- PNG : 100 px par case par défaut, grille désactivée par défaut.
- Flèche d'entrée à l'extérieur de la porte d'entrée.
- Cartouches noirs (la référence les a en rouge ; noir choisi pour l'impression).
- Pied de page avec seed, paramètres et version.

## 12. Laissé au développeur
Organisation interne des calques SVG, choix exact de la police OFL, nuances de bleu, implémentation du découpage du travail PDF, détails de mise en page du plan d'assemblage, rendu exact de la flèche d'entrée.
