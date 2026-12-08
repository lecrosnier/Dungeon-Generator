import { pointKey } from '../../core/geometry';
import type { Level } from '../../core/model';
import type { Rng } from '../../core/rng';
import { f } from '../fmt';
import type { RenderGeometry } from '../geometry';
import { labelRect } from './labels';

const CIRCLE_P = 0.07;
const DOT_P = 0.05;

/** Cases interdites aux débris : celles couvertes par un cartouche, et celles des portes. */
function blockedCells(level: Level): Set<string> {
  const out = new Set<string>();
  for (const d of level.doors) out.add(pointKey(d.at));
  for (const r of level.rooms) {
    const lr = labelRect(r);
    for (let y = Math.floor(lr.y); y < Math.ceil(lr.y + lr.h); y++)
      for (let x = Math.floor(lr.x); x < Math.ceil(lr.x + lr.w); x++) out.add(`${x},${y}`);
  }
  return out;
}

/** Petits débris au sol des salles (styles encrés) : cercles (p = 0,07, r 0,06–0,14) et points (p = 0,05). */
export function debrisSvg(level: Level, geom: RenderGeometry, rng: Rng, ink: string): string {
  const blocked = blockedCells(level);
  // cases partielles (rondes, octogones) : un débris pourrait tomber dans la roche
  for (const p of geom.partialCells) blocked.add(pointKey(p));
  const parts: string[] = [];
  for (const { x, y } of geom.floorCells) {
    if (!geom.isRoomCell(x, y) || blocked.has(`${x},${y}`)) continue;
    if (rng.chance(CIRCLE_P)) {
      parts.push(`<circle cx="${f(x + 0.2 + rng.next() * 0.6)}" cy="${f(y + 0.2 + rng.next() * 0.6)}" r="${f(0.06 + rng.next() * 0.08)}"/>`);
    }
    // points tenus un peu à l'écart des bords de case : un arrondi ne les fait pas changer de case
    if (rng.chance(DOT_P)) {
      parts.push(`<circle cx="${f(x + 0.05 + rng.next() * 0.9)}" cy="${f(y + 0.05 + rng.next() * 0.9)}" r="0.03" fill="${ink}"/>`);
    }
  }
  if (parts.length === 0) return '';
  return `<g class="debris" fill="none" stroke="${ink}" stroke-width="0.045">${parts.join('')}</g>`;
}
