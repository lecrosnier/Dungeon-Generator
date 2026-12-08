import { pointKey, rectCells } from '../../core/geometry';
import type { Level } from '../../core/model';
import type { StylePalette } from '../styles';
import { LABEL_FONT_FAMILY } from '../fontData';
import { f } from '../fmt';

/** Cartouches de numéros, centrés dans le rectangle de chaque salle. */
export function labelsSvg(level: Level, palette: StylePalette, filter?: ReadonlySet<string>): string {
  let out = '';
  for (const r of level.rooms) {
    if (filter && !rectCells(r.shape.rect).some((p) => filter.has(pointKey(p)))) continue;
    const { x, y, w, h } = r.shape.rect;
    const cx = x + w / 2, cy = y + h / 2;
    const text = String(r.id);
    const bw = 0.6 + 0.35 * text.length;
    out += `<g class="label"><rect x="${f(cx - bw / 2)}" y="${f(cy - 0.45)}" width="${f(bw)}" height="0.9" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="0.08"/>`
      + `<text x="${f(cx)}" y="${f(cy + 0.03)}">${text}</text></g>`;
  }
  if (!out) return '';
  return `<g font-family="'${LABEL_FONT_FAMILY}', 'Arial Black', Arial, sans-serif" font-weight="800" font-size="0.62" fill="${palette.ink}" text-anchor="middle" dominant-baseline="central">${out}</g>`;
}
