# Générateur de donjons

**Des plans de donjon prêts à imprimer, en quelques clics.** Choisissez le nombre de salles et l'ambiance, puis relancez le tirage jusqu'à tomber sur le plan qui vous plaît. Chaque plan vient d'une *seed* : la même seed avec les mêmes réglages redonne toujours exactement le même donjon, et un simple lien suffit pour le partager.

![Relancer le tirage jusqu'au bon plan](docs/images/autre-tirage.gif)

- **11 lieux** : château, crypte, temple, mine, égouts, antre de dragon, tour de sorcier…
- **5 états** : en activité, à l'abandon, envahi par les araignées, inondé, occupé par des monstres.
- **4 dessins** : encre tissée, encre chaotique, sobre, plan bleu.
- Des bâtiments symétriques aux grottes naturelles, avec du mobilier propre à chaque salle.
- Des retouches à la souris : portes, piliers, fonction des salles.
- Des exports pour la table : PDF pour le MJ, grand format à l'échelle, une salle par page, image pour VTT, SVG.

## Galerie

| | | |
|:---:|:---:|:---:|
| ![Château symétrique sur herbe](docs/images/plan-chateau.png) | ![Caverne](docs/images/plan-caverne.png) | ![Égouts inondés](docs/images/plan-egouts.png) |
| Château symétrique, en extérieur | Caverne, encre chaotique | Égouts inondés |
| ![Crypte envahie par les araignées](docs/images/plan-crypte.png) | ![Forteresse naine en plan bleu](docs/images/plan-nains.png) | ![Repaire gobelin occupé](docs/images/plan-gobelins.png) |
| Crypte en croix, envahie par les araignées | Forteresse naine, plan bleu | Repaire gobelin occupé, dessin sobre |

## Installation rapide

Il faut [Node.js](https://nodejs.org/) 22 (ou plus récent) et Git.

```bash
git clone https://github.com/lecrosnier/Dungeon-Generator.git
cd Dungeon-Generator
npm install
npm run dev
```

Ouvrez ensuite l'adresse affichée dans le terminal (par défaut http://localhost:5173). Arrêtez le serveur avec `Ctrl+C`.

> Vous utilisez nvm ? Lancez `nvm use 22` avant `npm install`.

Pour une version statique, à héberger n'importe où :

```bash
npm run build     # produit le dossier dist/
npx vite preview  # sert dist/ sur http://localhost:4173
```

## Utilisation

![L'interface](docs/images/interface.png)

### Trouver son donjon en trois gestes

1. **Nombre de salles** : il fixe la durée de l'exploration, de 2 à 60 salles.
2. **Ambiance** : choisissez le **Lieu**, son **État** et le **Dessin**.
3. **⟲ Autre tirage**, jusqu'au bon plan. Le bouton **◀** revient au tirage précédent si vous êtes allé trop loin (20 tirages en mémoire).

La seed du plan affiché est indiquée sous le bouton. Le lien **modifier** permet d'en taper une pour retrouver un donjon précis.

### Le lieu donne la forme

Chaque lieu propose sa propre architecture : un château ou un temple est un bâtiment symétrique, une mine mêle galeries taillées et grottes, un antre de dragon est un chapelet de grottes autour d'une très grande salle. La case **Symétrique** reste modifiable, pour un château en désordre ou une forteresse naine bien ordonnée.

![Changer de lieu sur la même seed](docs/images/lieux.gif)

### L'état change le décor, pas le plan

Changer d'état garde exactement le même plan et ne fait que l'habiller autrement :

- **en activité** : stocks pleins, braseros et torches allumés ;
- **à l'abandon** : mobilier renversé ou cassé, fissures et gravats ;
- **envahi par les araignées** : nappes de toile autour d'un repaire, cocons ;
- **inondé** : l'eau monte avec la profondeur, des débris flottent ;
- **occupé par des monstres** : camps, butin entassé, barricades aux portes.

![Les cinq états sur la même mine](docs/images/etats.gif)

### Retoucher à la souris

Le bouton **?** en bas de l'aperçu rappelle les clics possibles :

- **une salle** : ajouter ou retirer des piliers ;
- **son numéro** : choisir la fonction de la salle dans une liste (armurerie, ossuaire, salle du trône…) ;
- **une porte ou un passage** : changer son type (normale, verrouillée, secrète, herse…).

Toutes les retouches sont enregistrées dans l'adresse de la page.

### Réglages avancés

Trois volets repliés gardent le panneau léger :

- **Plan** : formes des salles (rectangulaires, variées, grottes, caverne, mixte), emprise du bâtiment (rectangle, en T, en croix, en U), entrée, taux de boucles, grandes salles, salles rondes, environnement extérieur (herbe, dallage, terre battue), grille et teinte de la roche.
- **Portes** : proportion de portes verrouillées, secrètes, de herses et d'arches, et portes dans les couloirs.
- **Export** : type de fichier, papier et échelle.

Les réglages sans effet dans le mode courant sont masqués.

### Partager un donjon

L'adresse de la page contient tout : seed, réglages, ambiance et retouches. Copiez-la pour retrouver ou partager exactement le même plan.

### Exporter pour la table

Le volet **Export** télécharge le plan affiché, dans le dessin choisi :

| Export | Pour quoi faire |
|---|---|
| **Plan MJ** (PDF) | Le plan entier sur une page, suivi d'une légende avec la fonction de chaque salle. |
| **Grand format en tuiles** (PDF) | Le plan à l'échelle réelle (25,4 mm par case par défaut), découpé en pages à assembler, avec repères de coupe. |
| **Une salle par page** (PDF) | Chaque salle à l'échelle, à dévoiler aux joueurs au fil de l'exploration. |
| **Image pour VTT** (PNG) | Pour Foundry, Roll20 et les autres tables virtuelles (100 pixels par case par défaut). |
| **Plan vectoriel** (SVG) | Pour retoucher le plan dans un logiciel de dessin. |

Papiers A4, A3 et Letter. Chaque page porte en pied la seed et le nombre de salles.

![Plan MJ, légende et page de salle](docs/images/exports-pdf.png)

Le plan lui-même ne montre que les numéros des salles : vous pouvez le montrer aux joueurs sans leur dévoiler ce qui les attend.

## Développement

```bash
npm run dev      # serveur de développement (Vite)
npm test         # tests (Vitest)
npm run build    # vérification des types et build de production
```

Le projet est écrit en TypeScript, sans bibliothèque d'interface :

- `src/gen/` : génération des plans (salles, couloirs, grottes, bâtiments symétriques) ;
- `src/decor/` : lieux, états et placement du mobilier ;
- `src/render/` : dessin SVG dans les quatre styles ;
- `src/export/` : exports PDF, PNG et SVG ;
- `src/ui/` : panneau de réglages et retouches ;
- `tests/` : tests, dont des invariants vérifiés sur des centaines de plans.

Les conceptions et les plans de réalisation de chaque étape sont dans `docs/superpowers/specs/` et `docs/superpowers/plans/`.

<details>
<summary><strong>Paramètres d'adresse</strong></summary>

L'interface met l'adresse à jour à chaque changement. Les paramètres absents prennent leur valeur par défaut.

| Paramètre | Valeurs | Défaut |
|---|---|---|
| `seed` | texte | tiré au hasard |
| `rooms` | 2 à 60 | 12 |
| `shapes` | `rect`, `varied`, `caves`, `cavern`, `mixed` | `rect` |
| `sym` | `1` : bâtiment symétrique | non |
| `emp` | emprise : `auto`, `rect`, `t`, `croix`, `u` | `auto` |
| `entry` | `edge-s`, `edge-n`, `edge-e`, `edge-w`, `edge-any`, `center` | `edge-s` |
| `loops` | taux de boucles, 0 à 0,5 | 0,15 |
| `pref` | `corridor` ou `direct` | `corridor` |
| `corr` | `auto` ou nombre de couloirs | `auto` |
| `round` | `auto` ou nombre de salles rondes | `auto` |
| `big`, `bigs` | grandes salles (0 à 3) et leur taille (`l`, `xl`) | 0, `l` |
| `dl`, `ds`, `dp`, `da` | % de portes verrouillées, secrètes, herses, arches | 0 |
| `pd` | % de portes dans les couloirs, 0 à 100 | 0 |
| `th` | lieu : `castle`, `crypt`, `sewer`, `cave`, `temple`, `dwarf`, `goblin`, `dragon`, `wizard`, `mine`, `elven` | aucun |
| `et` | état : `active`, `ruined`, `webs`, `flooded`, `occupied` | `active` |
| `style` | `ink-woven`, `ink-chaotic`, `plain`, `blueprint` | `ink-woven` |
| `env` | extérieur : `herbe`, `dallage`, `terre` | souterrain |
| `dec` | `0` : sans mobilier | avec |
| `grid`, `gline` | grille `square`, `hex`, `none` ; tracé `dots`, `dashes` | `square`, `dots` |
| `rock` | `1` : roche grisée | `0` |
| `zb` | `1` : limites de zone marquées | discrètes |
| `pil`, `dk`, `fn` | retouches : piliers, portes, fonctions de salle | aucune |
| `v` | version du générateur (avertissement si elle diffère) | courante |

Exemple : `?seed=ossuaire&rooms=14&shapes=varied&sym=1&emp=croix&th=crypt&et=webs`

</details>

## Licence

[MIT](LICENSE)
