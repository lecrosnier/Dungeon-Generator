import type { Rect } from '../../core/geometry';
import type { RoomShape } from '../../core/model';
import type { Rng } from '../../core/rng';
import { octagonCut } from '../../core/shapes';
import { MIN_SIDE } from './cut';
import type { Band } from './footprint';

/**
 * Mode Variées (spec §5.2) : la grande salle, ou la pièce d'axe d'une bande, peut être une rotonde ou un
 * octogone si elle est carrée et assez grande ; les ailes restent rectangulaires.
 */
export type AxisKind = 'round' | 'octagon';

/** Formes voulues sur l'axe : grande salle et pièce d'axe de la bande sous la grande salle (emprise à 3 bandes). */
export interface AxisShapes {
  hall?: AxisKind;
  /** Pièce d'axe de la bande 1 (la galerie d'axe part alors de la bande 2). */
  middle?: AxisKind;
}

/** Tirage des formes : rotonde, octogone ou rectangle (grande salle) ; pièce d'axe dans une bande du milieu. */
const HALL_KINDS = ['round', 'octagon', null] as const;
const HALL_WEIGHTS = [40, 40, 20];
const MIDDLE_PROBABILITY = 0.5;
/** Diamètres d'une rotonde (comme `makeShape`) ; côté d'un octogone : impair, de 7 à `MAX_OCTAGON`. */
const ROUND_SIDES = [7, 9] as const;
const MIN_OCTAGON = 7;
const MAX_OCTAGON = 15;
/** Une bande n'est retaillée pour sa forme que d'au plus 4 cases. */
const MAX_STEER = 4;

export function drawAxisShapes(rng: Rng, bands: readonly Band[]): AxisShapes {
  const out: AxisShapes = {};
  const hall = rng.weighted(HALL_KINDS, HALL_WEIGHTS);
  if (hall) out.hall = hall;
  // Pièce d'axe : seulement entre la grande salle et une bande d'entrée (la galerie d'axe en part).
  if (bands.length >= 3 && !bands.some((b) => b.court) && rng.chance(MIDDLE_PROBABILITY)) out.middle = rng.pick(['round', 'octagon'] as const);
  return out;
}

/** Côtés carrés possibles (impairs : centrés sur l'axe) pour une forme dans une bande de demi-largeur `hw`. */
function sides(kind: AxisKind, ok: (half: number) => boolean): number[] {
  const all = kind === 'round' ? [...ROUND_SIDES] : Array.from({ length: (MAX_OCTAGON - MIN_OCTAGON) / 2 + 1 }, (_, i) => MIN_OCTAGON + 2 * i);
  return all.filter((s) => ok((s - 1) / 2));
}

/** Grande salle de demi-largeur `half` dans la bande du fond : toute la bande, ou des côtés d'au moins 3 cases. */
export const hallFits = (hw0: number) => (half: number) => half === hw0 || (half < hw0 && hw0 - half - 1 >= MIN_SIDE);
/** Pièce d'axe de demi-largeur `half` dans une bande : côtés d'au moins 3 cases. */
export const middleFits = (hw: number) => (half: number) => hw - half - 1 >= MIN_SIDE;

/**
 * Bandes retaillées pour les formes voulues : la hauteur de la bande devient le côté carré possible le plus
 * proche (à `maxSteer` cases près ; sinon la forme est abandonnée ; 0 pour une emprise imposée). Renvoie les
 * bandes et les formes tenues.
 */
export function steerBands(bands: readonly Band[], want: AxisShapes, maxSteer = MAX_STEER): { bands: Band[]; shapes: AxisShapes } {
  const out = bands.map((b) => ({ ...b }));
  const shapes: AxisShapes = {};
  const fit = (b: Band, kind: AxisKind, ok: (half: number) => boolean): boolean => {
    const best = sides(kind, ok).sort((s, t) => Math.abs(s - b.h) - Math.abs(t - b.h) || s - t)[0];
    if (best === undefined || Math.abs(best - b.h) > maxSteer) return false;
    b.h = best;
    return true;
  };
  if (want.hall && fit(out[0]!, want.hall, hallFits(out[0]!.hw))) shapes.hall = want.hall;
  if (want.middle && out.length >= 3) {
    if (fit(out[1]!, want.middle, middleFits(out[1]!.hw))) shapes.middle = want.middle;
  }
  return { bands: out, shapes };
}

/** Le carré `side` (impair) convient-il à la forme ? */
export function shapeFits(kind: AxisKind, side: number): boolean {
  return side % 2 === 1 && (kind === 'round' ? (ROUND_SIDES as readonly number[]).includes(side) : side >= MIN_OCTAGON);
}

/** Forme d'une pièce d'axe carrée. */
export function axisShape(kind: AxisKind | undefined, rect: Rect): RoomShape {
  if (kind === 'round') return { kind: 'round', rect };
  if (kind === 'octagon') return { kind: 'octagon', rect, cut: octagonCut(rect.w) };
  return { kind: 'rect', rect };
}
