import { pointKey } from '../core/geometry';
import type { Room } from '../core/model';
import { shapeCells } from '../core/shapes';
import { labelRect } from '../render/parts/labels';

/**
 * Cases d'une salle couvertes par son cartouche (`labelRect`), marge `margin` comprise (une demi-case par
 * défaut, spec §6.1) : ni objet ni cocon ne s'y pose. Le repli des petites salles passe `margin = 0`.
 */
export function labelCells(room: Room, margin = 0.5): Set<string> {
  const lr = labelRect(room);
  const m = margin;
  const out = new Set<string>();
  for (const c of shapeCells(room.shape)) {
    if (c.x < lr.x + lr.w + m && c.x + 1 > lr.x - m && c.y < lr.y + lr.h + m && c.y + 1 > lr.y - m) out.add(pointKey(c));
  }
  return out;
}
