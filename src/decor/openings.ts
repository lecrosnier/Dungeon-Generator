import { pointKey, type Point } from '../core/geometry';
import type { Level, Room } from '../core/model';
import { shapeCells } from '../core/shapes';

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Propriétaire d'une case de sol hors salle (couloir, boyau, porte). */
const NO_ROOM = -1;

/** Case de sol → id de la salle qui la contient, ou `NO_ROOM` pour un couloir ou une porte. */
export function floorOwners(level: Level): Map<string, number> {
  const owner = new Map<string, number>();
  for (const r of level.rooms) for (const c of shapeCells(r.shape)) owner.set(pointKey(c), r.id);
  const other = (k: string) => { if (!owner.has(k)) owner.set(k, NO_ROOM); };
  for (const c of level.corridors) for (const p of c.cells) other(pointKey(p));
  for (const d of level.doors) other(pointKey(d.at));
  return owner;
}

/** Ouvertures de `room`, d'après la carte `floorOwners` du niveau. */
export function openingsOf(room: Room, owners: ReadonlyMap<string, number>): Point[] {
  return shapeCells(room.shape).filter((c) => N4.some(([dx, dy]) => {
    const o = owners.get(pointKey({ x: c.x + dx, y: c.y + dy }));
    return o !== undefined && o !== room.id;
  }));
}

/**
 * Ouvertures d'une salle (spec §6.1) : ses cases qui touchent (4-voisinage) une case de sol hors de la salle
 * — porte, couloir, boyau, galerie, autre salle ou zone voisine. Triées (y puis x) ; vide si la salle n'existe pas.
 */
export function roomOpenings(level: Level, roomId: number): Point[] {
  const room = level.rooms.find((r) => r.id === roomId);
  return room ? openingsOf(room, floorOwners(level)) : [];
}

/**
 * Abords des portes d'une salle (spec §6.1) : ses ouvertures et (`ring`, vrai par défaut) leurs cases 4-voisines,
 * que le décor laisse libres (clés `pointKey`).
 */
export function doorApproach(room: Room, owners: ReadonlyMap<string, number>, ring = true): Set<string> {
  const out = new Set<string>();
  for (const o of openingsOf(room, owners)) {
    out.add(pointKey(o));
    if (ring) for (const [dx, dy] of N4) out.add(pointKey({ x: o.x + dx, y: o.y + dy }));
  }
  return out;
}
