# Générateur de donjons

Générateur de plans de donjon déterministe, piloté par une seed (étapes 1 et 2 : génération, rendu encré, interface de paramétrage et exports PDF, PNG et SVG). Une même seed avec les mêmes paramètres donne toujours le même plan.

## Prérequis

Node 22, via nvm :

```bash
source ~/.nvm/nvm.sh
```

## Lancer l'application

1. Charger Node 22 dans le terminal :
   ```bash
   source ~/.nvm/nvm.sh
   ```
2. Se placer dans le dossier du projet et installer les dépendances (la première fois, ou après une mise à jour de `package.json`) :
   ```bash
   cd dungeon_generator
   npm install
   ```
3. Démarrer le serveur de développement :
   ```bash
   npm run dev
   ```
4. Ouvrir dans le navigateur l'adresse affichée par Vite (par défaut http://localhost:5173).
5. Arrêter le serveur avec `Ctrl+C` dans le terminal.

Si Vite refuse de démarrer parce qu'un autre serveur tourne déjà sur ce projet, arrêtez l'ancien (`Ctrl+C` dans son terminal) ou utilisez l'onglet déjà ouvert sur http://localhost:5173.

Pour une version statique, sans serveur de développement :

```bash
npm run build     # produit le dossier dist/
npx vite preview  # sert dist/ sur http://localhost:4173
```

## Commandes

```bash
npm install      # installer les dépendances
npm run dev      # serveur de développement (Vite)
npm test         # tests (Vitest)
npm run build    # vérification des types + build de production
```

## Paramètres d'URL

L'interface met l'URL à jour à chaque changement ; un lien reproduit donc exactement le même plan.

| Paramètre | Valeurs | Défaut |
|---|---|---|
| `seed` | texte non vide (vide : tirage aléatoire) | aléatoire |
| `rooms` | entier 2 – 60 | 12 |
| `pref` | `corridor` ou `direct` | `corridor` |
| `corr` | `auto` ou entier ≥ 0 (cible approximative) | `auto` |
| `entry` | `edge-n`, `edge-s`, `edge-e`, `edge-w`, `edge-any`, `center` | `edge-s` |
| `loops` | réel 0 – 0,5 | 0,15 |
| `v` | version du générateur (avertissement si elle diffère) | version courante |
| `style` | `ink-woven` (Encre tissée), `ink-chaotic` (Encre chaotique), `plain` (Sobre), `blueprint` (Plan bleu) | `ink-woven` |
| `rock` | `1` (roche grisée) ou `0` | `0` |
| `grid` | `none`, `square` (carrés), `hex` (hexagones) | `square` |
| `gline` | `dots` (pointillés) ou `dashes` (tirets) | `dots` |

Les paramètres de rendu (`style`, `rock`, `grid`, `gline`) ne changent pas le plan généré, seulement son dessin.

Exemple : `?seed=cave&rooms=20&pref=direct&entry=center&loops=0.3&style=ink-chaotic&rock=1&grid=hex`

## Exports

La section « Export » télécharge le plan affiché (sans le régénérer), avec le style de rendu courant, sous cinq formes : **Plan MJ** (PDF, plan entier sur une page à l'échelle maximale), **Grand format en tuiles** (PDF à l'échelle réelle, 25,4 mm par case par défaut, avec plan d'assemblage, repères de coupe, tuiles vides omises), **Une salle par page** (PDF, alentours masqués au choix), **Image pour VTT** (PNG, 100 pixels par case par défaut, grille en option) et **Plan vectoriel** (SVG). Papiers : A4, A3, Letter ; chaque page PDF porte en pied la seed, le nombre de salles et la version.

## Documentation

- Spécifications : `docs/superpowers/specs/`
- Plans d'implémentation : `docs/superpowers/plans/`
