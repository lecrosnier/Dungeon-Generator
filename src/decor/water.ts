import { pointKey, type Point, type Rect } from '../core/geometry';
import type { Level } from '../core/model';
import { Rng } from '../core/rng';
import { shapeBounds, shapeCells } from '../core/shapes';
import type { Theme } from './types';

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const SIDES = ['n', 'e', 's', 'w'] as const;

/** Bassin : la moitié des cases, les plus proches du centre (distance de Chebyshev rapportée aux côtés). */
function poolCells(cells: readonly Point[], b: Rect): Point[] {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const d = (c: Point) => Math.max(Math.abs(c.x + 0.5 - cx) / b.w, Math.abs(c.y + 0.5 - cy) / b.h);
  const sorted = [...cells].sort((p, q) => d(p) - d(q) || p.y - q.y || p.x - q.x);
  return sorted.slice(0, Math.round(cells.length / 2));
}

/** Inondation : la moitié des cases, celles du côté `side` (n : les plus hautes, etc.). */
function floodCells(cells: readonly Point[], side: typeof SIDES[number]): Point[] {
  const along = { n: (c: Point) => c.y, s: (c: Point) => -c.y, w: (c: Point) => c.x, e: (c: Point) => -c.x }[side];
  const across = side === 'n' || side === 's' ? (c: Point) => c.x : (c: Point) => c.y;
  const sorted = [...cells].sort((p, q) => along(p) - along(q) || across(p) - across(q));
  return sorted.slice(0, Math.round(cells.length / 2));
}

/**
 * Cases d'eau du niveau (spec §6.2), en clés `pointKey` : tous les couloirs et boyaux si le thème les inonde
 * (avec les portes qui les touchent), plus l'eau des recettes — `pool` (bassin central, environ la moitié de
 * l'aire) ou `flood` (la moitié de la salle, d'un côté tiré au sort). Le côté se tire sur
 * `fork('decor').fork('water').fork('room-<id>')`, pour qu'une salle retouchée ne change que son eau.
 */
export function waterCells(level: Level, theme: Theme, functions: ReadonlyMap<number, string>, seed: string): Set<string> {
  const out = new Set<string>();
  if (theme.floodCorridors) {
    // galeries d'un plan symétrique : inondées comme les couloirs qu'elles remplacent
    const corridor = new Set([
      ...level.corridors.flatMap((c) => c.cells.map(pointKey)),
      ...level.rooms.filter((r) => r.gallery).flatMap((r) => shapeCells(r.shape).map(pointKey)),
    ]);
    for (const k of corridor) out.add(k);
    for (const d of level.doors) {
      if (N4.some(([dx, dy]) => corridor.has(pointKey({ x: d.at.x + dx, y: d.at.y + dy })))) out.add(pointKey(d.at));
    }
  }
  const water = new Rng(seed).fork('decor').fork('water');
  for (const room of level.rooms) {
    const kind = theme.functions.find((f) => f.id === functions.get(room.id))?.water;
    if (!kind) continue;
    const cells = shapeCells(room.shape);
    const b = shapeBounds(room.shape);
    const wet = kind === 'pool' ? poolCells(cells, b) : floodCells(cells, water.fork(`room-${room.id}`).pick(SIDES));
    for (const c of wet) out.add(pointKey(c));
  }
  return out;
}
