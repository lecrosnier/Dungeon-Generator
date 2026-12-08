import { pointKey, rectCells, type Rect } from '../../core/geometry';
import type { Level, Room } from '../../core/model';
import type { StylePalette } from '../styles';
import { LABEL_FONT_FAMILY } from '../fontData';
import { f } from '../fmt';

/** Rectangle du cartouche d'une salle : centré dans la salle, largeur selon le nombre de chiffres. */
export function labelRect(room: Room): Rect {
  const { x, y, w, h } = room.shape.rect;
  const bw = 0.6 + 0.35 * String(room.id).length;
  return { x: x + w / 2 - bw / 2, y: y + h / 2 - 0.45, w: bw, h: 0.9 };
}

/** Cartouches de numéros, centrés dans le rectangle de chaque salle. */
export function labelsSvg(level: Level, palette: StylePalette, filter?: ReadonlySet<string>): string {
  let out = '';
  for (const r of level.rooms) {
    if (filter && !rectCells(r.shape.rect).some((p) => filter.has(pointKey(p)))) continue;
    const lr = labelRect(r);
    const cx = lr.x + lr.w / 2, cy = lr.y + lr.h / 2;
    const text = String(r.id);
    out += `<g class="label"><rect x="${f(lr.x)}" y="${f(lr.y)}" width="${f(lr.w)}" height="0.9" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="0.08"/>`
      + `<text x="${f(cx)}" y="${f(cy + 0.03)}">${text}</text></g>`;
  }
  if (!out) return '';
  return `<g font-family="'${LABEL_FONT_FAMILY}', 'Arial Black', Arial, sans-serif" font-weight="800" font-size="0.62" fill="${palette.ink}" text-anchor="middle" dominant-baseline="central">${out}</g>`;
}
