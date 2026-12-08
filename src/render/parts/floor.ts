import type { RenderGeometry } from '../geometry';

/**
 * Sol : cases pleines fusionnées (léger débord contre les joints) + contours exacts des salles rondes et
 * octogonales. La roche, dessinée dessous, reste visible dans les parties des cases partielles hors du contour.
 */
export function floorPathD(geom: RenderGeometry): string {
  return geom.floorD;
}
