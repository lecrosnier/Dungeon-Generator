import type { RenderGeometry } from '../geometry';
import { f } from '../fmt';

const BLEED = 0.03;

/** Sol : séquences horizontales de cases fusionnées, léger débord pour éviter les joints. */
export function floorPathD(geom: RenderGeometry): string {
  let d = '';
  const cells = geom.floorCells;
  for (let i = 0; i < cells.length; ) {
    const { x, y } = cells[i]!;
    let j = i + 1;
    while (j < cells.length && cells[j]!.y === y && cells[j]!.x === x + (j - i)) j++;
    const len = j - i;
    d += `M${f(x - BLEED)} ${f(y - BLEED)}h${f(len + 2 * BLEED)}v${f(1 + 2 * BLEED)}h${f(-(len + 2 * BLEED))}z`;
    i = j;
  }
  return d;
}
