# Générateur de donjons

**Des plans de donjon prêts à imprimer, en quelques clics.** Choisissez le nombre de salles et l'ambiance, puis relancez le tirage jusqu'à tomber sur le plan qui vous plaît. Chaque plan vient d'une *seed* : la même seed avec les mêmes réglages redonne toujours exactement le même donjon, et un simple lien suffit pour le partager.

![Relancer le tirage jusqu'au bon plan](docs/images/autre-tirage.gif)

- **12 lieux** : château, crypte, temple, mine, égouts, antre de dragon, tour de sorcier, flottille indépendantiste…
- **6 états** : en activité, à l'abandon, envahi par les araignées, inondé, occupé par des monstres, sous blocus.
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

Il faut [Node.js](https://nodejs.org/) 22.12 ou plus récent (version paire : 22, 24, 26… ; les versions 23 et 25 ne sont pas prises en charge), et Git. Si ce n'est pas encore le cas, voir « Installer Node.js et Git sous Linux » plus bas.

```bash
git clone https://github.com/lecrosnier/Dungeon-Generator.git
cd Dungeon-Generator
npm install
npm run dev
```

Ouvrez ensuite l'adresse affichée dans le terminal (par défaut http://localhost:5173). Arrêtez le serveur avec `Ctrl+C`.

> Vous utilisez nvm ? Lancez `nvm use 22` avant `npm install`.

<details>
<summary>Installer Node.js et Git sous Linux</summary>

Vérifiez d'abord ce qui est déjà installé :

```bash
node --version   # doit afficher v22.12 ou plus récent (22, 24, 26…)
npm --version
git --version
```

**Git** : installez-le avec le gestionnaire de paquets de votre distribution.

```bash
sudo apt install git      # Debian, Ubuntu
sudo dnf install git      # Fedora
sudo pacman -S git        # Arch
```

**Node.js** : le plus simple est [nvm](https://github.com/nvm-sh/nvm). Il s'installe sans `sudo` et fournit une version récente quelle que soit la distribution.

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
```

Fermez puis rouvrez le terminal, et lancez :

```bash
nvm install 22
nvm use 22
node --version
```

Autres possibilités : le paquet `nodejs` de votre distribution (attention, sous Debian et Ubuntu il est souvent trop ancien, vérifiez avec `node --version`), ou les dépôts NodeSource et les binaires officiels de [nodejs.org](https://nodejs.org/).

Sous Windows et macOS, installez simplement Node.js depuis [nodejs.org](https://nodejs.org/) et Git depuis [git-scm.com](https://git-scm.com/).

</details>

Pour une version statique, à servir à la racine d'un site :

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

La **Flottille indépendantiste** propose un entrepôt de contrebande, un quai, une voilerie, une imprimerie, une cale sèche, un conseil des équipages et un magasin aux doubles fonds. L’aperçu interactif et le PDF **Plan MJ** dévoilent un réduit derrière le râtelier dès que l’emprise offre assez de place. Dans un plan serré, la cache reste intégrée au meuble. Les PDF **Grand format** et **Salles** ainsi que les images et SVG montrent le plan joueur.

![Changer de lieu sur la même seed](docs/images/lieux.gif)

### L'état change le décor, pas le plan

Changer d'état garde exactement le même plan et ne fait que l'habiller autrement :

- **en activité** : stocks pleins, éclairage adapté à la fonction de la salle ;
- **à l'abandon** : mobilier renversé ou cassé, fissures et gravats ;
- **envahi par les araignées** : nappes de toile autour d'un repaire, cocons ;
- **inondé** : l'eau monte avec la profondeur, des débris flottent ;
- **sous blocus** : stocks raréfiés, éclairage en service et table de rationnement dans l’entrepôt de la flottille ;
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

### Plusieurs niveaux

Un donjon peut compter jusqu'à cinq niveaux : le rez-de-chaussée, des étages au-dessus et des sous-sols en dessous.

![Trois niveaux, le rez-de-chaussée et ses deux escaliers](docs/images/niveaux.png)

- **Ajouter un niveau** : les boutons **+ étage** et **+ sous-sol**, au-dessus de l'aperçu, en ajoutent un en haut ou en bas de la pile. Le nouveau niveau reprend le lieu et l'état de son voisin ; un étage compte 60 % de ses salles (4 au moins), un sous-sol autant. Les niveaux existants ne bougent pas.
- **Changer de niveau** : un clic sur un onglet affiche ce niveau.
- **Retirer un niveau** : la croix de l'onglet. Seuls le niveau le plus haut et le plus bas se retirent ; le rez-de-chaussée reste toujours.

**Chaque niveau a ses propres réglages.** Le panneau, les volets **Plan** et **Portes** et les retouches à la souris s'appliquent au niveau affiché. Quelques réglages dépendent du niveau :

- **Entrée** n'existe qu'au rez-de-chaussée, seul niveau avec une porte vers l'extérieur ;
- **Environnement** est masqué sur un sous-sol ;
- un étage n'est jamais en grottes : les formes Grottes, Caverne et Mixte n'y sont pas proposées ;
- au-dessus d'un niveau symétrique, la case **Symétrique** est cochée et verrouillée ;
- l'emprise du bâtiment est fixée dès qu'il y a deux niveaux, pour que les plans se superposent.

**⟲ Autre tirage ou Nouveau donjon.** **⟲ Autre tirage** relance seulement le niveau affiché, avec une nouvelle seed, et n'efface que ses retouches. **Nouveau donjon**, sous la seed, relance tout : chaque niveau, les contours et les escaliers. Le bouton **◀** revient sur l'un comme sur l'autre, ainsi que sur l'ajout ou le retrait d'un niveau (20 états en mémoire).

**Escaliers.** Deux niveaux voisins sont reliés par un escalier, à la même place sur les deux plans. Chaque escalier porte une lettre, de haut en bas : **A▼** sur le niveau du haut, **A▲** sur celui du bas. Un clic sur l'escalier affiche le niveau où il mène. Sa forme suit le niveau du haut : escalier droit dans une cage dans un plan symétrique (vers un étage, de préférence un escalier d'honneur : deux cages en miroir), escalier droit dans une salle d'un plan taillé non symétrique, colimaçon dans une tour de sorcier, échelle dans un repaire gobelin ou un lieu à l'abandon, puits dans les grottes et la caverne, rampe dans une mine.

**Exports.** Tous les exports couvrent tous les niveaux, du plus haut au plus bas, et le pied de chaque page porte le nom du niveau :

- **Plan MJ** : une page de plan par niveau, puis une légende par niveau avec les fonctions des salles et les escaliers (« A▼ vers Rez-de-chaussée ») ;
- **Grand format en tuiles** : les tuiles de chaque niveau à la suite, chacun avec son plan d'assemblage ;
- **Une salle par page** : le titre porte le niveau, par exemple « Sous-sol 1 — 3. Caserne » ;
- **Image pour VTT** et **Plan vectoriel** : un fichier par niveau (`…-etage-1.png`, `…-rez-de-chaussee.png`…), tous de la même taille et avec la même origine, pour se superposer exactement dans une table virtuelle. Le navigateur peut demander l'autorisation de télécharger plusieurs fichiers.

Avec un seul niveau, rien ne change : même plan, mêmes exports, même adresse.

### Partager un donjon

L'adresse de la page contient tout : seed, réglages, ambiance et retouches, de chaque niveau. Copiez-la pour retrouver ou partager exactement le même plan.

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

**Plusieurs niveaux.** Un donjon à un seul niveau garde exactement l'adresse ci-dessus. Avec plusieurs niveaux, les paramètres sans préfixe décrivent le rez-de-chaussée et les réglages de dessin communs à tous (`style`, `grid`, `gline`, `rock`, `zb`), et s'ajoutent :

| Paramètre | Valeurs | Défaut |
|---|---|---|
| `nv` | niveaux présents, du plus haut au plus bas : `1,0,-1` (de 1 à 5 niveaux, le `0` toujours présent) | `0` |
| `lv` | niveau affiché à l'ouverture : `1`, `-1`… | `0` |
| `e1.…`, `s1.…` | réglages de l'étage 1, du sous-sol 1… : mêmes clés que ci-dessus (génération, `th`, `et`, `dec`, `env`, `pil`, `dk`, `fn`), précédées de la marque du niveau : `s1.rooms=14`, `e2.th=wizard` | ceux par défaut ; seed : celle du rez-de-chaussée suivie de la marque (`ossuaire-s1`) |
| `ct`, `e1.ct`… | contour figé d'un niveau : bandes d'un bâtiment symétrique `b:<côté>:<x>,<y>:<haut>x<demi-largeur>[x<cour>],…`, ou zone `z:<x>,<y>,<largeur>,<hauteur>` | aucun |
| `st` | escaliers, séparés par `;` : `<lettre>:<niveau du haut>:<niveau du bas>:<zone>[/<zone>][:<marques>]`, zone `x,y,largeur,hauteur` ; marques `p` (posé dans un plan existant) et `s` (colimaçon) | aucun |
| `kz`, `e1.kz`… | zones gardées d'escaliers retirés, un groupe par escalier séparé par `;`, zones séparées par `/`, `:s` pour un colimaçon | aucune |

Exemple : `?seed=donjon9&rooms=14&sym=1&th=castle&nv=0,-1&s1.rooms=14&s1.sym=1&s1.th=castle&s1.ct=b:s:-3,0:8x16,16x16x6&st=A:0:-1:1,10,3,3:p&lv=-1`

</details>

## Licence

[MIT](LICENSE)
