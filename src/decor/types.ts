import type { ThemeId } from './ids';

/** Préférence de placement : E près de l'entrée, F au fond, G la plus grande salle, P une petite salle. */
export type Placement = 'E' | 'F' | 'G' | 'P';
/**
 * Règles de pose. `wall-row` : rangées le long des deux murs longs, dos au mur, une case d'écart, face à face
 * avec une allée au milieu (literie des dortoirs, cercueils des caveaux ; spec style symétrique §6 bis).
 */
/**
 * `stacks` (bibliothèques) : dans une salle dont le petit côté de l'emprise est d'au moins `STACKS_MIN_SIDE` cases,
 * rangées de rayonnages au milieu de la salle avec une ou deux tables de travail (travées, ou salle de lecture autour
 * d'une table centrale), plus quelques rayonnages contre les murs restés libres ; dans une salle plus petite, comme
 * `wall`.
 */
export type Rule = 'wall' | 'wall-row' | 'row' | 'center' | 'corner' | 'scatter' | 'stacks' | 'cargo' | 'mooring';
/** Identifiant d'objet du catalogue (tâche 4). */
export type PropId = string;

export interface RecipeItem {
  prop: PropId;
  rule: Rule;
  count: readonly [number, number] | 'fill';
  /**
   * Omis quand un élément `stacks` a posé ses travées : le bureau d'une petite bibliothèque (la table le remplace), les
   * bougies (hors des allées).
   */
  unlessStacks?: boolean;
  /** Préférer les emplacements proches de cet objet, avec un éventuel intervalle en cases. */
  near?: PropId | 'entrance';
  /** Préférer une paroi d'extrémité pour le centre de la procession. */
  atEnd?: boolean;
  gap?: number;
  /** Nombre d'exemplaires par groupe pour une pose dispersée. */
  cluster?: number;
  /** Pièce caractéristique, posée avant les autres éléments de la recette. */
  essential?: boolean;
  /** Élément `center` en tête de recette : le numéro de la salle lui laisse le centre pour un angle. */
  cornerLabel?: boolean;
  /** Mobilier de remplacement dans une salle sous blocus. */
  underBlockade?: PropId;
  /** Garder le nombre prévu, même dans une très grande salle. */
  fixedCount?: boolean;
  /**
   * Posé seulement quand un élément `stacks` a posé ses travées (lutrins, échelles, piles de livres, globes d'une grande
   * bibliothèque), dans les places libres qui ne coupent aucune allée (`RoomPlacer.placeNooks`) ; sinon omis, sans
   * aucun tirage.
   */
  onlyStacks?: boolean;
}

export type WaterItem = 'pool' | 'flood' | 'dock' | 'bath';

export interface RoomFunction {
  id: string;
  place: readonly Placement[];
  /** Marquée \* dans la liste : se répète quand il y a plus de salles que de fonctions. */
  repeat: boolean;
  recipe: readonly RecipeItem[];
  water?: WaterItem;
  /** Allée sur le grand axe, ou depuis le devant de l'objet désigné. */
  aisle?: true | PropId;
  /** Les salles habitées ou de cérémonie peuvent recevoir un brasero d'appoint. */
  brazier?: boolean;
}

export interface Theme {
  id: ThemeId;
  functions: readonly RoomFunction[];
  floodCorridors: boolean;
  /**
   * Fonctions préférées pour la salle qui reçoit un escalier descendant (spec multi-niveaux §6.2), par ordre de
   * préférence ; absent : aucune préférence.
   */
  stairFunctions?: readonly string[];
}
