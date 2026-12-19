import { pointKey, type Rect } from '../../core/geometry';
import type { Level, Room } from '../../core/model';
import { shapeBounds, shapeLabelCell } from '../../core/shapes';
import type { StylePalette } from '../styles';
import { LABEL_FONT_FAMILY } from '../fontData';
import { f } from '../fmt';

/**
 * Rectangle du cartouche d'une salle, largeur selon le nombre de chiffres. Centré sur le centre du
 * rectangle englobant si la case qui le contient est la case du cartouche (toujours vrai d'un rectangle),
 * sinon sur le centre de la case du cartouche.
 */
export function labelRect(room: Room): Rect {
  const { x, y, w, h } = shapeBounds(room.shape);
  const cell = shapeLabelCell(room.shape);
  let cx = x + w / 2, cy = y + h / 2;
  if (cell.x !== Math.floor(cx) || cell.y !== Math.floor(cy)) {
    cx = cell.x + 0.5;
    cy = cell.y + 0.5;
  }
  return labelRectAt(room, cx, cy);
}

/** Cartouche du numéro de `room` centré sur `(cx, cy)` : 0,9 case de haut, largeur selon le nombre de chiffres. */
export function labelRectAt(room: Room, cx: number, cy: number): Rect {
  const bw = 0.6 + 0.35 * String(room.id).length;
  return { x: cx - bw / 2, y: cy - 0.45, w: bw, h: 0.9 };
}

/**
 * Cartouches de numéros, un par salle (voir `labelRect`, ou `moved` : numéros déplacés par un escalier ou par les
 * travées d'une grande bibliothèque, `labelMoves`).
 */
export function labelsSvg(level: Level, palette: StylePalette, filter?: ReadonlySet<string>, moved?: ReadonlyMap<number, Rect>): string {
  let out = '';
  for (const r of level.rooms) {
    // page masquée : seulement la salle dont la case du cartouche est visible (une zone voisine, en partie
    // visible au-delà de sa limite, n'a pas son numéro ; pour une salle taillée, c'est la même règle)
    if (filter && !filter.has(pointKey(shapeLabelCell(r.shape)))) continue;
    const lr = moved?.get(r.id) ?? labelRect(r);
    const cx = lr.x + lr.w / 2, cy = lr.y + lr.h / 2;
    const text = String(r.id);
    out += `<g class="label"><rect x="${f(lr.x)}" y="${f(lr.y)}" width="${f(lr.w)}" height="0.9" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="0.08"/>`
      + `<text x="${f(cx)}" y="${f(cy + 0.03)}">${text}</text></g>`;
  }
  if (!out) return '';
  return `<g font-family="'${LABEL_FONT_FAMILY}', 'Arial Black', Arial, sans-serif" font-weight="800" font-size="0.62" fill="${palette.ink}" text-anchor="middle" dominant-baseline="central">${out}</g>`;
}
