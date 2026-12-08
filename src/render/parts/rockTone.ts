import type { Point } from '../../core/geometry';
import { f } from '../fmt';

export const ROCK_TONE_COLOR = '#c9c9c9';
const R = 0.85;

/** Aplat gris aux bords arrondis : un disque de rayon 0,85 par case. */
export function rockToneSvg(cells: readonly Point[]): string {
  if (cells.length === 0) return '';
  let d = '';
  for (const { x, y } of cells) d += `M${f(x + 0.5 - R)} ${f(y + 0.5)}a${R} ${R} 0 1 0 ${f(2 * R)} 0a${R} ${R} 0 1 0 ${f(-2 * R)} 0`;
  return `<path class="rock-tone" d="${d}" fill="${ROCK_TONE_COLOR}"/>`;
}
