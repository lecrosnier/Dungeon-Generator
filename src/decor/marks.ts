import { pointKey, type Point, type Side } from '../core/geometry';
import type { Door, Level, Room } from '../core/model';
import { Rng } from '../core/rng';
import { shapeCells } from '../core/shapes';
import { labelCells } from './label';
import { floorOwners, openingsOf } from './openings';
import type { PlacedProp } from './place';

/**
 * Marque d'un état (spec lieux et états §11 point 2), hors du placeur : elle n'occupe aucune case et ne compte pas
 * dans la densité. `at` : case de sol où elle est dessinée ; `dir` : côté de la paroi (torche) ou de la porte
 * (barricade) contre lequel elle s'appuie. Une torche murale porte la salle qui la contient (`roomId`, absent dans
 * un couloir) ; une barricade porte sa porte (`doorId`) et la salle où elle est dessinée.
 */
export interface Mark {
  kind: 'torch' | 'barricade';
  roomId?: number;
  doorId?: number;
  at: Point;
  dir: Side;
}

const SIDES: readonly Side[] = ['n', 'e', 's', 'w'];
const SIDE_VEC: Readonly<Record<Side, readonly [number, number]>> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
/** Une torche pour environ `CELLS_PER_TORCH` cases de salle, de 1 à `MAX_ROOM_TORCHES` ; écart minimal entre deux. */
const CELLS_PER_TORCH = 16;
const MAX_ROOM_TORCHES = 4;
const TORCH_SPACING = 3;
/** Couloirs : une torche pour environ `CORRIDOR_STEP` cases (arrondi : dès 3 cases). */
const CORRIDOR_STEP = 6;

const manhattan = (a: Point, b: Point): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/**
 * Torches murales de l'état En activité (spec lieux et états §7 et §11 point 1) : dans chaque salle (hors cages
 * d'escalier et cour), une pour environ `CELLS_PER_TORCH` cases, sur une case qui touche la roche, sans objet, hors
 * du numéro (marge d'une demi-case), à plus d'une case des ouvertures, à `TORCH_SPACING` cases au moins l'une de
 * l'autre ; dans les couloirs, une pour environ `CORRIDOR_STEP` cases, réparties, loin des portes et des salles.
 * Jamais sur les cases de `rails` (rails des wagonnets). Tirages sur
 * `fork('decor').fork('state').fork('torches').fork('room-<id>' | 'corridor-<id>')`.
 */
export function torchMarks(
  level: Level,
  props: readonly PlacedProp[],
  seed: string,
  partial: ReadonlySet<string>,
  rails: readonly { cells: readonly Point[] }[] = [],
  water: ReadonlySet<string> = new Set(),
): Mark[] {
  const root = new Rng(seed).fork('decor').fork('state').fork('torches');
  const owners = floorOwners(level);
  const taken = new Set<string>([...water, ...rails.flatMap(r => r.cells.map(pointKey))]);
  for (const p of props) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) taken.add(`${x},${y}`);
  const walls = (c: Point): Side[] => SIDES.filter((s) => !owners.has(`${c.x + SIDE_VEC[s][0]},${c.y + SIDE_VEC[s][1]}`));
  const out: Mark[] = [];
  for (const room of level.rooms) {
    if (room.stairs || room.court) continue;
    const rng = root.fork(`room-${room.id}`);
    const cells = shapeCells(room.shape);
    const label = labelCells(room);
    const openings = openingsOf(room, owners);
    const cands: [Point, Side][] = [];
    for (const c of cells) {
      const k = pointKey(c);
      if (partial.has(k) || taken.has(k) || label.has(k) || openings.some((o) => manhattan(o, c) <= 1)) continue;
      for (const s of walls(c)) cands.push([c, s]);
    }
    const want = Math.min(MAX_ROOM_TORCHES, Math.max(1, Math.round(cells.length / CELLS_PER_TORCH)));
    const chosen: Point[] = [];
    for (const [c, dir] of rng.shuffle(cands)) {
      if (chosen.length >= want) break;
      if (chosen.some((q) => manhattan(q, c) < TORCH_SPACING)) continue;
      chosen.push(c);
      out.push({ kind: 'torch', roomId: room.id, at: c, dir });
    }
  }
  const ends = new Set(level.doors.map((d) => pointKey(d.at)));
  for (const r of level.rooms) for (const c of shapeCells(r.shape)) ends.add(pointKey(c));
  const used = new Set<string>();
  for (const cor of level.corridors) {
    const rng = root.fork(`corridor-${cor.id}`);
    const cands = cor.cells.filter((c) => {
      const k = pointKey(c);
      if (used.has(k) || taken.has(k) || partial.has(k) || ends.has(k)) return false;
      return !SIDES.some((s) => ends.has(`${c.x + SIDE_VEC[s][0]},${c.y + SIDE_VEC[s][1]}`)) && walls(c).length > 0;
    });
    const n = Math.min(cands.length, Math.round(cor.cells.length / CORRIDOR_STEP));
    for (let i = 0; i < n; i++) {
      // réparties le long du couloir
      const c = cands[Math.floor(((i + 0.5) * cands.length) / n)]!;
      used.add(pointKey(c));
      out.push({ kind: 'torch', at: c, dir: rng.pick(walls(c)) });
    }
  }
  return out;
}

/** Barricades par niveau (spec lieux et états §7). */
const BARRICADES = 2;

/**
 * Barricades de planches de l'état Occupé (spec lieux et états §7 et §11 point 2) : `BARRICADES` portes de salle
 * (ni porte extérieure, ni emplacement de passage, ni porte secrète). La marque est dessinée devant la porte, dans
 * la salle (`at`, la porte du côté `dir`) : la porte et l'accès ne changent pas. Préférences, dans l'ordre : une
 * case `at` lisible (ni sous le numéro, marge comprise, ni partielle), puis une salle de camp (`campfire`) ; à
 * préférence égale, ordre tiré. Tirage sur `fork('decor').fork('state').fork('barricades')`.
 */
export function barricadeMarks(level: Level, props: readonly PlacedProp[], seed: string, partial: ReadonlySet<string>): Mark[] {
  const rng = new Rng(seed).fork('decor').fork('state').fork('barricades');
  const roomAt = new Map<string, Room>();
  for (const r of level.rooms) for (const c of shapeCells(r.shape)) roomAt.set(pointKey(c), r);
  const labels = new Map(level.rooms.map((r) => [r.id, labelCells(r)]));
  const camps = new Set(props.filter((p) => p.prop === 'campfire').map((p) => p.roomId));
  // rang d'une marque : 0 le mieux (case lisible, salle de camp) à 3
  const rank = (m: Mark): number => {
    const k = pointKey(m.at);
    const hidden = partial.has(k) || labels.get(m.roomId!)!.has(k);
    return (hidden ? 2 : 0) + (camps.has(m.roomId!) ? 0 : 1);
  };
  const front = (d: Door): Mark | null => {
    let best: Mark | null = null;
    for (const s of SIDES) {
      const [dx, dy] = SIDE_VEC[s];
      const at = { x: d.at.x - dx, y: d.at.y - dy };
      const room = roomAt.get(pointKey(at));
      if (!room) continue;
      const m: Mark = { kind: 'barricade', doorId: d.id, roomId: room.id, at, dir: s };
      if (!best || rank(m) < rank(best)) best = m;
    }
    return best;
  };
  const marks = level.doors
    .filter((d) => !d.outside && !d.passage && d.kind !== 'secret')
    .map(front)
    .filter((m): m is Mark => m !== null);
  const order = rng.shuffle(marks);
  return [0, 1, 2, 3].flatMap((r) => order.filter((m) => rank(m) === r)).slice(0, BARRICADES);
}
