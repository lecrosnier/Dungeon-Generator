# Lieux et états — conception

## 1. Intention

L'utilisateur trouve qu'on confond deux choses : le **lieu** (temple, égouts, forteresse) et son **état** (à l'abandon…). Plusieurs noms de thèmes portent un état (« Temple abandonné », « Mine abandonnée », « Égouts inondés », « Ruines elfiques »). Pourtant un temple peut être en activité, et une demeure elfe peut être habitée. Il faut donc séparer les deux : **le lieu ne dit rien de son état**.

L'état ne doit plus se poser par-dessus le décor : il doit en **modifier l'agencement**. Par exemple, une mine en activité est en bon état et ses dépôts débordent de minerai, alors qu'à l'abandon ses stocks sont vides et son mobilier cassé. L'utilisateur insiste sur la **densité** des objets et sur leur **état** (intact, renversé, cassé). Les états abandonnés gagnent des **fissures au sol, petites** : au plus une case chacune.

Ce chantier passe avant la refonte de l'interface, qui suivra : il fixe les réglages de la future section « Ambiance ».

## 2. Buts, non-buts, anti-buts

**Buts**
- Des noms de lieux neutres, et des fonctions de salle neutres.
- Cinq états qui modifient le décor de toutes les salles : En activité, À l'abandon, Envahi par les araignées, Inondé, Occupé par des monstres.
- « Épuré » n'est plus un état : il devient une case « Décor ».
- Le réglage « Style » devient « Dessin ».
- Les liens de partage existants restent valides.

**Non-buts**
- La refonte du panneau. On garde le panneau actuel ; seuls les libellés et les menus changent.
- Un état différent par salle.
- Des monstres ou des personnages dessinés.

**Anti-buts** (ce qui serait un échec, même si ça marche)
- Un décor qui bouche une porte, couvre un numéro ou dépasse la densité maximale.
- Des fissures grandes ou envahissantes.
- Un état qui modifie le tracé du plan (salles, couloirs, portes).

## 3. Approches

- **A. Étiquettes sur les objets et effets par état (choisie).** Chaque objet porte une étiquette : stock, mobilier, éclairage ou autre. Chaque état est une liste d'effets appliqués aux étiquettes et aux salles. Tout s'écrit une seule fois pour les 11 thèmes.
- **B. Une recette par thème et par état (écartée).** Il faudrait 11 × 5 recettes à écrire et à tenir à jour, ce qui est ingérable.

## 4. Noms

**Lieux.** Seuls les libellés changent ; les identifiants internes (`temple`, `mine`, `sewer`, `elven`) restent.

| Ancien | Nouveau |
|---|---|
| Temple abandonné | Temple |
| Mine abandonnée | Mine |
| Égouts inondés | Égouts |
| Ruines elfiques | Demeure elfique |

Les autres lieux gardent leur nom. Dans les égouts, l'eau propre aux fonctions (citerne, collecteur, couloirs) reste : elle fait partie du lieu et non de son état.

**Fonctions.** Une fonction dont le nom suppose une ruine devient neutre ; seul le libellé change, l'identifiant reste. Cas connu : « Puits effondré » devient « Puits de mine ». Le constructeur passe en revue les 11 thèmes et liste dans son rapport toute autre fonction renommée. « Filon maudit » reste : la malédiction ne dit rien de l'état.

**Réglages**
- Le libellé « Style » devient « Dessin ». Les valeurs ne changent pas.
- Le menu « État » propose, dans cet ordre : En activité (par défaut), À l'abandon, Envahi par les araignées, Inondé, Occupé par des monstres.
- Une nouvelle case « Décor », cochée par défaut, se trouve près du menu « État ». Décochée, aucun objet n'est dessiné, ni fissure, ni eau d'état, ni toile ; l'eau propre aux égouts reste.

## 5. Modèle et lien de partage

- `StateId = 'active' | 'ruined' | 'webs' | 'flooded' | 'occupied'`. `'active'` est la valeur par défaut et n'apparaît pas dans le lien.
- `RenderOptions.decor: boolean`, vrai par défaut ; le lien porte `dec=0` quand la case est décochée.
- Clés du lien : `et=ruined|webs|flooded|occupied`.
- **Liens anciens**
  - `et=bare` se lit comme `active` + `dec=0`.
  - `et=classic` (jamais écrit, mais tolérable) se lit comme `active`.
  - Une valeur inconnue se lit comme `active`.
- **Plans existants**
  - Sans thème et dans l'état par défaut, le rendu reste identique octet pour octet.
  - Avec un thème, le rendu de l'état par défaut change, puisque « En activité » remplit les stocks et allume l'éclairage. C'est un changement accepté par l'utilisateur ; les empreintes de régression touchées sont mises à jour et listées.
- Le décor reste tiré sur `fork('decor')`. Chaque effet d'état a son propre sous-flux (`fork('state').fork('<effet>')`), pour qu'un effet n'en décale pas un autre. Le tracé du plan ne change jamais.

## 6. Étiquettes

Chaque objet reçoit une étiquette, dans une table unique par identifiant d'objet (et non par recette) :
- **stock** : minerai, tonneaux, caisses, sacs, livres, tas de pièces…
- **mobilier** : tables, lits, couchages, étagères, bancs, bibliothèques, râteliers…
- **éclairage** : braseros, bougies, torches.
- **autre** : le reste (statues, autels, sarcophages, gouffre, arbres…). Ces objets ne sont ni vidés, ni renversés.

Le constructeur classe tous les objets existants et donne la table complète dans son rapport.

## 7. Effets des états

Ces règles valent pour tous les états :
- la densité maximale actuelle (50 % des cases libres) n'est jamais dépassée ;
- les abords des ouvertures et le passage entre elles restent libres ;
- le numéro n'est jamais couvert ;
- les fissures et l'eau sont dessinées sous les objets.

Les proportions ci-dessous sont des valeurs de départ, à régler au point d'arrêt.

| | En activité | À l'abandon | Envahi par les araignées | Inondé | Occupé par des monstres |
|---|---|---|---|---|---|
| Objets gardés | tous | ~60 % | ~70 % | ~70 % | tous |
| Stocks | **pleins** : quantités ×1,5 dans la limite de densité ; tas plus gros (« débordant ») | presque vides : un petit reste (« quelques pépites ») ou rien | vides (restes) | noyés avec le reste | **pillés** : retirés, remplacés par des tas de butin |
| Mobilier | intact, rangé | ~60 % renversé ou cassé | ~45 % renversé | à demi immergé selon la profondeur | repoussé contre les murs, ~50 % cassé ; couchages en partie jetés |
| Ajouts | éclairage allumé (torches aux murs, braseros où il y a la place) ; wagonnets sur de courts rails dans la mine | **fissures** ; gravats (comme aujourd'hui) ; un éboulis franchissable dans un couloir | toiles et nappes (comme aujourd'hui), cocons, ossements | eau en paliers, débris flottants | feux de camp avec couchages en fourrure, ossements, tas de butin, **barricades** de planches à deux portes |

**Fissures (À l'abandon).** Elles sont petites : chacune tient dans une case au plus, en traits fins ramifiés. Elles sont plus nombreuses et éparpillées, environ une pour 6 cases libres, dans les salles et dans les couloirs. Elles passent sous les objets et ne touchent pas les numéros.

**Éboulis (À l'abandon).** Il y en a un par plan, dans un couloir d'au moins 4 cases. Il couvre jusqu'à 3 cases et laisse un passage étroit le long d'une paroi : il reste franchissable et ne coupe jamais l'accès. *(Mon choix, validé sur la maquette.)*

**Eau (Inondé)**
- La profondeur suit la distance de marche depuis l'entrée, en trois paliers : flaques près de l'entrée, puis eau peu profonde, puis salles noyées au fond.
- Le niveau est uniforme dans une salle.
- Les contours suivent les murs, et les bords des flaques sont arrondis, pas en escalier.
- Les objets sont à demi immergés au palier moyen (ligne de flottaison), et pâlis au palier profond.
- Quelques débris flottent dans les salles profondes.
- Dans les égouts, l'eau d'état s'ajoute à l'eau propre au lieu, sans la doubler.

**Occupé par des monstres**
- Des feux de camp entourés de couchages en fourrure sont installés dans une ou deux grandes salles, environ une pour 8 salles.
- Il y a des tas de butin et des ossements.
- Deux portes sont barricadées de planches. La barricade est une marque pour le MJ, dessinée devant la porte : elle ne change ni la porte ni l'accès.

**Sans thème** (`theme = none`), les états s'appliquent au plan nu : rien en activité ; fissures, gravats et éboulis à l'abandon ; toiles ; eau ; camps, butin, os et barricades pour Occupé.

**Petites salles.** Le repli actuel, qui pose au moins un objet par salle quand c'est possible, s'applique après les effets d'état. Une salle ne doit pas rester vide si elle a de la place : la maquette avait des salles vides à l'abandon et en état Occupé.

## 8. Rendu

Nouveaux symboles, dans les 4 styles de dessin, avec le tracé tremblé existant pour l'encre :
- fissure ;
- tas de minerai débordant et reste de minerai ;
- tas de butin ;
- couchage en fourrure ;
- feu de camp (foyer et flamme) ;
- torche murale ;
- planches de barricade ;
- débris flottants ;
- rails et wagonnet orienté ;
- os ;
- variantes cassées manquantes.

**Lisibilité sur le plan entier.** Les torches et les barricades doivent se lire au plan entier, et pas seulement en zoom ; la maquette les rendait trop petites.

Tout passe par le pipeline existant (`decorLayout` → `placeDecor` / états → symboles). Les pages « une salle par page » et les exports suivent sans changement.

## 9. Point d'arrêt visuel

Une fois les symboles et les 5 états en place, montrer à l'utilisateur :
- la même mine dans les 5 états, avec un plan entier et un zoom à l'échelle d'impression ;
- un autre thème dans 2 ou 3 états ;
- les 4 styles de dessin pour un état.

## 10. Laissé au constructeur

- Le classement exact des objets en étiquettes.
- Les dessins des symboles.
- Le choix des salles de camp et des portes barricadées, pourvu qu'il soit déterministe.
- Les valeurs exactes, en partant du §7.

## 11. Précisions après relecture (mes choix)

1. **Éclairage**
   - Il est allumé (avec sa flamme) en activité et en état Occupé, où les monstres entretiennent des feux.
   - Il est éteint dans les autres états : même symbole, sans flamme ; c'est une variante à dessiner.
   - Les torches murales n'apparaissent qu'en activité.
2. **Torches murales et barricades** : ce sont des **marques**, hors du placeur.
   - Elles sont dessinées sur le mur, ou devant la porte.
   - Elles ne comptent pas dans la densité et n'occupent pas de case.
   - Sur les pages « une salle par page », elles suivent la salle ou la porte qui les porte.
3. **Case Décor décochée**
   - Toute l'eau propre au lieu reste : égouts, lac et bassin de caverne, bains elfiques. Elle fait partie du lieu.
   - Un ancien lien `et=bare` à thème Égouts affichera donc son eau. Ce changement est accepté.
4. **Eau de l'état Inondé**
   - Elle est calculée **après** le placement, qui l'ignore.
   - Trois paliers, dessinés avec l'aspect de l'eau existante en trois opacités.
   - Contours lissés le long des murs ; flaques aux bords arrondis.
   - L'eau propre au lieu, déjà évitée par le placement, reste inchangée.
5. **Tirages aléatoires**
   - Les nouveaux effets tirent sur `new Rng(seed).fork('decor').fork('state').fork('<effet>')`.
   - La ruine, les gravats et les toiles existants gardent leurs flux actuels.
   - Seul le rendu « sans thème + En activité » doit rester identique octet pour octet. Toutes les autres empreintes peuvent changer ; celles mises à jour sont listées.
6. **Stocks pleins**
   - Les fourchettes `count` des objets « stock » sont multipliées par 1,5 et arrondies au-dessus, y compris pour les remplissages.
   - Le tas débordant est un objet à part (`<objet>-full`, par exemple `ore-full`), utilisé quand il existe. Le reste d'un stock est `<objet>-remnant`.
   - L'état est passé en paramètre au placement.
7. **Ordre des effets**
   1. placement, avec les modificateurs de quantité de l'état ;
   2. tri des objets gardés : seuls les objets « stock », « mobilier » et « éclairage » sont retirés ;
   3. sur les objets restants, renversés et cassés ;
   4. ajouts de l'état : fissures, éboulis, eau, toiles, camps, butin, os ;
   5. repli des petites salles : un objet de la recette, qui subit les effets de l'état ;
   6. vérification de la densité.
