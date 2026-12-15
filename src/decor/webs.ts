import { pointKey, type Point } from '../core/geometry';
import type { Level, Room } from '../core/model';
import { Rng } from '../core/rng';
import { shapeBounds, shapeCells, shapeLabelCell } from '../core/shapes';
import { labelCells } from './label';
import { floorOwners } from './openings';

/**
 * Fil de soie, en coordonnées de cases : `[x1, y1, x2, y2]` (segment) ou `[x1, y1, mx, my, x2, y2]` (courbe du
 * second degré, `m` point de contrôle).
 */
export type Strand = readonly number[];

/** Cocon dessiné au centre de la case `(x, y)`, tourné de `angle` degrés. */
export interface Cocoon {
  x: number;
  y: number;
  angle: number;
}

/** Petit éventail de toile dans un angle convexe : la case de l'angle et ses fils. */
export interface WebFan {
  cell: Point;
  strands: Strand[];
}

/** Nappe de soie couvrant une salle ou un couloir entier (spec §6.3). */
export interface SilkSheet {
  zone: 'room' | 'corridor';
  id: number;
  /** Cases entières de la zone (cases partielles exclues) : fils, éventails et cocons. */
  cells: Point[];
  /**
   * Toutes les cases de la zone, cases partielles comprises : le voile, découpé au contour exact du sol par
   * `decor-clip`, suit ainsi le mur courbe des salles rondes et des octogones au lieu de s'arrêter en escalier.
   */
  wash: Point[];
  /** Longs fils tendus d'une paroi à l'autre. */
  threads: Strand[];
  /** Fins fils de liaison entre les grands fils. */
  links: Strand[];
  fans: WebFan[];
  cocoons: Cocoon[];
}

/** Repaire : toile géante en orbe, fils d'ancrage depuis les angles convexes, cocons. */
export interface WebLair {
  roomId: number;
  /** Cases de la salle, partielles comprises (découpe de l'orbe). */
  cells: Point[];
  orb: Strand[];
  anchors: Strand[];
  cocoons: Cocoon[];
}

export interface WebLayout {
  lair: WebLair | null;
  sheets: SilkSheet[];
}

/** Zones envahies (spec §6.3) : le repaire, les salles et les couloirs couverts d'une nappe. */
export interface WebZones {
  lair: number | null;
  rooms: number[];
  corridors: number[];
}

/** Petit côté minimal de l'emprise d'un repaire. */
const LAIR_MIN_SIDE = 6;
/** Chance qu'une salle non reliée au repaire soit envahie, et qu'un couloir n'ayant qu'une extrémité envahie le soit. */
const ROOM_RATE = 0.25;
const CORRIDOR_RATE = 0.5;
/** Orbe : décalage du centre à l'opposé du cartouche, marge du rayon, rayons, tours de spirale, trous. */
const ORB_SHIFT = 0.4;
const ORB_MARGIN = 0.2;
const ORB_SPOKES = 14;
const ORB_RINGS = 9;
const ORB_GAP = 0.07;
/** Fils d'ancrage : de l'angle jusqu'au point situé à 35 % de la distance du centre à l'angle. */
const ANCHOR_REACH = 0.35;
/** Cocons hors du tiers central de l'orbe (disque de rayon 0,6 R, environ un tiers de l'aire). */
const CENTRAL = 0.6;
/** Nappe : ancrages par bord extérieur de case, longueur et flèche des grands fils, essais par ancrage. */
const ANCHORS_PER_EDGE = 2;
const THREAD_LEN: readonly [number, number] = [1.5, 5];
const THREAD_SAG: readonly [number, number] = [0.08, 0.2];
const THREAD_TRIES = 12;
/** Points intérieurs vérifiés sur un fil (huitièmes de sa longueur). */
const SAMPLES = 8;
/** Fils de liaison : essais par case de la zone, longueur. */
const LINKS_PER_CELL = 9;
const LINK_LEN: readonly [number, number] = [0.2, 1.1];
/** Éventails : part des angles convexes, rayon. */
const FAN_RATE = 0.6;
const FAN_RADIUS: readonly [number, number] = [0.9, 1.4];

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const DIAG = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/**
 * Repaire (spec §6.3) : la salle la plus profonde parmi celles dont l'emprise a un petit côté d'au moins
 * `LAIR_MIN_SIDE` cases ; à défaut, la plus grande salle en aire (cases de la forme) ; à égalité, le plus petit id.
 */
export function chooseLair(level: Level): Room | null {
  const side = (r: Room) => { const b = shapeBounds(r.shape); return Math.min(b.w, b.h); };
  // galeries d'un plan symétrique : nappes comme un couloir, jamais repaire (sauf s'il n'y a qu'elles), comme les
  // cages d'escalier et la cour d'un U
  const halls = level.rooms.filter((r) => !r.gallery && !r.court && !r.stairs);
  const rooms = halls.length > 0 ? halls : level.rooms;
  const big = rooms.filter((r) => side(r) >= LAIR_MIN_SIDE);
  const pool = big.length > 0 ? big : rooms;
  const score = (r: Room) => (big.length > 0 ? r.depth : shapeCells(r.shape).length);
  let best: Room | null = null;
  for (const r of pool) if (!best || score(r) > score(best) || (score(r) === score(best) && r.id < best.id)) best = r;
  return best;
}

/** Couloir d'une liaison (couloir, boyau ou galerie) ; les liaisons directes et ouvertes n'en ont pas. */
function corridorOf(via: Level['connections'][number]['via']): number | null {
  return 'corridor' in via ? via.corridor : null;
}

/**
 * Zones envahies (spec §6.3), tirées sur `fork('decor').fork('webs').fork('select')` : les salles reliées au
 * repaire, puis chaque autre salle avec une chance sur quatre (dans l'ordre des salles) ; le couloir d'une
 * liaison si une extrémité est le repaire ou si les deux sont envahies, avec une chance sur deux si une seule
 * l'est (dans l'ordre des liaisons). Ne dépend ni du thème ni des retouches.
 */
export function webZones(level: Level, seed: string): WebZones {
  const lair = chooseLair(level);
  if (!lair) return { lair: null, rooms: [], corridors: [] };
  const rng = new Rng(seed).fork('decor').fork('webs').fork('select');
  const silky = new Set<number>();
  for (const c of level.connections) {
    if (c.a === lair.id) silky.add(c.b);
    if (c.b === lair.id) silky.add(c.a);
  }
  silky.delete(lair.id);
  for (const r of level.rooms) if (r.id !== lair.id && !silky.has(r.id) && rng.chance(ROOM_RATE)) silky.add(r.id);
  const corridors: number[] = [];
  for (const c of level.connections) {
    const id = corridorOf(c.via);
    if (id === null || corridors.includes(id)) continue;
    const ends = [c.a, c.b];
    const n = ends.filter((e) => silky.has(e)).length;
    if (ends.includes(lair.id) || n === 2 || (n === 1 && rng.chance(CORRIDOR_RATE))) corridors.push(id);
  }
  return { lair: lair.id, rooms: level.rooms.map((r) => r.id).filter((id) => silky.has(id)), corridors };
}

/** Point du fil `s` au paramètre `t` (0 à 1). */
export function strandAt(s: Strand, t: number): [number, number] {
  if (s.length === 4) return [s[0]! + (s[2]! - s[0]!) * t, s[1]! + (s[3]! - s[1]!) * t];
  const u = 1 - t;
  return [
    u * u * s[0]! + 2 * u * t * s[2]! + t * t * s[4]!,
    u * u * s[1]! + 2 * u * t * s[3]! + t * t * s[5]!,
  ];
}

/** Le fil reste-t-il dans les cases `cells` (points intérieurs, ses bouts pouvant toucher la paroi) ? */
export function strandInside(s: Strand, cells: ReadonlySet<string>): boolean {
  for (let k = 1; k < SAMPLES; k++) {
    const [x, y] = strandAt(s, k / SAMPLES);
    if (!cells.has(`${Math.floor(x)},${Math.floor(y)}`)) return false;
  }
  return true;
}

interface Corner { x: number; y: number; sx: number; sy: number }

/** Angles convexes des cases `cells` : coin, et direction vers l'intérieur ; `outside` : case hors de la zone. */
function convexCorners(cells: readonly Point[], outside: (x: number, y: number) => boolean): (Corner & { cell: Point })[] {
  const out: (Corner & { cell: Point })[] = [];
  for (const c of cells) {
    for (const [dx, dy] of DIAG) {
      if (!outside(c.x + dx, c.y) || !outside(c.x, c.y + dy)) continue;
      out.push({ cell: c, x: c.x + (dx > 0 ? 1 : 0), y: c.y + (dy > 0 ? 1 : 0), sx: -dx, sy: -dy });
    }
  }
  return out;
}

/** Éventail de toile de rayon `R` dans l'angle `c` : rayons depuis le coin et fils tendus qui fléchissent vers lui. */
function fan(c: Corner, R: number, rng: Rng): Strand[] {
  const n = rng.int(5, 7);
  const angles: number[] = [];
  for (let i = 0; i <= n; i++) angles.push((i / n) * (Math.PI / 2) + (i > 0 && i < n ? (rng.next() - 0.5) * 0.18 : 0));
  const pt = (r: number, t: number) => [c.x + c.sx * r * Math.cos(t), c.y + c.sy * r * Math.sin(t)] as const;
  const out: Strand[] = [];
  const reach = angles.map(() => R * (0.85 + rng.next() * 0.2));
  for (let i = 1; i < n; i++) out.push([c.x, c.y, ...pt(reach[i]!, angles[i]!)]);
  const rings = Math.max(3, Math.round(R * 2.2));
  for (let k = 1; k <= rings; k++) {
    const r0 = (k / (rings + 0.6)) * R;
    for (let i = 1; i <= n; i++) {
      const ra = r0 * (0.96 + rng.next() * 0.08), rb = r0 * (0.96 + rng.next() * 0.08);
      out.push([...pt(ra, angles[i - 1]!), ...pt(r0 * 0.8, (angles[i - 1]! + angles[i]!) / 2), ...pt(rb, angles[i]!)]);
    }
  }
  return out;
}

/** Toile en orbe de centre `(cx, cy)` et de rayon `R` : 14 rayons, 9 tours en arcs qui fléchissent, quelques trous. */
function orb(cx: number, cy: number, R: number, rng: Rng): Strand[] {
  const ang = Array.from({ length: ORB_SPOKES }, (_, i) => (i / ORB_SPOKES) * Math.PI * 2 + (rng.next() - 0.5) * 0.15);
  const out: Strand[] = ang.map((a) => [cx, cy, cx + Math.cos(a) * R, cy + Math.sin(a) * R]);
  for (let k = 1; k <= ORB_RINGS; k++) {
    const r0 = (k / (ORB_RINGS + 0.5)) * R;
    for (let i = 0; i < ORB_SPOKES; i++) {
      if (k > 3 && rng.next() < ORB_GAP) continue;
      const a1 = ang[i]!, a2 = ang[(i + 1) % ORB_SPOKES]! + (i === ORB_SPOKES - 1 ? Math.PI * 2 : 0);
      const r1 = r0 * (0.97 + rng.next() * 0.06), r2 = r0 * (0.97 + rng.next() * 0.06);
      const am = (a1 + a2) / 2;
      out.push([
        cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1,
        cx + Math.cos(am) * r0 * 0.88, cy + Math.sin(am) * r0 * 0.88,
        cx + Math.cos(a2) * r2, cy + Math.sin(a2) * r2,
      ]);
    }
  }
  return out;
}

/**
 * `n` cocons sur des cases distinctes de `cells` acceptées par `ok`, prises dans l'ordre d'un mélange des cases
 * acceptées : il y en a `n` dès qu'assez de cases le permettent.
 */
function cocoons(cells: readonly Point[], n: number, rng: Rng, ok: (c: Point) => boolean): Cocoon[] {
  return rng.shuffle(cells.filter(ok)).slice(0, n).map((c) => ({ x: c.x + 0.5, y: c.y + 0.5, angle: rng.next() * 180 }));
}

/**
 * Nappe sur les cases `cells` (spec §6.3) : grands fils entre deux ancrages des bords extérieurs, entièrement
 * dans la zone ; fils de liaison entre eux ; éventails dans environ 60 % des angles convexes contre la roche
 * (`solid`), pas contre le sol d'une zone voisine ni au bout d'un couloir ; `n` cocons hors de `noCocoon`.
 */
function sheet(
  zone: SilkSheet['zone'], id: number, cells: Point[], wash: Point[], rng: Rng, n: number, noCocoon: ReadonlySet<string>,
  solid: (x: number, y: number) => boolean,
): SilkSheet {
  // fils tendus sur toute la zone, cases partielles comprises : leurs bouts hors du sol, découpés par
  // `decor-clip`, partent du mur courbe des salles rondes et des octogones
  const Z = new Set(wash.map(pointKey));
  // ancrage : point sur un bord extérieur de case et côté de ce bord (indice dans N4)
  const anchors: [number, number, number][] = [];
  for (const c of wash) {
    N4.forEach(([dx, dy], side) => {
      if (Z.has(pointKey({ x: c.x + dx, y: c.y + dy }))) return;
      for (let k = 0; k < ANCHORS_PER_EDGE; k++) {
        const t = 0.15 + rng.next() * 0.7;
        anchors.push(dx !== 0 ? [c.x + (dx > 0 ? 1 : 0), c.y + t, side] : [c.x + t, c.y + (dy > 0 ? 1 : 0), side]);
      }
    });
  }
  const threads: Strand[] = [];
  for (const a of anchors) {
    for (let k = 0; k < THREAD_TRIES; k++) {
      const b = anchors[rng.int(0, anchors.length - 1)]!;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < THREAD_LEN[0] || L > THREAD_LEN[1]) continue;
      // pas de fil entre deux bords tournés du même côté : il longerait le mur et dessinerait un cadre
      // polygonal dans les salles rondes
      if (a[2] === b[2]) continue;
      const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
      const sag = (rng.next() < 0.5 ? -1 : 1) * L * (THREAD_SAG[0] + rng.next() * (THREAD_SAG[1] - THREAD_SAG[0]));
      const s: Strand = [a[0], a[1], (a[0] + b[0]) / 2 + nx * sag, (a[1] + b[1]) / 2 + ny * sag, b[0], b[1]];
      if (!strandInside(s, Z)) continue;
      threads.push(s);
      break;
    }
  }
  const links: Strand[] = [];
  const tries = Math.round(cells.length * LINKS_PER_CELL);
  for (let i = 0; i < tries && threads.length > 1; i++) {
    const q1 = threads[rng.int(0, threads.length - 1)]!, q2 = threads[rng.int(0, threads.length - 1)]!;
    if (q1 === q2) continue;
    const p1 = strandAt(q1, 0.15 + rng.next() * 0.7), p2 = strandAt(q2, 0.15 + rng.next() * 0.7);
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    if (L < LINK_LEN[0] || L > LINK_LEN[1]) continue;
    const mx = (p1[0] + p2[0]) / 2 + (rng.next() - 0.5) * 0.12, my = (p1[1] + p2[1]) / 2 + (rng.next() - 0.5) * 0.12;
    if (!Z.has(`${Math.floor(mx)},${Math.floor(my)}`)) continue;
    links.push([p1[0], p1[1], mx, my, p2[0], p2[1]]);
  }
  const fans: WebFan[] = [];
  for (const c of convexCorners(cells, solid)) {
    if (rng.next() > FAN_RATE) continue;
    fans.push({ cell: c.cell, strands: fan(c, FAN_RADIUS[0] + rng.next() * (FAN_RADIUS[1] - FAN_RADIUS[0]), rng) });
  }
  return { zone, id, cells, wash, threads, links, fans, cocoons: cocoons(cells, n, rng, (c) => !noCocoon.has(pointKey(c))) };
}

/**
 * Toiles d'araignées d'un niveau (spec §6.3) : zones de `webZones`, puis le dessin de chacune sur son sous-flux
 * de `fork('decor').fork('webs')` — `room-<id>` (nappe d'une salle, 1 à 3 cocons hors du cartouche),
 * `corridor-<id>` (nappe d'un couloir, sans cocon) et `lair` (orbe centrée au milieu de l'emprise décalée de
 * 0,4 case à l'opposé du cartouche, de rayon petit côté / 2 − 0,2 ; fils d'ancrage depuis les angles convexes ;
 * 3 à 5 cocons hors du tiers central et du cartouche). Les cases partielles (`partial`) sont exclues des zones.
 */
export function webLayout(level: Level, seed: string, partial: ReadonlySet<string>): WebLayout {
  const zones = webZones(level, seed);
  const webs = new Rng(seed).fork('decor').fork('webs');
  const whole = (cells: readonly Point[]) => cells.filter((c) => !partial.has(pointKey(c)));
  const floor = floorOwners(level);
  const solid = (x: number, y: number) => !floor.has(`${x},${y}`);
  const sheets: SilkSheet[] = [];
  for (const id of zones.rooms) {
    const room = level.rooms.find((r) => r.id === id)!;
    const rng = webs.fork(`room-${id}`);
    sheets.push(sheet('room', id, whole(shapeCells(room.shape)), shapeCells(room.shape), rng, rng.int(1, 3), labelCells(room), solid));
  }
  for (const id of zones.corridors) {
    const corridor = level.corridors.find((c) => c.id === id)!;
    sheets.push(sheet('corridor', id, whole(corridor.cells), [...corridor.cells], webs.fork(`corridor-${id}`), 0, new Set(), solid));
  }
  const room = level.rooms.find((r) => r.id === zones.lair);
  if (!room) return { lair: null, sheets };
  const rng = webs.fork('lair');
  const b = shapeBounds(room.shape);
  const lab = shapeLabelCell(room.shape);
  const cx0 = b.x + b.w / 2, cy0 = b.y + b.h / 2;
  const cx = cx0 + (cx0 > lab.x + 0.5 ? ORB_SHIFT : -ORB_SHIFT), cy = cy0 + (cy0 > lab.y + 0.5 ? ORB_SHIFT : -ORB_SHIFT);
  const R = Math.min(b.w, b.h) / 2 - ORB_MARGIN;
  const cells = whole(shapeCells(room.shape));
  const inRoom = new Set(shapeCells(room.shape).map(pointKey));
  const anchors: Strand[] = convexCorners(cells, (x, y) => !inRoom.has(`${x},${y}`))
    .map((c) => [c.x, c.y, cx + (c.x - cx) * ANCHOR_REACH, cy + (c.y - cy) * ANCHOR_REACH]);
  const orbStrands = orb(cx, cy, R, rng);
  const noCocoon = labelCells(room);
  const lairCocoons = cocoons(cells, rng.int(3, 5), rng,
    (c) => !noCocoon.has(pointKey(c)) && Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) >= R * CENTRAL);
  return { lair: { roomId: room.id, cells: shapeCells(room.shape), orb: orbStrands, anchors, cocoons: lairCocoons }, sheets };
}

/**
 * Toiles d'une page de salle : le repaire seulement si toutes ses cases sont dans `filter` ; pour chaque nappe,
 * ses cases filtrées, les fils qui y restent, les éventails et les cocons de ses cases filtrées. Rien n'est
 * retiré au hasard : une page montre exactement les toiles du plan entier sur ses cases.
 */
export function filterWebs(layout: WebLayout, filter: ReadonlySet<string>): WebLayout {
  const lair = layout.lair && layout.lair.cells.every((c) => filter.has(pointKey(c))) ? layout.lair : null;
  const sheets: SilkSheet[] = [];
  for (const s of layout.sheets) {
    const cells = s.cells.filter((c) => filter.has(pointKey(c)));
    const wash = s.wash.filter((c) => filter.has(pointKey(c)));
    if (wash.length === 0) continue;
    const Z = new Set(wash.map(pointKey));
    sheets.push({
      ...s,
      cells,
      wash,
      threads: s.threads.filter((t) => strandInside(t, Z)),
      links: s.links.filter((t) => strandInside(t, Z)),
      fans: s.fans.filter((w) => Z.has(pointKey(w.cell))),
      cocoons: s.cocoons.filter((c) => Z.has(`${Math.floor(c.x)},${Math.floor(c.y)}`)),
    });
  }
  return { lair, sheets };
}
