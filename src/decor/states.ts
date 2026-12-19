import { pointKey } from '../core/geometry';
import type { Level } from '../core/model';
import { Rng } from '../core/rng';
import { buildGeometry } from '../render/geometry';
import { floorOwners } from './openings';
import { PROP_FOOTPRINT, RoomPlacer, type PlacedProp } from './place';
import { PROP_TAG } from './tags';

/** Part du mobilier renversé ou cassé à l'abandon (spec lieux et états §7). */
export const RUIN_RATE = 0.6;
/** Inclinaison maximale d'un objet renversé (degrés), et débord maximal de ses bouts hors de l'empreinte (cases). */
const MAX_TILT = 35;
const TILT_OVERHANG = 0.3;
/** Un tas de gravats pour environ `RUBBLE_CELLS` cases libres de la salle (de la moitié à une fois et demie). */
const RUBBLE_CELLS = 12;

/** Objet renversé : rotation libre bornée pour que ses bouts ne débordent que de `TILT_OVERHANG` case. */
export function toppled(p: PlacedProp, rng: Rng): PlacedProp {
  const half = Math.max(p.w, p.h) / 2;
  const amp = Math.min(MAX_TILT, (Math.asin(Math.min(1, TILT_OVERHANG / half)) * 180) / Math.PI);
  const deg = Math.round(amp * (0.5 + rng.next() * 0.5)) * (rng.chance(0.5) ? 1 : -1);
  return { ...p, tilt: deg };
}

/** Objet cassé : variante `<objet>-broken` si elle existe, sinon renversé. */
export function broken(p: PlacedProp, rng: Rng): PlacedProp {
  const b = `${p.prop}-broken`;
  return PROP_FOOTPRINT[b] ? { ...p, prop: b } : toppled(p, rng);
}

/** Mobilier touché à l'abandon : renversé ou cassé, à pile ou face. */
export function ruinOne(p: PlacedProp, rng: Rng): PlacedProp {
  return rng.chance(0.5) ? toppled(p, rng) : broken(p, rng);
}

/**
 * État À l'abandon (spec lieux et états §7) : environ `RUIN_RATE` du mobilier (étiquette `furniture`) est
 * renversé (`tilt`) ou cassé (variante `<objet>-broken`, sinon renversé) ; les autres objets ne sont pas
 * touchés, ni ceux que la pose a déjà renversés (`tilt`). Tirage par salle sur `fork('decor').fork('rubble').fork('ruin-<id>')`, objets dans l'ordre.
 */
export function ruinProps(props: PlacedProp[], seed: string): PlacedProp[] {
  const rubble = new Rng(seed).fork('decor').fork('rubble');
  const rngs = new Map<number, Rng>();
  const out: PlacedProp[] = [];
  for (const p of props) {
    // déjà renversé par la pose (rayonnages des travées d'une bibliothèque à l'abandon) : laissé tel quel
    if (PROP_TAG[p.prop] !== 'furniture' || p.tilt !== undefined) { out.push(p); continue; }
    let rng = rngs.get(p.roomId);
    if (!rng) rngs.set(p.roomId, rng = rubble.fork(`ruin-${p.roomId}`));
    if (!rng.chance(RUIN_RATE)) { out.push(p); continue; }
    out.push(ruinOne(p, rng));
  }
  return out;
}

/**
 * Tas de gravats le long des murs (spec §6.3), environ un pour `RUBBLE_CELLS` cases libres de chaque salle.
 * Ils passent par le placeur du décor (`RoomPlacer`) : mêmes cases interdites (ouvertures et leurs voisines,
 * cartouche, cases partielles, piliers de `pillarRooms`, eau, cases `occupied` et `keepFree`) et même allée de circulation.
 * Tirage par salle sur `fork('decor').fork('rubble').fork('room-<id>')`.
 */
export function rubbleProps(
  level: Level,
  occupied: ReadonlySet<string>,
  seed: string,
  env: { pillarRooms?: readonly number[]; water?: ReadonlySet<string>; partial?: ReadonlySet<string>; keepFree?: ReadonlySet<string>; props?: readonly PlacedProp[]; dryAccessRooms?: ReadonlySet<number> } = {},
): PlacedProp[] {
  const rubble = new Rng(seed).fork('decor').fork('rubble');
  const partial = env.partial ?? new Set(buildGeometry(level).partialCells.map(pointKey));
  const owners = floorOwners(level);
  const out: PlacedProp[] = [];
  for (const room of level.rooms) {
    // Cage d'escalier : l'escalier (dessiné avant les objets) ne doit pas être couvert par des gravats.
    if (room.stairs) continue;
    const rng = rubble.fork(`room-${room.id}`);
    const placer = new RoomPlacer(
      level, room, rng, partial, owners, env.pillarRooms?.includes(room.id) ?? false, env.water ?? new Set(), occupied,
      env.keepFree, { existing: env.props, dryAccess: env.dryAccessRooms?.has(room.id) },
    );
    const n = Math.round((placer.freeCount / RUBBLE_CELLS) * (0.5 + rng.next()));
    const list = placer.wallCandidates('rubble');
    for (let k = 0; k < n; k++) if (!list.some((c) => placer.tryPlace('rubble', c))) break;
    out.push(...placer.out);
  }
  return out;
}
