import { pointKey, type Point, type Rect, type Side } from '../../core/geometry';
import type { EntrancePosition, GenerationParams } from '../../core/model';
import type { Rng } from '../../core/rng';
import { caveShape } from '../../core/shapes';
import { BigRoomPlanner } from '../big';
import { N4 } from '../constants';
import { FloorMap } from '../floormap';
import { adjacency, bfsDistances } from '../graph';
import { DIRS, SIDES, orientationOf, type Draft, type DraftConnection, type DraftDoor, type DraftRoom } from '../layout';
import { CAVE_RADIUS, caveBlob, fillHoles, largestComponent } from './blob';
import { tunnelCells } from './tunnel';

/**
 * Probabilité de tirer un enfant fusionné, et écart des centres (× somme des rayons). Une fusion se loge plus
 * souvent qu'un enfant à boyau : 0,18 par tirage donne ≈ 22 % d'enfants fusionnés parmi les enfants posés
 * (3b §5.1 ; mesuré sur 200 plans, voir tests/caves.test.ts).
 */
const FUSION_PROBABILITY = 0.18;
const FUSION_SPREAD = [0.55, 0.75] as const;
/** Une grotte fusionnée garde au moins ce nombre de cases propres. */
const MIN_FUSED_CELLS = 10;
/** Longueur visée d'un boyau entre parois (cases) et part des boyaux de 2 cases de large. */
export const TUNNEL_LENGTH = [3, 8] as const;
/** Un boyau plus court n'est qu'un étranglement entre deux grottes : refusé. */
const MIN_TUNNEL_LENGTH = 3;
const WIDE_TUNNEL_PROBABILITY = 0.4;
/** Grotte d'entrée : rayon, et longueur du boyau d'entrée jusqu'au bord (3b §5.4). */
const ENTRANCE_RADIUS = [3, 4.5] as const;
export const ENTRANCE_TAIL = [2, 3] as const;
const CENTER_JITTER = 2;
const TRIES_PER_ROOM = 60;
const TRIES_PER_PARENT = 16;
/** Grandes grottes : parents essayés (du plus profond au moins profond) et essais par parent. */
const BIG_PARENTS = 6;
const BIG_TRIES = 24;
/** Boucles : distance de graphe minimale, écart maximal entre parois (cases), essais par boucle prévue. */
const LOOP_MIN_DISTANCE = 3;
const LOOP_MAX_GAP = 10;
const LOOP_TRIES = 8;
/** Contact toléré entre un boyau et ses salles : à cette distance (Chebyshev) de son bout seulement. */
const MOUTH_REACH = 2;
/** Surface moyenne occupée par une grotte, son boyau et la roche autour (cases), pour la zone de travail. */
const CAVE_FOOTPRINT = 150;

export const EMPTY = -1;
/** Propriétaire d'une case : clé de salle (≥ 0), vide (−1) ou boyau d'indice t (−2 − t). */
export const tunnelOwner = (t: number) => -2 - t;

const between = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * rng.next();
const cheb = (p: Point, q: Point) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));
const dist2 = (p: Point, x: number, y: number) => (p.x + 0.5 - x) ** 2 + (p.y + 0.5 - y) ** 2;

/** Grotte posée : cases, centre et rayon nominal de sa forme de base. */
export interface Cave {
  key: number;
  cells: Point[];
  cx: number;
  cy: number;
  r: number;
}

/** Grille d'occupation des grottes : propriétaire de chaque case et cases réservées (abords du boyau d'entrée). */
export class CaveGrid {
  readonly side: number;
  private readonly owner: Int32Array;
  private readonly reserved: Uint8Array;

  constructor(side: number) {
    this.side = side;
    this.owner = new Int32Array(side * side).fill(EMPTY);
    this.reserved = new Uint8Array(side * side);
  }

  private inside(p: Point): boolean {
    return p.x >= 0 && p.y >= 0 && p.x < this.side && p.y < this.side;
  }

  /** Case de la zone hors marge. */
  interior(p: Point): boolean {
    return p.x >= 1 && p.y >= 1 && p.x <= this.side - 2 && p.y <= this.side - 2;
  }

  ownerAt(p: Point): number {
    return this.inside(p) ? (this.owner[p.y * this.side + p.x] as number) : EMPTY;
  }

  isReserved(p: Point): boolean {
    return this.inside(p) && this.reserved[p.y * this.side + p.x] === 1;
  }

  /** Case utilisable par un nouvel espace : hors marge, vide, non réservée. */
  open(p: Point): boolean {
    return this.interior(p) && !this.isReserved(p) && this.ownerAt(p) === EMPTY;
  }

  /**
   * Des cases peuvent-elles devenir un espace ? Chacune est utilisable et n'a pour 8-voisins que du vide ou
   * des cases du propriétaire `contact` (salle à laquelle l'espace est relié sans paroi).
   */
  canHold(cells: readonly Point[], contact = EMPTY): boolean {
    for (const c of cells) {
      if (!this.open(c)) return false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const o = this.ownerAt({ x: c.x + dx, y: c.y + dy });
          if (o !== EMPTY && o !== contact) return false;
        }
      }
    }
    return true;
  }

  put(cells: readonly Point[], owner: number): void {
    for (const c of cells) this.owner[c.y * this.side + c.x] = owner;
  }

  /** Réserve les cases à moins d'une case (8-voisinage) de `cells` : aucun autre espace n'y viendra. */
  reserveAround(cells: readonly Point[]): void {
    for (const c of cells) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const q = { x: c.x + dx, y: c.y + dy };
          if (this.inside(q) && this.ownerAt(q) === EMPTY) this.reserved[q.y * this.side + q.x] = 1;
        }
      }
    }
  }
}

/**
 * Côté de la zone de travail des grottes : une grotte, son boyau et la roche autour occupent ≈ 150 cases
 * (contre 30 × 3 pour une salle taillée) ; chaque grande grotte ajoute l'aire de son carré englobant, avec
 * la même marge.
 */
export function caveWorkAreaSide(roomCount: number, bigRooms = 0, bigRoomSize: 'large' | 'xlarge' = 'large'): number {
  const bigSide = bigRoomSize === 'large' ? 16 : 22;
  return Math.max(24, Math.round(Math.sqrt(roomCount * CAVE_FOOTPRINT + bigRooms * bigSide * bigSide * 3)));
}

/**
 * Grottes en chapelet (3b §5.1) : croissance depuis la grotte d'entrée ; chaque enfant est relié à son parent
 * par un boyau sinueux, ou naît en chevauchant son parent (≈ 22 %) : deux salles reliées `open`, les cases
 * communes restant au parent. Puis quelques boyaux de boucle entre grottes proches, selon « Taux de boucles ».
 * « Connexion préférée » et « Nombre de couloirs » sont ignorés (§5.5). `carvedRatio` : part de salles
 * taillées du mode Mixte (tâche 5) ; 0 en Grottes.
 */
export function growCaves(rng: Rng, params: GenerationParams, side: number, opts: { carvedRatio: number }): Draft {
  if (opts.carvedRatio !== 0) throw new Error('growCaves: salles taillées non prises en charge');
  const bounds: Rect = { x: 0, y: 0, w: side, h: side };
  const grid = new CaveGrid(side);
  // Grandes grottes : sous-flux créé seulement si elles sont demandées.
  const big = params.bigRooms > 0 ? new BigRoomPlanner(rng.fork('big'), params) : null;
  const entrance = placeEntrance(rng, grid, params.entrance);
  const caves: Cave[] = [entrance.cave];
  const connections: DraftConnection[] = [];
  const degree: number[] = [0];
  const exhausted: boolean[] = [false];
  const depth: number[] = [0];
  const bigKeys: number[] = [];
  let tunnels = 0;
  let budget = params.roomCount * TRIES_PER_ROOM;

  const commit = (parent: Cave, child: Omit<Cave, 'key'>, tunnel: Point[] | null): number => {
    const key = caves.length;
    caves.push({ key, ...child });
    grid.put(child.cells, key);
    degree[parent.key] = (degree[parent.key] ?? 0) + 1;
    degree[key] = 1;
    exhausted[key] = false;
    depth[key] = (depth[parent.key] ?? 0) + 1;
    if (tunnel) {
      grid.put(tunnel, tunnelOwner(tunnels++));
      connections.push({ a: parent.key, b: key, kind: 'tunnel', doors: [], corridor: tunnel, corridorStyle: 'cave', isLoop: false });
    } else {
      connections.push({ a: parent.key, b: key, kind: 'open', doors: [], isLoop: false });
    }
    return key;
  };

  const placeBig = (planner: BigRoomPlanner): boolean => {
    const brng = planner.stream;
    let candidates = caves.filter((c) => !exhausted[c.key]);
    for (let n = 0; n < BIG_PARENTS && candidates.length > 0; n++) {
      const parent = planner.pickParent(candidates.map(asDraftRoom), (k) => depth[k] ?? 0);
      const p = caves[parent.key] as Cave;
      for (let i = 0; i < BIG_TRIES; i++) {
        const placed = tryTunnelChild(brng, grid, p, planner.caveRadius(), planner.caveMinCells);
        if (!placed) continue;
        bigKeys.push(commit(p, placed.child, placed.tunnel));
        planner.accept();
        return true;
      }
      candidates = candidates.filter((c) => c.key !== parent.key);
    }
    return false;
  };

  while (caves.length < params.roomCount && budget > 0) {
    if (big && big.wantsBig(caves.length) && placeBig(big)) continue;
    // Comme la croissance des salles taillées : les grottes peu reliées sont favorisées.
    const weights = caves.map((c) => (exhausted[c.key] ? 0 : 1 / (1 + (degree[c.key] ?? 0))));
    if (!weights.some((w) => w > 0)) break;
    const parent = rng.weighted(caves, weights);
    // Genre de l'enfant tiré une fois (une fusion se loge plus facilement qu'un boyau : la tirer à chaque
    // essai la rendrait bien plus fréquente que 22 %). Une fusion ratée n'épuise pas le parent.
    const fused = rng.chance(FUSION_PROBABILITY);
    let placed = false;
    for (let i = 0; i < TRIES_PER_PARENT && budget > 0 && !placed; i++) {
      budget--;
      const radius = between(rng, CAVE_RADIUS[0], CAVE_RADIUS[1]);
      if (fused) {
        const child = tryFusedChild(rng, grid, parent, radius);
        if (child) {
          commit(parent, child, null);
          placed = true;
        }
      } else {
        const result = tryTunnelChild(rng, grid, parent, radius, 1);
        if (result) {
          commit(parent, result.child, result.tunnel);
          placed = true;
        }
      }
    }
    if (!placed && !fused) exhausted[parent.key] = true;
  }

  // Boucles : sur leur propre sous-flux (le taux de boucles ne change pas la croissance).
  const planned = Math.round(params.loopRate * params.roomCount);
  // Les grandes grottes restent en fin de parcours : aucune boucle ne les raccourcit.
  addCaveLoops(rng.fork('loops'), grid, caves.filter((c) => !bigKeys.includes(c.key)), caves.length, connections, planned, () => tunnelOwner(tunnels++));

  const map = new FloorMap(bounds);
  for (const c of caves) map.place(c.cells, []);
  for (const c of connections) if (c.corridor) map.place(c.corridor, []);
  map.place([], [entrance.door.at]);
  const rooms: DraftRoom[] = caves.map((c) => ({ key: c.key, shape: caveShape(c.cells), isEntrance: c.key === 0 }));
  const draft: Draft = { bounds, map, rooms, connections, entranceDoor: entrance.door };
  if (big) draft.bigRooms = bigKeys;
  return draft;
}

function asDraftRoom(c: Cave): DraftRoom {
  return { key: c.key, shape: caveShape(c.cells), isEntrance: c.key === 0 };
}

/** Projection sur la direction sortante d'un côté (plus grand = plus près de ce bord). */
export const depthToward = (p: Point, side: Side): number => p.x * DIRS[side].x + p.y * DIRS[side].y;

/**
 * Grotte d'entrée (3b §5.4) placée selon « Entrée », avec un court boyau d'une case de large (2–3 cases,
 * compté dans ses cases) qui sort jusqu'au bord ; la porte extérieure ferme ce boyau, sur la marge. Au centre,
 * le boyau sort de la grotte vers un côté tiré et la porte le ferme dans la roche. Les abords du boyau et de
 * la porte sont réservés : aucun autre espace ne les touche, la porte bouche donc tout le passage.
 */
function placeEntrance(rng: Rng, grid: CaveGrid, entrance: EntrancePosition): { cave: Cave; door: DraftDoor } {
  const n = grid.side;
  const radius = between(rng, ENTRANCE_RADIUS[0], ENTRANCE_RADIUS[1]);
  const tail = rng.int(ENTRANCE_TAIL[0], ENTRANCE_TAIL[1]);
  const center = entrance === 'center';
  const side: Side = center || entrance === 'edge-any' ? rng.pick(SIDES) : (({ 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' } as const)[entrance]);
  const half = n / 2;
  // Au bord, la position le long du bord est tirée (axe x pour n/s, axe y pour e/w) ; l'autre axe est recalé.
  const along = 1 + between(rng, radius * 1.6, n - 2 - radius * 1.6);
  const vertical = side === 'n' || side === 's';
  const cx = center ? half + rng.int(-CENTER_JITTER, CENTER_JITTER) : vertical ? along : half;
  const cy = center ? half + rng.int(-CENTER_JITTER, CENTER_JITTER) : vertical ? half : along;
  const shape = caveBlob(rng, cx, cy, radius);
  const cells = shape.kind === 'cave' ? shape.cells : [];
  // Recalage : dans la zone, et au bord, la grotte s'arrête à `tail` cases de la ligne intérieure.
  const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
  let dx = Math.max(0, 1 - Math.min(...xs)) - Math.max(0, Math.max(...xs) - (n - 2));
  let dy = Math.max(0, 1 - Math.min(...ys)) - Math.max(0, Math.max(...ys) - (n - 2));
  if (!center) {
    const inner = side === 'n' || side === 'w' ? -1 : n - 2;
    const extreme = Math.max(...cells.map((c) => depthToward(c, side)));
    const shift = inner - tail - extreme; // le long de la direction sortante
    if (vertical) dy = shift * DIRS[side].y;
    else dx = shift * DIRS[side].x;
  }
  const body = cells.map((c) => ({ x: c.x + dx, y: c.y + dy }));
  const top = Math.max(...body.map((c) => depthToward(c, side)));
  const ends = body.filter((c) => depthToward(c, side) === top);
  const start = rng.pick(ends);
  const d = DIRS[side];
  const tailCells: Point[] = [];
  for (let i = 1; i <= tail; i++) tailCells.push({ x: start.x + d.x * i, y: start.y + d.y * i });
  const at = { x: start.x + d.x * (tail + 1), y: start.y + d.y * (tail + 1) };
  const all = [...body, ...tailCells];
  grid.put(all, 0);
  grid.reserveAround([...tailCells, at]);
  const cave: Cave = { key: 0, cells: all, cx: cx + dx, cy: cy + dy, r: radius };
  return { cave, door: { at, orientation: orientationOf(d), outside: true } };
}

/** Cases vides 4-voisines de `cells`, utilisables par un nouvel espace. */
function rim(grid: CaveGrid, cells: readonly Point[]): Point[] {
  const own = new Set(cells.map(pointKey));
  const seen = new Set<string>();
  const out: Point[] = [];
  for (const c of cells) {
    for (const n of N4) {
      const q = { x: c.x + n.x, y: c.y + n.y };
      const k = pointKey(q);
      if (own.has(k) || seen.has(k)) continue;
      seen.add(k);
      if (grid.open(q)) out.push(q);
    }
  }
  return out;
}

/** Case de `cells` la plus proche du point (x, y) (égalité : la première). */
function nearest(cells: readonly Point[], x: number, y: number): Point | null {
  let best: Point | null = null, bestD = Infinity;
  for (const c of cells) {
    const d = dist2(c, x, y);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

/**
 * Boyau entre deux salles `a` et `b` : de la case vide bordant `a` la plus proche de `toward` vers la case
 * vide bordant `b` la plus proche. Le boyau ne touche que ses deux salles, et seulement près de ses bouts.
 * `bPending` : `b` n'est pas encore posée sur la grille (enfant en cours de placement).
 */
export function connect(
  rng: Rng,
  grid: CaveGrid,
  a: { key: number; cells: readonly Point[] },
  b: { key: number; cells: readonly Point[] },
  toward: { x: number; y: number },
  bPending: boolean,
): Point[] | null {
  const from = nearest(rim(grid, a.cells), toward.x, toward.y);
  if (!from) return null;
  const bSet = new Set(b.cells.map(pointKey));
  const to = nearest(rim(grid, b.cells), from.x + 0.5, from.y + 0.5);
  if (!to) return null;
  const isB = (q: Point) => (bPending ? bSet.has(pointKey(q)) : grid.ownerAt(q) === b.key);
  const blocked = (p: Point): boolean => {
    if (!grid.open(p) || isB(p)) return true;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const q = { x: p.x + dx, y: p.y + dy };
        if (isB(q)) {
          if (cheb(p, to) > MOUTH_REACH) return true;
          continue;
        }
        const o = grid.ownerAt(q);
        if (o === EMPTY) continue;
        if (o === a.key && cheb(p, from) <= MOUTH_REACH) continue;
        return true;
      }
    }
    return false;
  };
  const width = rng.chance(WIDE_TUNNEL_PROBABILITY) ? 2 : 1;
  const tunnel = tunnelCells(rng, from, to, width, blocked);
  if (!tunnel) return null;
  const isA = (q: Point) => grid.ownerAt(q) === a.key;
  if (span(tunnel, isA, isB) < MIN_TUNNEL_LENGTH) return null;
  // Pas de pilier d'une case enfermé entre le boyau et ses salles (il « sentirait la grille »).
  const own = new Set(tunnel.map(pointKey));
  const floor = (q: Point) => own.has(pointKey(q)) || isB(q) || grid.ownerAt(q) !== EMPTY;
  for (const c of tunnel) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const q = { x: c.x + dx, y: c.y + dy };
        if (!floor(q) && N4.every((n) => floor({ x: q.x + n.x, y: q.y + n.y }))) return null;
      }
    }
  }
  return tunnel;
}

/** Rejet rapide (avant de tirer la forme) : le centre et quatre points à mi-rayon doivent être libres. */
export function roomFor(grid: CaveGrid, cx: number, cy: number, radius: number): boolean {
  const h = radius / 2;
  return [[0, 0], [h, 0], [-h, 0], [0, h], [0, -h]].every(([dx, dy]) =>
    grid.canHold([{ x: Math.floor(cx + (dx as number)), y: Math.floor(cy + (dy as number)) }]));
}

/**
 * Longueur d'un boyau : nombre de cases du plus court chemin, dans le boyau, d'une case 4-voisine de sa
 * salle `a` à une case 4-voisine de sa salle `b` (un boyau de largeur 2 ne doit pas offrir de raccourci).
 */
function span(tunnel: readonly Point[], isA: (q: Point) => boolean, isB: (q: Point) => boolean): number {
  const near = (c: Point, is: (q: Point) => boolean) => N4.some((n) => is({ x: c.x + n.x, y: c.y + n.y }));
  const set = new Set(tunnel.map(pointKey));
  const dist = new Map<string, number>();
  const queue = tunnel.filter((c) => near(c, isA));
  for (const c of queue) dist.set(pointKey(c), 1);
  for (let h = 0; h < queue.length; h++) {
    const c = queue[h] as Point;
    if (near(c, isB)) return dist.get(pointKey(c)) as number;
    for (const n of N4) {
      const q = { x: c.x + n.x, y: c.y + n.y };
      const k = pointKey(q);
      if (set.has(k) && !dist.has(k)) {
        dist.set(k, (dist.get(pointKey(c)) as number) + 1);
        queue.push(q);
      }
    }
  }
  return 0;
}

/** Enfant relié par un boyau : grotte au-delà de la paroi du parent, à 3–8 cases, dans une direction tirée. */
function tryTunnelChild(
  rng: Rng,
  grid: CaveGrid,
  parent: Cave,
  radius: number,
  minCells: number,
): { child: Omit<Cave, 'key'>; tunnel: Point[] } | null {
  const angle = between(rng, 0, 2 * Math.PI);
  const gap = rng.int(TUNNEL_LENGTH[0], TUNNEL_LENGTH[1]);
  const reach = parent.r + radius + gap;
  const cx = parent.cx + Math.cos(angle) * reach, cy = parent.cy + Math.sin(angle) * reach;
  if (!roomFor(grid, cx, cy, radius)) return null;
  const shape = caveBlob(rng, cx, cy, radius);
  if (shape.kind !== 'cave' || shape.cells.length < minCells || !grid.canHold(shape.cells)) return null;
  const tunnel = connect(rng, grid, parent, { key: -1, cells: shape.cells }, { x: cx, y: cy }, true);
  if (!tunnel) return null;
  return { child: { cells: shape.cells, cx, cy, r: radius }, tunnel };
}

/**
 * Enfant fusionné : grotte qui chevauche son parent (centres à 0,55–0,75 × somme des rayons). Les cases
 * communes restent au parent ; l'enfant garde sa plus grande partie d'un seul tenant, plus les poches de
 * roche que les deux grottes enferment. Il ne touche que son parent.
 */
function tryFusedChild(rng: Rng, grid: CaveGrid, parent: Cave, radius: number): Omit<Cave, 'key'> | null {
  const angle = between(rng, 0, 2 * Math.PI);
  const reach = (parent.r + radius) * between(rng, FUSION_SPREAD[0], FUSION_SPREAD[1]);
  const cx = parent.cx + Math.cos(angle) * reach, cy = parent.cy + Math.sin(angle) * reach;
  const shape = caveBlob(rng, cx, cy, radius);
  if (shape.kind !== 'cave') return null;
  const own = new Set(parent.cells.map(pointKey));
  const part = largestComponent(shape.cells.filter((c) => !own.has(pointKey(c))));
  const cells = fillHoles([...parent.cells, ...part]).filter((c) => !own.has(pointKey(c)));
  if (part.length < MIN_FUSED_CELLS || !grid.canHold(cells, parent.key)) return null;
  if (!cells.some((c) => N4.some((n) => own.has(pointKey({ x: c.x + n.x, y: c.y + n.y }))))) return null;
  return { cells, cx, cy, r: radius };
}

/**
 * Boucles (3b §5.1) : boyaux entre grottes proches (parois à ≤ 10 cases) que le graphe sépare d'au moins
 * 3 liaisons, tirées en favorisant les plus éloignées dans le graphe. `caves` : grottes candidates ;
 * `total` : nombre de salles du plan ; `pairOk` : paires admises (toutes par défaut).
 */
export function addCaveLoops(
  rng: Rng,
  grid: CaveGrid,
  caves: readonly Cave[],
  total: number,
  connections: DraftConnection[],
  planned: number,
  nextOwner: () => number,
  pairOk: (a: Cave, b: Cave) => boolean = () => true,
): void {
  if (planned <= 0) return;
  const boxes = new Map(caves.map((c) => [c.key, boxOf(c.cells)]));
  const tried = new Set<string>();
  let placed = 0;
  // Paires proches dans l'espace : calculées une fois (les grottes ne bougent plus).
  const near: [Cave, Cave][] = [];
  for (const a of caves) {
    for (const b of caves) {
      if (b.key > a.key && pairOk(a, b) && boxGap(boxes.get(a.key) as Rect, boxes.get(b.key) as Rect) <= LOOP_MAX_GAP) near.push([a, b]);
    }
  }
  let attempts = planned * LOOP_TRIES;
  while (placed < planned && attempts > 0) {
    // Distances de graphe recalculées après chaque boucle posée.
    const adj = adjacency(total, connections);
    const dist = new Map<number, number[]>();
    const pairs: [Cave, Cave][] = [];
    const weights: number[] = [];
    for (const [a, b] of near) {
      if (tried.has(`${a.key}-${b.key}`)) continue;
      if (!dist.has(a.key)) dist.set(a.key, bfsDistances(adj, a.key));
      const d = (dist.get(a.key) as number[])[b.key] as number;
      if (d < LOOP_MIN_DISTANCE) continue;
      pairs.push([a, b]);
      weights.push(d - (LOOP_MIN_DISTANCE - 1));
    }
    let done = false;
    while (!done && pairs.length > 0 && attempts > 0) {
      attempts--;
      const pick = rng.weighted(pairs.map((_, i) => i), weights);
      const [a, b] = pairs[pick] as [Cave, Cave];
      pairs.splice(pick, 1);
      weights.splice(pick, 1);
      tried.add(`${a.key}-${b.key}`);
      const target = nearest(b.cells, a.cx, a.cy) as Point;
      const tunnel = connect(rng, grid, a, b, { x: target.x + 0.5, y: target.y + 0.5 }, false);
      if (!tunnel || tunnel.length > LOOP_MAX_GAP * 2) continue;
      grid.put(tunnel, nextOwner());
      connections.push({ a: a.key, b: b.key, kind: 'tunnel', doors: [], corridor: tunnel, corridorStyle: 'cave', isLoop: true });
      placed++;
      done = true;
    }
    if (!done) return;
  }
}

function boxOf(cells: readonly Point[]): Rect {
  const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 };
}

/** Écart (cases de roche) entre deux rectangles englobants, au plus court selon x ou y. */
function boxGap(a: Rect, b: Rect): number {
  const gx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
  const gy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  return Math.max(gx, gy);
}
