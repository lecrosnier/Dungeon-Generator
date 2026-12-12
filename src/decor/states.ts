import { pointKey } from '../core/geometry';
import type { Level } from '../core/model';
import { Rng } from '../core/rng';
import { shapeCells } from '../core/shapes';
import { buildGeometry } from '../render/geometry';
import { floorOwners } from './openings';
import { PROP_FOOTPRINT, RoomPlacer, type PlacedProp } from './place';

/** Part des objets touchés par l'état À l'abandon (spec §6.3 : environ un sur cinq). */
const RUIN_RATE = 0.2;
/** Objets plats, posés au sol : ni renversés ni cassés. */
const FLAT_PROPS: ReadonlySet<string> = new Set(['grate', 'scorch', 'coins', 'coin-pile']);
/** Inclinaison maximale d'un objet renversé (degrés), et débord maximal de ses bouts hors de l'empreinte (cases). */
const MAX_TILT = 35;
const TILT_OVERHANG = 0.3;
/** Un tas de gravats pour environ `RUBBLE_CELLS` cases libres de la salle (de la moitié à une fois et demie). */
const RUBBLE_CELLS = 12;
/** Part des angles convexes des salles et des coudes de couloir qui portent une toile. */
const WEB_ROOM_RATE = 0.5;
const WEB_BEND_RATE = 0.25;

export type WebCorner = 'nw' | 'ne' | 'sw' | 'se';
export interface WebAnchor {
  x: number;
  y: number;
  corner: WebCorner;
}

const CORNERS: readonly { corner: WebCorner; dx: number; dy: number }[] = [
  { corner: 'nw', dx: -1, dy: -1 },
  { corner: 'ne', dx: 1, dy: -1 },
  { corner: 'sw', dx: -1, dy: 1 },
  { corner: 'se', dx: 1, dy: 1 },
];

/**
 * État À l'abandon (spec §6.3) : environ un objet sur cinq est renversé (`tilt`, rotation libre bornée pour
 * que ses bouts ne débordent que de `TILT_OVERHANG` case) ou cassé (variante `<objet>-broken` si elle existe,
 * sinon retiré). Tirage par salle sur `fork('decor').fork('rubble').fork('ruin-<id>')`, objets dans l'ordre.
 */
export function ruinProps(props: PlacedProp[], seed: string): PlacedProp[] {
  const rubble = new Rng(seed).fork('decor').fork('rubble');
  const rngs = new Map<number, Rng>();
  const out: PlacedProp[] = [];
  for (const p of props) {
    if (FLAT_PROPS.has(p.prop)) { out.push(p); continue; }
    let rng = rngs.get(p.roomId);
    if (!rng) rngs.set(p.roomId, rng = rubble.fork(`ruin-${p.roomId}`));
    if (!rng.chance(RUIN_RATE)) { out.push(p); continue; }
    if (rng.chance(0.5)) {
      const half = Math.max(p.w, p.h) / 2;
      const amp = Math.min(MAX_TILT, (Math.asin(Math.min(1, TILT_OVERHANG / half)) * 180) / Math.PI);
      const deg = Math.round(amp * (0.5 + rng.next() * 0.5)) * (rng.chance(0.5) ? 1 : -1);
      out.push({ ...p, tilt: deg });
    } else {
      const broken = `${p.prop}-broken`;
      if (PROP_FOOTPRINT[broken]) out.push({ ...p, prop: broken });
    }
  }
  return out;
}

/**
 * Tas de gravats le long des murs (spec §6.3), environ un pour `RUBBLE_CELLS` cases libres de chaque salle.
 * Ils passent par le placeur du décor (`RoomPlacer`) : mêmes cases interdites (ouvertures et leurs voisines,
 * cartouche, cases partielles, piliers de `pillarRooms`, eau, cases `occupied`) et même allée de circulation.
 * Tirage par salle sur `fork('decor').fork('rubble').fork('room-<id>')`.
 */
export function rubbleProps(
  level: Level,
  occupied: ReadonlySet<string>,
  seed: string,
  env: { pillarRooms?: readonly number[]; water?: ReadonlySet<string>; partial?: ReadonlySet<string> } = {},
): PlacedProp[] {
  const rubble = new Rng(seed).fork('decor').fork('rubble');
  const partial = env.partial ?? new Set(buildGeometry(level).partialCells.map(pointKey));
  const owners = floorOwners(level);
  const out: PlacedProp[] = [];
  for (const room of level.rooms) {
    const rng = rubble.fork(`room-${room.id}`);
    const placer = new RoomPlacer(
      level, room, rng, partial, owners, env.pillarRooms?.includes(room.id) ?? false, env.water ?? new Set(), occupied,
    );
    const n = Math.round((placer.freeCount / RUBBLE_CELLS) * (0.5 + rng.next()));
    const list = placer.wallCandidates('rubble');
    for (let k = 0; k < n; k++) if (!list.some((c) => placer.tryPlace('rubble', c))) break;
    out.push(...placer.out);
  }
  return out;
}

/**
 * Ancres des toiles d'araignées (spec §6.3) : environ la moitié des angles convexes des salles (case entière
 * dont les deux voisines du côté de l'angle ne sont pas du sol) et quelques coudes de couloir (l'angle
 * extérieur du coude). Tirage sur `fork('decor').fork('webs')`, salles puis couloirs dans l'ordre du niveau.
 */
export function webAnchors(level: Level, seed: string, partial?: ReadonlySet<string>): WebAnchor[] {
  const rng = new Rng(seed).fork('decor').fork('webs');
  partial ??= new Set(buildGeometry(level).partialCells.map(pointKey));
  const floor = floorOwners(level);
  const solid = (x: number, y: number) => !floor.has(`${x},${y}`);
  const out: WebAnchor[] = [];
  const seen = new Set<string>();
  const visit = (cells: readonly { x: number; y: number }[], rate: number) => {
    for (const c of cells) {
      if (partial.has(pointKey(c))) continue;
      for (const { corner, dx, dy } of CORNERS) {
        if (!solid(c.x + dx, c.y) || !solid(c.x, c.y + dy)) continue;
        const key = `${c.x},${c.y},${corner}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (rng.chance(rate)) out.push({ x: c.x, y: c.y, corner });
      }
    }
  };
  for (const room of level.rooms) visit(shapeCells(room.shape), WEB_ROOM_RATE);
  for (const corridor of level.corridors) visit(corridor.cells.filter((c) => isBend(c, solid)), WEB_BEND_RATE);
  return out;
}

/** Coude : exactement deux voisins de sol, perpendiculaires. */
function isBend(c: { x: number; y: number }, solid: (x: number, y: number) => boolean): boolean {
  const h = [!solid(c.x - 1, c.y), !solid(c.x + 1, c.y)].filter(Boolean).length;
  const v = [!solid(c.x, c.y - 1), !solid(c.x, c.y + 1)].filter(Boolean).length;
  return h === 1 && v === 1;
}
