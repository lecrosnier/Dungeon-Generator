import { type Point, type Rect, type Side } from '../../core/geometry';
import type { EntrancePosition, RoomShape } from '../../core/model';
import type { Rng } from '../../core/rng';
import { shapeCells } from '../../core/shapes';
import { FloorMap } from '../floormap';
import type { Draft, DraftDoor } from '../layout';

const SIDES: readonly Side[] = ['n', 's', 'e', 'w'];
const EDGE: Partial<Record<EntrancePosition, Side>> = { 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' };

/** Bord d'entrée d'un bâtiment (spec §5.5) : celui demandé ; `center` et `edge-any` tirent un bord sur `rng`. */
export function entranceSide(rng: Rng, entrance: EntrancePosition): Side {
  return EDGE[entrance] ?? rng.pick(SIDES);
}

/**
 * Rotation du repère canonique (bornes `w × h` en (0,0), entrée au sud) qui amène l'entrée sur `side` :
 * nord 180°, est et ouest un quart de tour. L'axe garde sa coordonnée (colonne au nord et au sud, rangée à
 * l'est et à l'ouest) : la colonne d'axe est le milieu des bornes.
 */
function turn(side: Side, w: number, h: number): (p: Point) => Point {
  switch (side) {
    case 's': return (p) => ({ x: p.x, y: p.y });
    case 'n': return (p) => ({ x: w - 1 - p.x, y: h - 1 - p.y });
    case 'e': return (p) => ({ x: p.y, y: w - 1 - p.x });
    case 'w': return (p) => ({ x: h - 1 - p.y, y: p.x });
  }
}

/** Rotation inverse de `turn` : d'une case du plan tourné vers `side` à sa case du repère canonique `w × h`. */
function unturn(side: Side, w: number, h: number): (p: Point) => Point {
  switch (side) {
    case 's': return (p) => ({ x: p.x, y: p.y });
    case 'n': return (p) => ({ x: w - 1 - p.x, y: h - 1 - p.y });
    case 'e': return (p) => ({ x: w - 1 - p.y, y: p.x });
    case 'w': return (p) => ({ x: p.y, y: h - 1 - p.x });
  }
}

function mapRect(t: (p: Point) => Point): (r: Rect) => Rect {
  return (r) => {
    const p = t({ x: r.x, y: r.y }), q = t({ x: r.x + r.w - 1, y: r.y + r.h - 1 });
    return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x) + 1, h: Math.abs(p.y - q.y) + 1 };
  };
}

/** Rectangle du repère canonique (bornes `w × h` en (0,0)) tourné vers `side`, comme par `orientDraft`. */
export function orientRect(side: Side, w: number, h: number): (r: Rect) => Rect {
  return mapRect(turn(side, w, h));
}

/** Inverse de `orientRect` : rectangle du plan tourné vers `side` ramené dans le repère canonique `w × h`. */
export function canonicalRect(side: Side, w: number, h: number): (r: Rect) => Rect {
  return mapRect(unturn(side, w, h));
}

/**
 * Plan canonique tourné vers `side` : salles (rectangles, rotondes et octogones, toutes symétriques par quart de
 * tour), portes (orientation échangée sur un quart de tour), vides dessinés, données du bâtiment et bornes.
 */
export function orientDraft(draft: Draft, side: Side): Draft {
  const b = draft.bounds;
  if (b.x !== 0 || b.y !== 0) throw new Error('orientDraft: bornes canoniques attendues en (0,0)');
  const info = draft.building;
  if (side === 's') return info ? { ...draft, building: { ...info, side } } : draft;
  const t = turn(side, b.w, b.h);
  const quarter = side === 'e' || side === 'w';
  const rect = mapRect(t);
  const shape = (s: RoomShape): RoomShape => {
    if (s.kind !== 'rect' && s.kind !== 'round' && s.kind !== 'octagon') throw new Error(`orientDraft: forme ${s.kind} non prise en charge`);
    return { ...s, rect: rect(s.rect) };
  };
  const door = (d: DraftDoor): DraftDoor => ({ ...d, at: t(d.at), orientation: quarter ? (d.orientation === 'h' ? 'v' : 'h') : d.orientation });

  const bounds: Rect = { x: 0, y: 0, w: quarter ? b.h : b.w, h: quarter ? b.w : b.h };
  const rooms = draft.rooms.map((r) => ({ ...r, shape: shape(r.shape) }));
  const connections = draft.connections.map((c) => {
    const out = { ...c, doors: c.doors.map(door) };
    if (c.corridor) out.corridor = c.corridor.map(t);
    return out;
  });
  const entranceDoor = door(draft.entranceDoor);
  const map = new FloorMap(bounds);
  for (const r of rooms) map.place(shapeCells(r.shape), []);
  map.place([], [...(entranceDoor.outside ? [entranceDoor.at] : []), ...connections.flatMap((c) => c.doors.map((d) => d.at))]);
  const out: Draft = { ...draft, bounds, map, rooms, connections, entranceDoor };
  if (draft.features) out.features = draft.features.map((f) => ({ kind: f.kind, rect: rect(f.rect) }));
  if (info) {
    out.building = {
      ...info,
      side,
      footprint: info.footprint.map(rect),
      voids: info.voids.map(rect),
      empty: info.empty.map(rect),
    };
  }
  return out;
}
