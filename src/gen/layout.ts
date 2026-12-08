import type { Point, Rect, Side } from '../core/geometry';
import type { EntrancePosition, GenerationParams, RoomShape } from '../core/model';
import { shapeCells, shapeDoorSlots } from '../core/shapes';
import type { Rng } from '../core/rng';
import type { ConnectionKind, KindChooser } from './connectionKind';
import { FloorMap } from './floormap';
import { CORRIDOR_LENGTH } from './constants';

export interface DraftRoom {
  /** Ordre de création (entrée = 0). */
  key: number;
  shape: RoomShape;
  isEntrance: boolean;
}

export interface DraftDoor {
  at: Point;
  /** 'h' : porte dans un mur horizontal (côté n/s) ; 'v' : mur vertical (e/w). */
  orientation: 'h' | 'v';
  outside?: true;
}

export interface DraftConnection {
  a: number;
  b: number;
  kind: ConnectionKind;
  /** Direct : la porte commune ; couloir : porte côté `a` puis porte côté `b`. */
  doors: DraftDoor[];
  /** Cases du couloir dans l'ordre du chemin, portes exclues. */
  corridor?: Point[];
  isLoop: boolean;
}

export interface Draft {
  bounds: Rect;
  map: FloorMap;
  rooms: DraftRoom[];
  connections: DraftConnection[];
  entranceDoor: DraftDoor;
}

const ROOM_SIZE = [3, 8] as const;
const ENTRANCE_SIZE = [3, 6] as const;
const BEND_PROBABILITY = 0.5;
const CENTER_JITTER = 2;
const TRIES_PER_ROOM = 60;
const TRIES_PER_PARENT = 20;

export const SIDES: readonly Side[] = ['n', 's', 'e', 'w'];
const EDGE_SIDES: Record<'edge-n' | 'edge-s' | 'edge-e' | 'edge-w', Side> = {
  'edge-n': 'n',
  'edge-s': 's',
  'edge-e': 'e',
  'edge-w': 'w',
};
export const DIRS: Record<Side, Point> = {
  n: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  e: { x: 1, y: 0 },
  w: { x: -1, y: 0 },
};

/** Côté de la zone de travail carrée (30 ≈ surface moyenne d'une salle 3–8). */
export function workAreaSide(roomCount: number): number {
  return Math.max(24, Math.round(Math.sqrt(roomCount * 30 * 3)));
}

export const step = (p: Point, d: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });
export const orientationOf = (d: Point): 'h' | 'v' => (d.y !== 0 ? 'h' : 'v');

/**
 * Case de mur tirée parmi les emplacements de porte du côté `side` de la forme (un seul tirage ;
 * pour un rectangle : position uniforme le long du côté, hors coins). Null si le côté n'en a aucun.
 */
function wallCell(rng: Rng, shape: RoomShape, side: Side): Point | null {
  const slots = shapeDoorSlots(shape).filter((d) => d.side === side);
  if (slots.length === 0) return null;
  return (slots[rng.int(0, slots.length - 1)] as (typeof slots)[number]).at;
}

/** Salle rectangulaire w×h commençant juste après `door` dans la direction `dir` et couvrant sa ligne/colonne. */
function rectBeyond(rng: Rng, door: Point, dir: Point, w: number, h: number): RoomShape {
  const first = step(door, dir);
  if (dir.y !== 0) {
    return { kind: 'rect', rect: { x: door.x - rng.int(0, w - 1), y: dir.y < 0 ? first.y - h + 1 : first.y, w, h } };
  }
  return { kind: 'rect', rect: { x: dir.x < 0 ? first.x - w + 1 : first.x, y: door.y - rng.int(0, h - 1), w, h } };
}

export function placeEntrance(
  rng: Rng,
  map: FloorMap,
  entrance: EntrancePosition,
): { room: RoomShape; door: DraftDoor } {
  const b = map.bounds;
  const w = rng.int(ENTRANCE_SIZE[0], ENTRANCE_SIZE[1]);
  const h = rng.int(ENTRANCE_SIZE[0], ENTRANCE_SIZE[1]);
  let room: Rect;
  let side: Side;
  if (entrance === 'center') {
    room = {
      x: b.x + Math.floor((b.w - w) / 2) + rng.int(-CENTER_JITTER, CENTER_JITTER),
      y: b.y + Math.floor((b.h - h) / 2) + rng.int(-CENTER_JITTER, CENTER_JITTER),
      w,
      h,
    };
    side = rng.pick(SIDES);
  } else {
    side = entrance === 'edge-any' ? rng.pick(SIDES) : EDGE_SIDES[entrance];
    // La salle touche la ligne/colonne intérieure de la marge ; sa position le long du bord est tirée.
    if (side === 'n' || side === 's') {
      const x = b.x + 1 + rng.int(0, b.w - 2 - w);
      room = { x, y: side === 'n' ? b.y + 1 : b.y + b.h - 1 - h, w, h };
    } else {
      const y = b.y + 1 + rng.int(0, b.h - 2 - h);
      room = { x: side === 'w' ? b.x + 1 : b.x + b.w - 1 - w, y, w, h };
    }
  }
  const shape: RoomShape = { kind: 'rect', rect: room };
  // Bord : la case de mur du côté du bord est la case de marge, face à la salle.
  const at = wallCell(rng, shape, side);
  if (!at) throw new Error('placeEntrance: aucun emplacement de porte');
  const door: DraftDoor = { at, orientation: orientationOf(DIRS[side]), outside: true };
  map.place(shapeCells(shape), [door.at]);
  return { room: shape, door };
}

interface Placement {
  room: RoomShape;
  /** Sol à poser : salle puis couloir éventuel. */
  floor: Point[];
  doors: DraftDoor[];
  corridor?: Point[];
}

/** Un essai de salle fille accrochée à `parent` ; null si la règle d'écart ou la zone est violée. */
function tryPlace(rng: Rng, map: FloorMap, parent: RoomShape, kind: ConnectionKind, maxSize: number): Placement | null {
  const side = rng.pick(SIDES);
  const w = rng.int(ROOM_SIZE[0], maxSize);
  const h = rng.int(ROOM_SIZE[0], maxSize);
  let dir = DIRS[side];
  const start = wallCell(rng, parent, side);
  if (!start) return null;
  let last = start;
  const doors: DraftDoor[] = [{ at: last, orientation: orientationOf(dir) }];
  let corridor: Point[] | undefined;
  if (kind === 'corridor') {
    const length = rng.int(CORRIDOR_LENGTH[0], CORRIDOR_LENGTH[1]);
    const bendAfter = rng.chance(BEND_PROBABILITY) ? rng.int(1, length - 1) : length;
    const turn: Point = bendAfter < length ? rng.pick([{ x: dir.y, y: dir.x }, { x: -dir.y, y: -dir.x }]) : dir;
    corridor = [];
    for (let i = 0; i < length; i++) {
      if (i === bendAfter) dir = turn;
      last = step(last, dir);
      corridor.push(last);
    }
    last = step(last, dir);
    doors.push({ at: last, orientation: orientationOf(dir) });
  }
  const room = rectBeyond(rng, last, dir, w, h);
  const floor = corridor ? [...shapeCells(room), ...corridor] : shapeCells(room);
  // Règle unique de porte : ni réutilisée, ni collée à une autre porte ou à du sol étranger.
  for (const d of doors) {
    const o = d.orientation === 'h' ? { x: 0, y: 1 } : { x: 1, y: 0 };
    if (!map.canPlaceDoor(d.at, [step(d.at, o), step(d.at, { x: -o.x, y: -o.y })])) return null;
  }
  if (!map.canPlace(floor, doors.map((d) => d.at))) return null;
  return corridor ? { room, floor, doors, corridor } : { room, floor, doors };
}

export function growLayout(rng: Rng, params: GenerationParams, side: number, kinds: KindChooser): Draft {
  const bounds: Rect = { x: 0, y: 0, w: side, h: side };
  const map = new FloorMap(bounds);
  const entrance = placeEntrance(rng, map, params.entrance);
  const rooms: DraftRoom[] = [{ key: 0, shape: entrance.room, isEntrance: true }];
  const connections: DraftConnection[] = [];
  const degree: number[] = [0];
  const exhausted: boolean[] = [false];
  let budget = params.roomCount * TRIES_PER_ROOM;

  while (rooms.length < params.roomCount && budget > 0) {
    // Les salles peu connectées sont favorisées, pour un plan ramifié plutôt qu'une chaîne ;
    // une salle qui a déjà épuisé ses essais n'est plus choisie (la place ne fait que diminuer).
    const weights = rooms.map((r) => (exhausted[r.key] ? 0 : 1 / (1 + (degree[r.key] ?? 0))));
    if (!weights.some((w) => w > 0)) break;
    const parent = rng.weighted(rooms, weights);
    let placed: { kind: ConnectionKind; placement: Placement } | null = null;
    for (const kind of kinds.next()) {
      for (let i = 0; i < TRIES_PER_PARENT && budget > 0 && !placed; i++) {
        budget--;
        // Taille maximale réduite au fil des essais : les petites salles se glissent là où les grandes échouent.
        const maxSize = ROOM_SIZE[1] - Math.floor((i * (ROOM_SIZE[1] - ROOM_SIZE[0])) / TRIES_PER_PARENT);
        const placement = tryPlace(rng, map, parent.shape, kind, maxSize);
        if (placement) placed = { kind, placement };
      }
      if (placed) break;
    }
    if (!placed) {
      exhausted[parent.key] = true;
      continue;
    }

    const { kind, placement } = placed;
    map.place(placement.floor, placement.doors.map((d) => d.at));
    kinds.record(kind);
    const key = rooms.length;
    rooms.push({ key, shape: placement.room, isEntrance: false });
    degree[parent.key] = (degree[parent.key] ?? 0) + 1;
    degree[key] = 1;
    exhausted[key] = false;
    const connection: DraftConnection = { a: parent.key, b: key, kind, doors: placement.doors, isLoop: false };
    if (placement.corridor) connection.corridor = placement.corridor;
    connections.push(connection);
  }

  return { bounds, map, rooms, connections, entranceDoor: entrance.door };
}
