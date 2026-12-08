# Générateur de donjons

Générateur de plans de donjon déterministe, piloté par une seed (étape 1 : le socle — génération, aperçu SVG et interface de paramétrage). Une même seed avec les mêmes paramètres donne toujours le même plan.

## Prérequis

Node 22, via nvm :

```bash
source ~/.nvm/nvm.sh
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

Exemple : `?seed=cave&rooms=20&pref=direct&entry=center&loops=0.3`

## Documentation

- Spécifications : `docs/superpowers/specs/`
- Plans d'implémentation : `docs/superpowers/plans/`
