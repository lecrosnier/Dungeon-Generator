import { pointKey, type Point, type Rect } from '../core/geometry';
import type { RoomShape } from '../core/model';
import { shapeBounds, shapeCells, shapeDoorSlots, type DoorSlot } from '../core/shapes';
import type { Rng } from '../core/rng';
import { CORRIDOR_LENGTH, N4 } from './constants';
import type { ConnectionKind, KindChooser } from './connectionKind';
import type { FloorMap } from './floormap';
import { adjacency, bfsDistances } from './graph';
import { DIRS, SIDES, orientationOf, step, type Draft, type DraftConnection, type DraftDoor, type DraftRoom } from './layout';

/** Distance de graphe minimale pour qu'une boucle soit utile. */
const MIN_DISTANCE = 3;
/** Écart (en cases) au-delà duquel aucun couloir de boucle ne peut relier deux salles. */
const MAX_GAP = CORRIDOR_LENGTH[1] + 2;

interface LoopPlacement {
  kind: ConnectionKind;
  doors: DraftDoor[];
  corridor?: Point[];
}

const same = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
const neg = (d: Point): Point => ({ x: -d.x, y: -d.y });
const dot = (p: Point, d: Point) => p.x * d.x + p.y * d.y;

/** Géométrie d'une salle utile aux boucles, calculée une fois par salle. */
interface RoomGeom {
  bounds: Rect;
  /** Emplacements de porte par côté, par position croissante. */
  slots: Record<DoorSlot['side'], Point[]>;
  cells: ReadonlySet<string>;
}

function roomGeom(shape: RoomShape): RoomGeom {
  const slots: RoomGeom['slots'] = { n: [], s: [], e: [], w: [] };
  for (const d of shapeDoorSlots(shape)) slots[d.side].push(d.at);
  return { bounds: shapeBounds(shape), slots, cells: new Set(shapeCells(shape).map(pointKey)) };
}

/** Une porte libre : case vide (jamais une porte existante) dont seuls les voisins `linked` sont praticables. */
function doorIsFree(map: FloorMap, at: Point, linked: readonly Point[]): boolean {
  if (map.isDoor(at) || map.isFloor(at)) return false;
  for (const n of N4) {
    const q = step(at, n);
    if (linked.some((l) => same(l, q))) continue;
    if (map.isFloor(q) || map.isDoor(q)) return false;
  }
  return true;
}

function firstDirect(map: FloorMap, a: RoomGeom, b: RoomGeom): LoopPlacement | null {
  for (const side of SIDES) {
    const dir = DIRS[side];
    for (const at of a.slots[side]) {
      const beyond = step(at, dir);
      if (!b.cells.has(pointKey(beyond))) continue;
      if (doorIsFree(map, at, [step(at, neg(dir)), beyond])) {
        return { kind: 'direct', doors: [{ at, orientation: orientationOf(dir) }] };
      }
    }
  }
  return null;
}

interface CorridorGeometry {
  da: Point;
  db: Point;
  va: Point;
  vb: Point;
  cells: Point[];
}

/** Couloir droit (murs opposés) ou en L (murs perpendiculaires) de `da` à `db` ; null si hors bornes. */
function corridorBetween(da: Point, va: Point, db: Point, vb: Point): Point[] | null {
  const cells: Point[] = [];
  if (va.x === -vb.x && va.y === -vb.y) {
    if (dot(da, { x: va.y, y: va.x }) !== dot(db, { x: va.y, y: va.x })) return null;
    const n = dot({ x: db.x - da.x, y: db.y - da.y }, va) - 1;
    if (n < CORRIDOR_LENGTH[0] || n > CORRIDOR_LENGTH[1]) return null;
    for (let p = step(da, va), i = 0; i < n; i++, p = step(p, va)) cells.push(p);
    return cells;
  }
  if (dot(va, vb) !== 0) return null;
  const corner: Point = va.x !== 0 ? { x: db.x, y: da.y } : { x: da.x, y: db.y };
  const k = dot({ x: corner.x - da.x, y: corner.y - da.y }, va);
  const m = dot({ x: corner.x - db.x, y: corner.y - db.y }, vb);
  if (k < 1 || m < 1 || k + m - 1 < CORRIDOR_LENGTH[0] || k + m - 1 > CORRIDOR_LENGTH[1]) return null;
  for (let p = da, i = 0; i < k; i++) cells.push((p = step(p, va)));
  const back = neg(vb);
  for (let p = corner, j = 1; j < m; j++) cells.push((p = step(p, back)));
  return cells;
}

function firstCorridor(map: FloorMap, a: RoomGeom, b: RoomGeom): LoopPlacement | null {
  const geometries: CorridorGeometry[] = [];
  for (const sa of SIDES) {
    const va = DIRS[sa];
    const doorsA = a.slots[sa];
    for (const sb of SIDES) {
      if (sb === sa) continue;
      const vb = DIRS[sb];
      const doorsB = b.slots[sb];
      for (const da of doorsA) {
        for (const db of doorsB) {
          const cells = corridorBetween(da, va, db, vb);
          if (cells) geometries.push({ da, db, va, vb, cells });
        }
      }
    }
  }
  // Positions de porte croissantes (côté a puis côté b), ordre total.
  geometries.sort((g, h) => g.da.y - h.da.y || g.da.x - h.da.x || g.db.y - h.db.y || g.db.x - h.db.x);
  for (const g of geometries) {
    if (!doorIsFree(map, g.da, [step(g.da, neg(g.va)), step(g.da, g.va)])) continue;
    if (!doorIsFree(map, g.db, [step(g.db, neg(g.vb)), step(g.db, g.vb)])) continue;
    if (!map.canPlace(g.cells, [g.da, g.db])) continue;
    return {
      kind: 'corridor',
      doors: [
        { at: g.da, orientation: orientationOf(g.va) },
        { at: g.db, orientation: orientationOf(g.vb) },
      ],
      corridor: g.cells,
    };
  }
  return null;
}

function firstPlacement(map: FloorMap, a: RoomGeom, b: RoomGeom, order: readonly ConnectionKind[]): LoopPlacement | null {
  for (const kind of order) {
    const p = kind === 'direct' ? firstDirect(map, a, b) : firstCorridor(map, a, b);
    if (p) return p;
  }
  return null;
}

function tooFar(ra: RoomGeom, rb: RoomGeom): boolean {
  const a = ra.bounds, b = rb.bounds;
  const gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  return Math.max(gx, gy) > MAX_GAP;
}

/**
 * Ajoute jusqu'à `count` boucles entre salles éloignées dans le graphe (§5.5, étape 4).
 * Les paires reliables (directement et/ou par couloir) sont calculées une fois ; la carte ne faisant que
 * se remplir, une paire tirée est revalidée au moment de la pose et un type qui échoue est écarté pour elle.
 * Avec une cible de couloirs : une fois la cible atteinte, seules les paires reliables directement restent
 * candidates ; s'il ne reste que des couloirs à poser, les paires reliables par couloir sont préférées.
 * Il peut alors y avoir moins de boucles que prévu.
 */
export function addLoops(rng: Rng, draft: Draft, count: number, kinds: KindChooser): void {
  if (count <= 0) return;
  kinds.beginLoops(count);
  const { map, rooms } = draft;
  const n = rooms.length;
  const geoms = rooms.map((r: DraftRoom) => roomGeom(r.shape));
  const geomOf = (i: number): RoomGeom => geoms[i] as RoomGeom;
  const directOk: boolean[] = new Array<boolean>(n * n).fill(false);
  const corridorOk: boolean[] = new Array<boolean>(n * n).fill(false);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = geomOf(i);
      const b = geomOf(j);
      if (tooFar(a, b)) continue;
      directOk[i * n + j] = firstDirect(map, a, b) !== null;
      corridorOk[i * n + j] = firstCorridor(map, a, b) !== null;
    }
  }

  for (let added = 0; added < count; added++) {
    const adj = adjacency(n, draft.connections);
    const dist = rooms.map((_, i) => bfsDistances(adj, i));
    const needed = kinds.corridorsNeeded;
    /** Types admis pour cette boucle (cible atteinte ⇒ direct seulement). */
    const allowed: readonly ConnectionKind[] = needed !== null && needed <= 0 ? ['direct'] : ['direct', 'corridor'];
    const onlyCorridors = needed !== null && needed >= count - added;
    const usable = (k: number) =>
      (allowed.includes('direct') && directOk[k] === true) || (allowed.includes('corridor') && corridorOk[k] === true);
    const collect = (filter: (k: number) => boolean) => {
      const pairs: [number, number][] = [];
      const weights: number[] = [];
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const d = dist[i]?.[j] ?? -1;
          if (filter(i * n + j) && d >= MIN_DISTANCE) {
            pairs.push([i, j]);
            weights.push(d - (MIN_DISTANCE - 1));
          }
        }
      }
      return { pairs, weights };
    };
    let placed = false;
    while (!placed) {
      let candidates = onlyCorridors ? collect((k) => corridorOk[k] === true) : collect(usable);
      if (candidates.pairs.length === 0 && onlyCorridors) candidates = collect(usable);
      const { pairs, weights } = candidates;
      if (pairs.length === 0) return;
      const [i, j] = rng.weighted(pairs, weights);
      const k = i * n + j;
      const order = kinds.next().filter((kind) => allowed.includes(kind));
      const placement = firstPlacement(map, geomOf(i), geomOf(j), order);
      if (!placement) {
        for (const kind of order) (kind === 'direct' ? directOk : corridorOk)[k] = false;
        continue;
      }
      map.place(placement.corridor ?? [], placement.doors.map((d) => d.at));
      kinds.record(placement.kind);
      const connection: DraftConnection = { a: i, b: j, kind: placement.kind, doors: placement.doors, isLoop: true };
      if (placement.corridor) connection.corridor = placement.corridor;
      draft.connections.push(connection);
      directOk[k] = false;
      corridorOk[k] = false;
      placed = true;
    }
  }
}
