import type { Point } from '../core/geometry';

/** Longueur d'un couloir, en cases (min, max). */
export const CORRIDOR_LENGTH = [2, 8] as const;

/** Décalages des 4 voisins (nord, est, sud, ouest). */
export const N4: readonly Point[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];
