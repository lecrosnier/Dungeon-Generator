import type { Rect } from '../../core/geometry';
import type { Footprint } from '../../core/model';
import type { Rng } from '../../core/rng';

/**
 * Bande horizontale de l'emprise (spec §5.1) : hauteur `h` (cases de sol) et demi-largeur `hw` autour de la
 * colonne d'axe (la bande couvre `2 × hw + 1` colonnes). Les bandes vont du fond (nord) vers l'entrée (sud),
 * séparées par une rangée de mur.
 */
export type Band = {
  h: number;
  hw: number;
  /**
   * Emprise en U (spec §5.1, §6 ter) : la bande est faite de deux ailes et d'une cour d'honneur entre elles (une
   * salle, fermée par le mur d'entrée). `court` est la distance de l'axe à la colonne du mur intérieur des ailes :
   * aile de `hw - court` cases, mur, cour de `2 × court - 1` cases centrée sur l'axe.
   */
  court?: number;
};

/** Emprise effectivement tirée (`auto` résolu). */
export type FootprintKind = Exclude<Footprint, 'auto'>;

/** Aire de la demi-emprise (Σ h × hw) par pièce latérale visée, murs, grande salle et galeries compris. */
export const HALF_AREA_PER_PIECE = 42;
/** Plus petite demi-largeur d'une bande : une aile d'au moins 3 cases à côté d'une galerie d'une case. */
export const MIN_HW = 4;
/** Emprise en U : cour d'au moins 7 cases de large (3 de chaque côté de l'axe). */
export const MIN_COURT = 4;
/** Emprise en U : aile d'au moins 4 cases de large. */
const MIN_WING = 4;
/** Hauteur minimale de la bande du fond (grande salle) et des autres bandes. */
export const MIN_HALL_H = 5;
const MIN_H = 3;

/**
 * Nombre de pièces latérales visé sur la moitié gauche : les pièces vont par paires autour de la grande salle,
 * d'où 1 + 2 × L salles (galeries non comptées), le plus proche de `roomCount` sans dépasser `roomCount + 2`.
 */
export function sidePieces(roomCount: number): number {
  return Math.max(1, Math.round((roomCount - 1) / 2));
}

/** `auto` : tirage parmi les emprises disponibles. */
export function resolveFootprint(rng: Rng, kind: Footprint): FootprintKind {
  return kind === 'auto' ? rng.pick(['rect', 't', 'cross', 'u'] as const) : kind;
}

/**
 * Bandes d'une emprise dimensionnée pour approcher `roomCount` (spec §5.1) ; `scale` agrandit l'aire visée
 * (nouvelles tentatives). Peu de salles : la croix devient un T, le T un rectangle (chaque bande porte au moins
 * une pièce latérale).
 */
export function pickFootprint(rng: Rng, kind: Footprint, roomCount: number, scale = 1): Band[] {
  let k = resolveFootprint(rng, kind);
  const pieces = sidePieces(roomCount);
  if (k === 'cross' && pieces < 3) k = 't';
  if ((k === 't' || k === 'u') && pieces < 2) k = 'rect';
  const area = pieces * HALF_AREA_PER_PIECE * scale;
  const j = (lo: number, hi: number) => lo + rng.next() * (hi - lo);
  const hw = (v: number) => Math.max(MIN_HW, Math.round(v));
  const h = (v: number, min = MIN_H) => Math.max(min, Math.round(v));
  switch (k) {
    case 'rect': {
      // Hauteur totale ≈ 1,7 à 2,3 fois la demi-largeur (bâtiment à peu près carré ou un peu profond).
      const ratio = j(1.7, 2.3);
      const w = Math.sqrt(area / ratio);
      const total = ratio * w;
      const h0 = j(0.28, 0.38) * total;
      return [{ h: h(h0, MIN_HALL_H), hw: hw(w) }, { h: h(total - h0 - 1), hw: hw(w) }];
    }
    case 't': {
      // Bande du fond large, corps plus étroit (prototype : 11×19 puis 19×10).
      const a = j(0.5, 0.7), c = j(0.5, 0.65), b = j(0.9, 1.3);
      const w0 = Math.sqrt(area / (a + c * b));
      return [{ h: h(a * w0, MIN_HALL_H), hw: hw(w0) }, { h: h(b * w0), hw: hw(c * w0) }];
    }
    case 'cross': {
      // Fond étroit, ailes au milieu, entrée étroite (prototype : 9×9, 11×20, 13×9).
      const n = j(0.4, 0.5), a = j(0.4, 0.5), m = j(0.5, 0.6), e = j(0.55, 0.75);
      const w = Math.sqrt(area / (n * a + m + n * e));
      return [{ h: h(a * w, MIN_HALL_H), hw: hw(n * w) }, { h: h(m * w), hw: hw(w) }, { h: h(e * w), hw: hw(n * w) }];
    }
    case 'u': {
      // Bande du fond large ; ailes de même largeur totale descendant jusqu'à l'entrée, cour entre elles.
      // Demi-aire ≈ a·w² (fond) + b·w × (w − c·w) (aile).
      const a = j(0.45, 0.6), b = j(0.9, 1.3), c = j(0.35, 0.5);
      const w = Math.sqrt(area / (a + b * (1 - c)));
      const half = Math.max(MIN_COURT + MIN_WING, Math.round(w));
      const court = Math.min(half - MIN_WING, Math.max(MIN_COURT, Math.round(c * w)));
      return [{ h: h(a * w, MIN_HALL_H), hw: half }, { h: h(b * w), hw: half, court }];
    }
  }
}

/**
 * Repère canonique d'une emprise : axe nord-sud en colonne `axis` (= plus grande demi-largeur + 1), mur
 * extérieur en x = 0 et y = 0, première bande en y = 1, une rangée de mur entre deux bandes ; `bounds` est
 * l'emprise entourée de son mur extérieur (la porte d'entrée est sur sa dernière rangée).
 */
export function bandRects(bands: readonly Band[]): { axis: number; rects: Rect[]; bounds: Rect } {
  const maxHw = Math.max(...bands.map((b) => b.hw));
  const axis = maxHw + 1;
  const rects: Rect[] = [];
  let y = 1;
  for (const b of bands) {
    rects.push({ x: axis - b.hw, y, w: 2 * b.hw + 1, h: b.h });
    y += b.h + 1;
  }
  return { axis, rects, bounds: { x: 0, y: 0, w: 2 * maxHw + 3, h: y } };
}
