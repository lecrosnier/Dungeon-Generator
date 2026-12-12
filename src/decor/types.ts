import type { ThemeId } from './ids';

/** Préférence de placement : E près de l'entrée, F au fond, G la plus grande salle, P une petite salle. */
export type Placement = 'E' | 'F' | 'G' | 'P';
export type Rule = 'wall' | 'row' | 'center' | 'corner' | 'scatter';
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
}
