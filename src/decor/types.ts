import type { ThemeId } from './ids';

/** Préférence de placement : E près de l'entrée, F au fond, G la plus grande salle, P une petite salle. */
export type Placement = 'E' | 'F' | 'G' | 'P';
/**
 * Règles de pose. `wall-row` : rangées le long des deux murs longs, dos au mur, une case d'écart, face à face
 * avec une allée au milieu (literie des dortoirs, cercueils des caveaux ; spec style symétrique §6 bis).
 */
export type Rule = 'wall' | 'wall-row' | 'row' | 'center' | 'corner' | 'scatter';
/** Identifiant d'objet du catalogue (tâche 4). */
export type PropId = string;

export interface RecipeItem {
  prop: PropId;
  rule: Rule;
  count: readonly [number, number] | 'fill';
}

export type WaterItem = 'pool' | 'flood';

export interface RoomFunction {
  id: string;
  place: readonly Placement[];
  /** Marquée \* dans la liste : se répète quand il y a plus de salles que de fonctions. */
  repeat: boolean;
  recipe: readonly RecipeItem[];
  water?: WaterItem;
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
