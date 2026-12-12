import { pointKey } from '../core/geometry';
import type { Room } from '../core/model';
import { shapeCells } from '../core/shapes';
import { labelRect } from '../render/parts/labels';

/**
 * Cases d'une salle couvertes par son cartouche (`labelRect`), marge d'une demi-case comprise (spec §6.1) :
 * ni objet ni cocon ne s'y pose.
 */
export function labelCells(room: Room): Set<string> {
  const lr = labelRect(room);
  const out = new Set<string>();
  for (const c of shapeCells(room.shape)) {
    if (c.x < lr.x + lr.w + 0.5 && c.x + 1 > lr.x - 0.5 && c.y < lr.y + lr.h + 0.5 && c.y + 1 > lr.y - 0.5) out.add(pointKey(c));
  }
  return out;
}
