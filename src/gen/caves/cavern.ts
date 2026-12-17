import { pointKey, rectCells, type Point, type Rect, type Side } from '../../core/geometry';
import type { GenerationParams } from '../../core/model';
import type { Rng } from '../../core/rng';
import { caveShape } from '../../core/shapes';
import { BigRoomPlanner } from '../big';
import { N4 } from '../constants';
import { FloorMap } from '../floormap';
import { DIRS, SIDES, orientationOf, type Draft, type DraftConnection, type DraftDoor, type DraftRoom, type Plant } from '../layout';
import { CAVE_RADIUS, caveBlob } from './blob';
import {
  CaveGrid, EMPTY, ENTRANCE_TAIL, TUNNEL_LENGTH, addCaveLoops, connect, coversCells, depthToward, roomFor, tunnelOwner, type Cave,
} from './chain';
import { keyPoint, repairDiagonalContacts, splitZones, zoneContacts } from './zones';

/** Automate cellulaire à la demi-case (3b §5.2) : remplissage initial, itérations, seuil « roche » sur 9. */
const ROCK_FILL = 0.46;
const ITERATIONS = 6;
const ROCK_RULE = 5;
/** Une case est du sol si au moins ce nombre de ses 4 demi-cases l'est. */
const HALF_CELLS_FOR_FLOOR = 2;
/** Bord des cercles : harmoniques (ordre, amplitude relative au rayon). */
const CIRCLE_HARMONICS: readonly (readonly [number, number])[] = [[3, 0.1], [5, 0.06]];
/** Cercles de la caverne : rayon (cases) et écart à un cercle précédent (× somme des rayons). */
const CIRCLE_RADIUS = [6, 12] as const;
const CIRCLE_SPREAD = [0.5, 0.7] as const;
/**
 * Aire de l'union des cercles par zone visée (cases). Mesuré : l'automate garde ≈ 60 % de l'union en sol, et
 * une zone (graines espacées de 9 cases) couvre ≈ 80 cases de sol ; 150 laisse une marge. Le nombre de cercles
 * en découle (≈ 10 pour 15 zones, les cercles se chevauchant beaucoup) ; au plus 120 cercles.
 */
const AREA_PER_ZONE = 150;
const MAX_CIRCLES = 120;
const ZONE_SPACING = 9;
const CAVERN_TRIES = 8;
/** Grottes isolées (3b §5.2) : au plus 6, une par tranche de 5 salles. */
const ISOLATED_MAX = 6;
const ISOLATED_PER = 5;
const ISOLATED_TRIES = 120;
/** Grandes grottes : zones essayées (de la plus profonde à la moins profonde) et essais par zone. */
const BIG_PARENTS = 6;
const BIG_TRIES = 30;
/** Rayon de recherche de la roche extérieure, pour estimer la direction sortante d'une case du bord. */
const OUTWARD_REACH = 3;

const between = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * rng.next();

/** Répartition du « Nombre de salles » (prioritaire) : zones de la caverne, grottes isolées, grandes grottes. */
export function cavernCounts(roomCount: number, bigRooms: number): { zones: number; isolated: number; big: number } {
  const big = Math.min(bigRooms, roomCount - 1);
  const isolated = Math.min(ISOLATED_MAX, Math.floor(roomCount / ISOLATED_PER), roomCount - 1 - big);
  return { zones: roomCount - isolated - big, isolated, big };
}

/**
 * Sol d'une caverne (3b §5.2) : union des cercles au bord déformé (deux harmoniques tirées par cercle), creusée
 * par un automate cellulaire à la demi-case (46 % de roche au départ, 6 itérations, roche si ≥ 5 voisines sur 9,
 * roche forcée hors de l'union) ; seule la plus grande composante de vide est gardée. Ramené en cases (sol si
 * ≥ 2 demi-cases sur 4), sans pincement diagonal (deux cases de sol qui ne se touchent que par un coin : une
 * des deux cases du coin devient du sol) ni case de roche isolée (ses 4 voisines dans le sol) ; plus grande
 * composante 4-connexe. Les piliers plus gros restent. Renvoie les clés `pointKey` des cases de sol.
 * `keep` (multi-niveaux) : cases toujours du sol (zones d'escalier et chemins qui les relient).
 */
export function cellularCavern(rng: Rng, circles: readonly { x: number; y: number; r: number }[], keep: readonly Point[] = []): Set<string> {
  const phases = circles.map(() => CIRCLE_HARMONICS.map(() => between(rng, 0, 2 * Math.PI)));
  const reach = (c: { r: number }) => c.r * 1.2 + 1;
  const x0 = Math.floor(Math.min(...circles.map((c) => c.x - reach(c)), ...keep.map((c) => c.x - 2)));
  const y0 = Math.floor(Math.min(...circles.map((c) => c.y - reach(c)), ...keep.map((c) => c.y - 2)));
  const W = Math.ceil(Math.max(...circles.map((c) => c.x + reach(c)), ...keep.map((c) => c.x + 3))) - x0;
  const H = Math.ceil(Math.max(...circles.map((c) => c.y + reach(c)), ...keep.map((c) => c.y + 3))) - y0;
  const gw = W * 2, gh = H * 2;
  // 1 : roche. Hors de l'union des cercles déformés (et sur le bord de la grille) : roche forcée.
  const forced = new Uint8Array(gw * gh).fill(1);
  circles.forEach((c, i) => {
    const ph = phases[i] as number[];
    const lo = (v: number) => Math.max(2, Math.floor(2 * v)), hi = (v: number, n: number) => Math.min(n - 3, Math.ceil(2 * v));
    for (let y = lo(c.y - reach(c) - y0); y <= hi(c.y + reach(c) - y0, gh); y++) {
      for (let x = lo(c.x - reach(c) - x0); x <= hi(c.x + reach(c) - x0, gw); x++) {
        const dx = x0 + (x + 0.5) / 2 - c.x, dy = y0 + (y + 0.5) / 2 - c.y;
        const th = Math.atan2(dy, dx);
        let k = 1;
        for (let j = 0; j < CIRCLE_HARMONICS.length; j++) {
          const [order, amp] = CIRCLE_HARMONICS[j] as readonly [number, number];
          k += amp * Math.sin(order * th + (ph[j] as number));
        }
        if (dx * dx + dy * dy < (c.r * k) ** 2) forced[y * gw + x] = 0;
      }
    }
  });
  // Cases gardées : leurs demi-cases restent du sol.
  const fixed = new Uint8Array(keep.length > 0 ? gw * gh : 0);
  for (const c of keep) {
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const i = (2 * (c.y - y0) + dy) * gw + 2 * (c.x - x0) + dx;
      forced[i] = 0;
      fixed[i] = 1;
    }
  }
  let g = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) g[i] = forced[i] ? 1 : rng.chance(ROCK_FILL) ? 1 : 0;
  for (let i = 0; i < fixed.length; i++) if (fixed[i]) g[i] = 0;
  for (let it = 0; it < ITERATIONS; it++) {
    const next = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        if (forced[i]) { next[i] = 1; continue; }
        if (fixed[i]) continue;
        let rock = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            rock += xx < 0 || yy < 0 || xx >= gw || yy >= gh ? 1 : (g[yy * gw + xx] as number);
          }
        }
        next[i] = rock >= ROCK_RULE ? 1 : 0;
      }
    }
    g = next;
  }
  // Plus grande composante 4-connexe de vide (égalité : la première trouvée).
  const comp = new Int32Array(gw * gh).fill(-1);
  let best = -1, bestSize = 0;
  for (let i = 0, id = 0; i < gw * gh; i++) {
    if (g[i] || (comp[i] as number) >= 0) continue;
    const stack = [i];
    comp[i] = id;
    let size = 0;
    while (stack.length > 0) {
      const k = stack.pop() as number;
      size++;
      const x = k % gw, y = (k - x) / gw;
      for (const n of N4) {
        const xx = x + n.x, yy = y + n.y;
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
        const kk = yy * gw + xx;
        if (!g[kk] && (comp[kk] as number) < 0) { comp[kk] = id; stack.push(kk); }
      }
    }
    if (size > bestSize) { bestSize = size; best = id; }
    id++;
  }
  // En cases ; grille de cases élargie d'une case de roche.
  const cw = W + 2, ch = H + 2;
  const cell = new Uint8Array(cw * ch); // 1 : sol
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) if (comp[(2 * y + dy) * gw + 2 * x + dx] === best) n++;
      if (n >= HALF_CELLS_FOR_FLOOR) cell[(y + 1) * cw + x + 1] = 1;
    }
  }
  smoothCells(cell, cw, ch);
  const floor = new Set<string>();
  const cells: Point[] = [];
  for (let y = 1; y < ch - 1; y++) for (let x = 1; x < cw - 1; x++) if (cell[y * cw + x]) cells.push({ x: x - 1 + x0, y: y - 1 + y0 });
  for (const c of largestCells(cells)) floor.add(pointKey(c));
  return floor;
}

/** Retire pincements diagonaux et cases de roche isolées (en ajoutant du sol), jusqu'à stabilité. */
function smoothCells(cell: Uint8Array, w: number, h: number): void {
  for (let changed = true; changed; ) {
    changed = false;
    for (let y = 1; y < h - 2; y++) {
      for (let x = 1; x < w - 2; x++) {
        const i = y * w + x;
        const a = cell[i], b = cell[i + 1], c = cell[i + w], d = cell[i + w + 1];
        if (a && d && !b && !c) { cell[i + 1] = 1; changed = true; }
        else if (b && c && !a && !d) { cell[i] = 1; changed = true; }
      }
    }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!cell[i] && cell[i - 1] && cell[i + 1] && cell[i - w] && cell[i + w]) { cell[i] = 1; changed = true; }
      }
    }
  }
}

/** Plus grande composante 4-connexe d'un ensemble de cases. */
function largestCells(cells: readonly Point[]): Point[] {
  const set = new Set(cells.map(pointKey));
  const seen = new Set<string>();
  let best: Point[] = [];
  for (const c of cells) {
    if (seen.has(pointKey(c))) continue;
    seen.add(pointKey(c));
    const part = [c];
    for (let h = 0; h < part.length; h++) {
      for (const n of N4) {
        const q = { x: (part[h] as Point).x + n.x, y: (part[h] as Point).y + n.y };
        const k = pointKey(q);
        if (set.has(k) && !seen.has(k)) { seen.add(k); part.push(q); }
      }
    }
    if (part.length > best.length) best = part;
  }
  return best;
}

/**
 * Cercles de la caverne (3b §5.2) : le premier en (0, 0), chacun des suivants centré à 0,5–0,7 × somme des
 * rayons d'un cercle précédent tiré ; un cercle trop proche d'un autre (centres à moins de 0,6 × le plus grand
 * rayon) est écarté. On ajoute des cercles jusqu'à ce que leur union couvre `area` cases. Rayon 6–12 cases,
 * plafonné au rayon du disque d'aire `area` pour les petites cavernes.
 */
function makeCircles(rng: Rng, area: number): { x: number; y: number; r: number }[] {
  const hi = Math.max(CIRCLE_RADIUS[0], Math.min(CIRCLE_RADIUS[1], Math.sqrt(area / Math.PI)));
  const radius = () => between(rng, CIRCLE_RADIUS[0], hi);
  const covered = new Set<string>();
  const cover = (c: { x: number; y: number; r: number }) => {
    for (let y = Math.floor(c.y - c.r); y <= Math.ceil(c.y + c.r); y++) {
      for (let x = Math.floor(c.x - c.r); x <= Math.ceil(c.x + c.r); x++) {
        if ((x + 0.5 - c.x) ** 2 + (y + 0.5 - c.y) ** 2 < c.r * c.r) covered.add(pointKey({ x, y }));
      }
    }
  };
  const first = { x: 0, y: 0, r: radius() };
  const circles = [first];
  cover(first);
  for (let tries = MAX_CIRCLES * 30; covered.size < area && circles.length < MAX_CIRCLES && tries > 0; tries--) {
    const p = rng.pick(circles);
    const r = radius(), a = between(rng, 0, 2 * Math.PI), d = (p.r + r) * between(rng, CIRCLE_SPREAD[0], CIRCLE_SPREAD[1]);
    const c = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, r };
    if (circles.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < Math.max(o.r, c.r) * 0.6)) continue;
    circles.push(c);
    cover(c);
  }
  return circles;
}

/**
 * Caverne découpée en au plus `target` zones (graines espacées de 9 cases). L'aire de l'union des cercles part
 * de `target` × 150 cases et grandit tant que la caverne offre moins de zones que voulu ; on garde la meilleure.
 */
function buildCavern(rng: Rng, target: number): Point[][] {
  let best: Point[][] | null = null;
  let area = target * AREA_PER_ZONE;
  for (let k = 0; k < CAVERN_TRIES; k++) {
    const floor = cellularCavern(rng, makeCircles(rng, area));
    const zones = splitZones(floor, ZONE_SPACING, target);
    if (!repairDiagonalContacts(zones)) continue;
    if (!best || zones.length > best.length) best = zones;
    if (zones.length >= target) break;
    area *= Math.max(1.1, target / zones.length);
  }
  // Repli (contacts jamais réparés) : une seule zone, la dernière caverne entière.
  return best ?? [[...cellularCavern(rng, makeCircles(rng, area))].map(keyPoint)];
}

/**
 * Caverne ouverte (3b §5.2) : caverne découpée en zones numérotées reliées `open`, plus des grottes isolées
 * (et les grandes grottes demandées, §5.7) hors de la caverne, chacune reliée par un boyau qui part de la
 * paroi d'une zone (il touche le sol de la caverne, dans cette seule zone). La zone d'entrée est placée selon
 * « Entrée » (§5.4), avec un court boyau d'entrée jusqu'au bord. Boucles : boyaux supplémentaires depuis les
 * grottes isolées, selon « Taux de boucles ». La zone de travail est recadrée sur le plan (marge d'une case) ;
 * `side` en fixe la taille minimale avant recadrage.
 */
export function growCavern(rng: Rng, params: GenerationParams, side: number): Draft {
  const counts = cavernCounts(params.roomCount, params.bigRooms);
  // Grandes grottes : sous-flux créé seulement si elles sont demandées.
  const big = params.bigRooms > 0 ? new BigRoomPlanner(rng.fork('big'), params) : null;
  const raw = buildCavern(rng, counts.zones);

  // Zone de travail provisoire : la caverne, plus de quoi loger grottes isolées et grandes grottes autour.
  const all = raw.flat();
  const xs = all.map((c) => c.x), ys = all.map((c) => c.y);
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
  const pad = big ? 40 : 28;
  const G = Math.max(side, Math.max(box.w, box.h) + 2 * pad);
  const grid = new CaveGrid(G);
  const entry = placeCavernEntrance(rng, raw, box, G, params.entrance);
  return populateCavern(rng, params, counts, big, grid, entry, params.entrance === 'center' ? Math.floor(G / 2) : null);
}

/** Zones de la caverne dans la zone de travail, zone d'entrée, boyau d'entrée (compté dans sa zone) et porte. */
interface CavernEntry { zones: Point[][]; zone: number; tail: Point[]; door: DraftDoor }

/**
 * Caverne ouverte (multi-niveaux §5.4) dans une zone de travail w×h autour de zones imposées : chaque zone est
 * gardée dans le sol d'une zone de la caverne (cercles centrés sur les zones, reliées par des chemins de sol).
 * Hors du rez-de-chaussée, la zone de la caverne qui couvre l'arrivée est l'entrée ; sinon le boyau d'entrée
 * va de la caverne au bord demandé (au centre : comme d'habitude, sans déplacer la caverne). Pas de recadrage.
 * Null si les zones ne tiennent pas dans des zones distinctes de la caverne ou si l'entrée ne se pose pas.
 */
export function growCavernAround(rng: Rng, params: GenerationParams, w: number, h: number, plant: Plant): Draft | null {
  const counts = cavernCounts(params.roomCount, params.bigRooms);
  const big = params.bigRooms > 0 ? new BigRoomPlanner(rng.fork('big'), params) : null;
  const zones = anchoredCavern(rng, Math.max(counts.zones, plant.zones.length), w, h, plant.zones);
  if (!zones) return null;
  const entry: CavernEntry | null = plant.arrival
    ? { zones, zone: 0, tail: [], door: { at: { x: plant.zones[0]?.x ?? 0, y: plant.zones[0]?.y ?? 0 }, orientation: 'h' } }
    : cavernEntranceIn(rng, zones, w, h, params.entrance);
  if (!entry) return null;
  return populateCavern(rng, params, counts, big, new CaveGrid(w, h), entry, false);
}

/**
 * Suite commune : salles (zone d'entrée en clé 0), liaisons ouvertes, grottes isolées, grandes grottes, boucles,
 * puis recadrage (`crop` : case centrale à garder pour l'entrée au centre, null sinon ; false : pas de recadrage).
 */
function populateCavern(
  rng: Rng,
  params: GenerationParams,
  counts: { zones: number; isolated: number; big: number },
  big: BigRoomPlanner | null,
  grid: CaveGrid,
  entry: CavernEntry,
  crop: number | null | false,
): Draft {
  const { w: GW, h: GH } = grid;
  // Zone d'entrée : clé 0, avec le boyau d'entrée ; les autres zones à la suite.
  const order = [entry.zone, ...entry.zones.map((_, i) => i).filter((i) => i !== entry.zone)];
  const caves: Cave[] = order.map((i, key) => {
    const cells = (entry.zones[i] as Point[]).slice();
    const cx = cells.reduce((t, c) => t + c.x + 0.5, 0) / cells.length;
    const cy = cells.reduce((t, c) => t + c.y + 0.5, 0) / cells.length;
    if (key === 0) cells.push(...entry.tail);
    return { key, cells, cx, cy, r: Math.sqrt(cells.length / Math.PI) };
  });
  for (const c of caves) grid.put(c.cells, c.key);
  if (entry.door.outside) grid.reserveAround([...entry.tail, entry.door.at]);
  const zoneCount = caves.length;
  const keyOf = new Map(order.map((i, key) => [i, key]));

  // Zones contiguës : open ; arbre couvrant (parcours en largeur depuis l'entrée) hors boucles, le reste en boucle.
  const pairs = zoneContacts(entry.zones).map(([a, b]) => {
    const ka = keyOf.get(a) as number, kb = keyOf.get(b) as number;
    return ka < kb ? [ka, kb] as const : [kb, ka] as const;
  }).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const depth = new Array<number>(zoneCount).fill(-1);
  const tree = new Set<string>();
  depth[0] = 0;
  for (const queue = [0], h = { i: 0 }; h.i < queue.length; h.i++) {
    const u = queue[h.i] as number;
    for (const [a, b] of pairs) {
      const v = a === u ? b : b === u ? a : -1;
      if (v < 0 || depth[v] !== -1) continue;
      depth[v] = (depth[u] as number) + 1;
      tree.add(`${a}-${b}`);
      queue.push(v);
    }
  }
  const connections: DraftConnection[] = pairs.map(([a, b]) => ({ a, b, kind: 'open', doors: [], isLoop: !tree.has(`${a}-${b}`) }));

  // Cases du bord de la caverne (4-voisines de la roche extérieure), boyau d'entrée exclu.
  const exterior = exteriorRock(grid);
  const tailKeys = new Set(entry.tail.map(pointKey));
  const rimCells: { p: Point; zone: number }[] = [];
  for (const c of caves) {
    for (const p of c.cells) {
      if (tailKeys.has(pointKey(p))) continue;
      if (N4.some((n) => exterior[(p.y + n.y) * GW + p.x + n.x] === 1)) rimCells.push({ p, zone: c.key });
    }
  }
  const outward = (p: Point): { x: number; y: number } => {
    let ox = 0, oy = 0;
    for (let dy = -OUTWARD_REACH; dy <= OUTWARD_REACH; dy++) {
      for (let dx = -OUTWARD_REACH; dx <= OUTWARD_REACH; dx++) {
        const x = p.x + dx, y = p.y + dy;
        if (x >= 0 && y >= 0 && x < GW && y < GH && exterior[y * GW + x] === 1) { ox += dx; oy += dy; }
      }
    }
    const l = Math.hypot(ox, oy);
    return l > 0 ? { x: ox / l, y: oy / l } : { x: 0, y: 1 };
  };

  let tunnels = 0;
  /** Clés des grottes isolées posées (grandes comprises), dans l'ordre. */
  const keys: number[] = [];
  const commit = (parent: Cave, child: Omit<Cave, 'key'>, tunnel: Point[]): number => {
    const key = caves.length;
    caves.push({ key, ...child });
    grid.put(child.cells, key);
    grid.put(tunnel, tunnelOwner(tunnels++));
    connections.push({ a: parent.key, b: key, kind: 'tunnel', doors: [], corridor: tunnel, corridorStyle: 'cave', isLoop: false });
    return key;
  };
  const tryIsolated = (r: Rng, anchor: { p: Point; zone: number }, radius: number, minCells: number): boolean => {
    const out = outward(anchor.p);
    const reach = radius + r.int(TUNNEL_LENGTH[0], TUNNEL_LENGTH[1]);
    const cx = anchor.p.x + 0.5 + out.x * reach, cy = anchor.p.y + 0.5 + out.y * reach;
    if (!roomFor(grid, cx, cy, radius)) return false;
    const shape = caveBlob(r, cx, cy, radius);
    if (shape.kind !== 'cave' || shape.cells.length < minCells || !grid.canHold(shape.cells)) return false;
    const zone = caves[anchor.zone] as Cave;
    const tunnel = connect(r, grid, zone, { key: -1, cells: shape.cells }, { x: cx, y: cy }, true);
    if (!tunnel) return false;
    keys.push(commit(zone, { cells: shape.cells, cx, cy, r: radius }, tunnel));
    return true;
  };

  // Grandes grottes (§5.7) : grottes isolées agrandies, au bord des zones les plus profondes.
  const bigKeys: number[] = [];
  if (big) {
    const brng = big.stream;
    while (big.placed() < counts.big) {
      let candidates = caves.slice(0, zoneCount).filter((c) => rimCells.some((x) => x.zone === c.key));
      let placed = false;
      for (let n = 0; n < BIG_PARENTS && candidates.length > 0 && !placed; n++) {
        const parent = big.pickParent(candidates.map(asDraftRoom), (k) => depth[k] ?? 0);
        const anchors = rimCells.filter((x) => x.zone === parent.key);
        for (let i = 0; i < BIG_TRIES && !placed; i++) placed = tryIsolated(brng, brng.pick(anchors), big.caveRadius(), big.caveMinCells);
        candidates = candidates.filter((c) => c.key !== parent.key);
      }
      if (!placed) break;
      big.accept();
      bigKeys.push(keys[keys.length - 1] as number);
    }
  }
  // Grottes isolées ; une grande grotte manquée est remplacée par une grotte ordinaire (« Nombre de salles » prime).
  const isolatedWanted = counts.isolated + counts.big - bigKeys.length;
  for (let placed = 0, tries = 0; placed < isolatedWanted && tries < ISOLATED_TRIES * isolatedWanted && rimCells.length > 0; tries++) {
    if (tryIsolated(rng, rng.pick(rimCells), between(rng, CAVE_RADIUS[0], CAVE_RADIUS[1]), 1)) placed++;
  }

  // Boucles : boyaux depuis une grotte isolée (jamais entre deux zones, ni vers une grande grotte).
  const isolated = new Set(keys.filter((k) => !bigKeys.includes(k)));
  const planned = Math.round(params.loopRate * params.roomCount);
  addCaveLoops(rng.fork('loops'), grid, caves.filter((c) => !bigKeys.includes(c.key)), caves.length, connections, planned,
    () => tunnelOwner(tunnels++), (a, b) => isolated.has(a.key) || isolated.has(b.key));

  // Recadrage : marge d'une case autour des cases de sol ; la porte extérieure, au bout du boyau d'entrée,
  // tombe sur cette marge (au centre, le cadre reste centré sur la case centrale de la zone provisoire).
  const pts: Point[] = [...caves.flatMap((c) => c.cells), ...connections.flatMap((c) => c.corridor ?? [])];
  const frame = crop === false ? { x: 0, y: 0, w: GW, h: GH } : cropFrame(pts, crop);
  const move = (p: Point): Point => ({ x: p.x - frame.x, y: p.y - frame.y });
  const bounds: Rect = { x: 0, y: 0, w: frame.w, h: frame.h };
  const rooms: DraftRoom[] = caves.map((c) => ({ key: c.key, shape: caveShape(c.cells.map(move)), isEntrance: c.key === 0 }));
  for (const c of connections) if (c.corridor) c.corridor = c.corridor.map(move);
  const entranceDoor: DraftDoor = { ...entry.door, at: move(entry.door.at) };
  const map = new FloorMap(bounds);
  for (const r of rooms) map.place(r.shape.kind === 'cave' ? r.shape.cells : [], []);
  for (const c of connections) if (c.corridor) map.place(c.corridor, []);
  if (entranceDoor.outside) map.place([], [entranceDoor.at]);
  const draft: Draft = { bounds, map, rooms, connections, entranceDoor };
  if (big) draft.bigRooms = bigKeys;
  return draft;
}

function asDraftRoom(c: Cave): DraftRoom {
  return { key: c.key, shape: caveShape(c.cells), isEntrance: c.key === 0 };
}

/** Roche reliée au bord de la grille (hors pilier) : 1 par case. Cases réservées comprises. */
function exteriorRock(grid: CaveGrid): Uint8Array {
  const { w, h } = grid;
  const out = new Uint8Array(w * h);
  const queue: number[] = [];
  const edge = (k: number) => { if (!out[k]) { out[k] = 1; queue.push(k); } };
  for (let x = 0; x < w; x++) { edge(x); edge((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { edge(y * w); edge(y * w + w - 1); }
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i] as number;
    const x = k % w, y = (k - x) / w;
    for (const d of N4) {
      const xx = x + d.x, yy = y + d.y;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const kk = yy * w + xx;
      if (out[kk] || grid.ownerAt({ x: xx, y: yy }) !== EMPTY) continue;
      out[kk] = 1;
      queue.push(kk);
    }
  }
  return out;
}

/**
 * Entrée de la caverne (3b §5.4) : la caverne est décalée dans la zone de travail de côté `G`. Au bord, elle
 * s'arrête à 2–3 cases de la ligne intérieure du côté demandé ; le boyau d'entrée (1 case de large, compté
 * dans la zone d'entrée) part d'une case extrême de ce côté et la porte extérieure le ferme sur la marge.
 * Au centre, la zone d'entrée est celle de la case, la plus proche du centre de la caverne, d'où un boyau
 * droit peut s'enfoncer dans la roche (sans toucher d'autre sol) ; cette case est mise au centre de la zone.
 */
function placeCavernEntrance(
  rng: Rng,
  raw: readonly Point[][],
  box: Rect,
  G: number,
  entrance: GenerationParams['entrance'],
): { zones: Point[][]; zone: number; tail: Point[]; door: DraftDoor } {
  const tail = rng.int(ENTRANCE_TAIL[0], ENTRANCE_TAIL[1]);
  const shift = (dx: number, dy: number) => raw.map((z) => z.map((c) => ({ x: c.x + dx, y: c.y + dy })));
  const zoneAt = (zones: readonly Point[][], p: Point) => zones.findIndex((z) => z.some((c) => c.x === p.x && c.y === p.y));
  const straight = (start: Point, d: Point) => {
    const cells: Point[] = [];
    for (let i = 1; i <= tail; i++) cells.push({ x: start.x + d.x * i, y: start.y + d.y * i });
    return { cells, at: { x: start.x + d.x * (tail + 1), y: start.y + d.y * (tail + 1) } };
  };

  if (entrance === 'center') {
    const floor = new Set(raw.flat().map(pointKey));
    const rock = (p: Point) => !floor.has(pointKey(p));
    const mx = box.x + box.w / 2, my = box.y + box.h / 2;
    let best: { c: Point; d: Point; dist: number } | null = null;
    for (const c of raw.flat()) {
      const dist = (c.x + 0.5 - mx) ** 2 + (c.y + 0.5 - my) ** 2;
      if (best && dist >= best.dist) continue;
      for (const s of SIDES) {
        const d = DIRS[s];
        const side = { x: d.y, y: d.x };
        let ok = true;
        for (let i = 1; i <= tail + 1 && ok; i++) {
          const e = { x: c.x + d.x * i, y: c.y + d.y * i };
          ok = rock(e) && rock({ x: e.x + side.x, y: e.y + side.y }) && rock({ x: e.x - side.x, y: e.y - side.y });
        }
        ok = ok && rock({ x: c.x + d.x * (tail + 2), y: c.y + d.y * (tail + 2) });
        if (ok) { best = { c, d, dist }; break; }
      }
    }
    if (!best) throw new Error('placeCavernEntrance: aucun boyau d’entrée possible');
    const half = Math.floor(G / 2);
    const dx = half - best.c.x, dy = half - best.c.y;
    const zones = shift(dx, dy);
    const start = { x: half, y: half };
    const { cells, at } = straight(start, best.d);
    return { zones, zone: zoneAt(zones, start), tail: cells, door: { at, orientation: orientationOf(best.d), outside: true } };
  }

  const side: Side = entrance === 'edge-any' ? rng.pick(SIDES) : (({ 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' } as const)[entrance]);
  const d = DIRS[side];
  const vertical = side === 'n' || side === 's';
  const extreme = Math.max(...raw.flat().map((c) => depthToward(c, side)));
  const inner = side === 'n' || side === 'w' ? -1 : G - 2;
  const along = Math.floor(G / 2) - Math.floor((vertical ? box.x + box.w / 2 : box.y + box.h / 2));
  const depthShift = inner - tail - extreme;
  const dx = vertical ? along : depthShift * d.x;
  const dy = vertical ? depthShift * d.y : along;
  const zones = shift(dx, dy);
  const top = extreme + depthShift;
  const ends = zones.flat().filter((c) => depthToward(c, side) === top).sort((p, q) => p.y - q.y || p.x - q.x);
  const start = rng.pick(ends);
  const { cells, at } = straight(start, d);
  return { zones, zone: zoneAt(zones, start), tail: cells, door: { at, orientation: orientationOf(d), outside: true } };
}

/** Le sol des cercles reste à cette distance (cases) du bord de la zone de travail : place du boyau d'entrée. */
const AROUND_MARGIN = 3;
/** Cercles posés sur les zones imposées et le long des chemins qui les relient : rayon et pas (cases). */
const ANCHOR_RADIUS = [4, 7] as const;
const PATH_RADIUS = [3, 5] as const;
const PATH_STEP = 3;

/**
 * Caverne autour des zones `anchors` (repère de la zone de travail w×h), découpée en au plus `target` zones dont
 * les premières sont exactement les zones imposées (chacune entière dans une seule zone). Null si une tentative
 * ne garde pas les zones ou si le sol sort de la zone de travail moins la marge.
 */
function anchoredCavern(rng: Rng, target: number, w: number, h: number, anchors: readonly Rect[]): Point[][] | null {
  const groups = anchors.map(rectCells);
  const paths = anchors.slice(1).flatMap((a, i) => {
    const prev = anchors.slice(0, i + 1).reduce((b, c) => (dist(c, a) < dist(b, a) ? c : b));
    return walkCells(centreCell(prev), centreCell(a));
  });
  const keep = [...groups.flat(), ...paths];
  let best: Point[][] | null = null;
  let area = target * AREA_PER_ZONE;
  for (let k = 0; k < CAVERN_TRIES; k++) {
    const { circles, full } = anchoredCircles(rng, area, w, h, anchors);
    if (circles.length === 0) return null;
    const floor = cellularCavern(rng, circles, keep);
    const inside = [...floor].every((key) => { const c = keyPoint(key); return c.x >= 1 && c.y >= 1 && c.x <= w - 2 && c.y <= h - 2; });
    if (!inside || !keep.every((c) => floor.has(pointKey(c)))) continue;
    const zones = splitZones(floor, ZONE_SPACING, target, groups);
    if (!repairDiagonalContacts(zones)) continue;
    if (!groups.every((g, i) => coversCells(zones[i] ?? [], anchors[i] as Rect))) continue;
    if (!best || zones.length > best.length) best = zones;
    // Zone de travail pleine : l'agrandir ne donnerait pas plus de zones.
    if (zones.length >= target || !full) break;
    area *= Math.max(1.1, target / zones.length);
  }
  return best;
}

const centreCell = (r: Rect): Point => ({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) });
const dist = (a: Rect, b: Rect) => Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2);

/** Chemin 4-connexe de `a` à `b` (cases comprises), au plus près du segment. */
function walkCells(a: Point, b: Point): Point[] {
  const off = (p: Point) => Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x));
  const out: Point[] = [{ ...a }];
  for (let c = { ...a }; c.x !== b.x || c.y !== b.y; out.push(c)) {
    const hx = { x: c.x + Math.sign(b.x - c.x), y: c.y }, hy = { x: c.x, y: c.y + Math.sign(b.y - c.y) };
    c = c.y === b.y || (c.x !== b.x && off(hx) <= off(hy)) ? hx : hy;
  }
  return out;
}

/**
 * Cercles d'une caverne autour des zones imposées : un cercle sur chaque zone, des cercles le long du chemin qui
 * la relie à la zone précédente la plus proche, puis des cercles tirés comme d'habitude jusqu'à couvrir `area`.
 * Chaque cercle reste dans la zone de travail moins la marge (rayon réduit au besoin, cercle écarté s'il devient
 * trop petit). `full` : faux si la zone de travail n'a pas permis de couvrir `area`.
 */
function anchoredCircles(rng: Rng, area: number, w: number, h: number, anchors: readonly Rect[]): { circles: { x: number; y: number; r: number }[]; full: boolean } {
  const room = (x: number, y: number) => Math.min(x - AROUND_MARGIN, w - AROUND_MARGIN - x, y - AROUND_MARGIN, h - AROUND_MARGIN - y);
  const maxRadius = (x: number, y: number) => (room(x, y) - 1) / 1.2;
  const circles: { x: number; y: number; r: number }[] = [];
  const covered = new Set<string>();
  const add = (x: number, y: number, r: number, min: number): boolean => {
    const rr = Math.min(r, maxRadius(x, y));
    if (rr < min) return false;
    const c = { x, y, r: rr };
    circles.push(c);
    for (let yy = Math.floor(c.y - c.r); yy <= Math.ceil(c.y + c.r); yy++) {
      for (let xx = Math.floor(c.x - c.r); xx <= Math.ceil(c.x + c.r); xx++) {
        if ((xx + 0.5 - c.x) ** 2 + (yy + 0.5 - c.y) ** 2 < c.r * c.r) covered.add(pointKey({ x: xx, y: yy }));
      }
    }
    return true;
  };
  anchors.forEach((a, i) => {
    add(a.x + a.w / 2, a.y + a.h / 2, between(rng, ANCHOR_RADIUS[0], ANCHOR_RADIUS[1]), 1.5);
    if (i === 0) return;
    const prev = anchors.slice(0, i).reduce((b, c) => (dist(c, a) < dist(b, a) ? c : b));
    const ax = prev.x + prev.w / 2, ay = prev.y + prev.h / 2, bx = a.x + a.w / 2, by = a.y + a.h / 2;
    const steps = Math.floor(Math.hypot(bx - ax, by - ay) / PATH_STEP);
    for (let s = 1; s < steps; s++) add(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps, between(rng, PATH_RADIUS[0], PATH_RADIUS[1]), 1.5);
  });
  if (circles.length === 0) return { circles, full: false };
  const hi = Math.max(CIRCLE_RADIUS[0], Math.min(CIRCLE_RADIUS[1], Math.sqrt(area / Math.PI)));
  for (let tries = MAX_CIRCLES * 30; covered.size < area && circles.length < MAX_CIRCLES && tries > 0; tries--) {
    const p = rng.pick(circles);
    const r = between(rng, CIRCLE_RADIUS[0], hi), a = between(rng, 0, 2 * Math.PI), d = (p.r + r) * between(rng, CIRCLE_SPREAD[0], CIRCLE_SPREAD[1]);
    const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
    const rr = Math.min(r, maxRadius(x, y));
    if (rr < CIRCLE_RADIUS[0] / 2) continue;
    if (circles.some((o) => Math.hypot(o.x - x, o.y - y) < Math.max(o.r, rr) * 0.6)) continue;
    add(x, y, rr, 0);
  }
  return { circles, full: covered.size >= area };
}

/**
 * Entrée d'une caverne posée sans la déplacer (rez-de-chaussée d'une pile) : au bord, boyau droit d'au moins 2
 * cases depuis une case extrême de la caverne jusqu'à la ligne intérieure du côté demandé (« un bord » : le côté
 * le plus proche) ; au centre, boyau de 2–3 cases dans la roche depuis la case la plus proche du centre de la
 * zone de travail, dont la zone doit rester près de ce centre. Null si aucun boyau ne convient.
 */
function cavernEntranceIn(rng: Rng, zones: Point[][], w: number, h: number, entrance: GenerationParams['entrance']): CavernEntry | null {
  const all = zones.flat();
  const zoneAt = (p: Point) => zones.findIndex((z) => z.some((c) => c.x === p.x && c.y === p.y));
  if (entrance === 'center') {
    const tail = rng.int(ENTRANCE_TAIL[0], ENTRANCE_TAIL[1]);
    const floor = new Set(all.map(pointKey));
    const rock = (p: Point) => !floor.has(pointKey(p));
    const mx = Math.floor(w / 2), my = Math.floor(h / 2);
    const byDistance = [...all].sort((p, q) => (p.x - mx) ** 2 + (p.y - my) ** 2 - ((q.x - mx) ** 2 + (q.y - my) ** 2) || p.y - q.y || p.x - q.x);
    for (const c of byDistance) {
      for (const sd of SIDES) {
        const d = DIRS[sd];
        const side = { x: d.y, y: d.x };
        let ok = true;
        for (let i = 1; i <= tail + 1 && ok; i++) {
          const e = { x: c.x + d.x * i, y: c.y + d.y * i };
          ok = rock(e) && rock({ x: e.x + side.x, y: e.y + side.y }) && rock({ x: e.x - side.x, y: e.y - side.y });
        }
        if (!ok || !rock({ x: c.x + d.x * (tail + 2), y: c.y + d.y * (tail + 2) })) continue;
        const zone = zoneAt(c);
        const cells = Array.from({ length: tail }, (_, i) => ({ x: c.x + d.x * (i + 1), y: c.y + d.y * (i + 1) }));
        const body = [...(zones[zone] as Point[]), ...cells];
        const near = (v: number, lo: number, hi: number) => v >= lo - 3 && v <= hi + 3;
        const xs = body.map((p) => p.x), ys = body.map((p) => p.y);
        if (!near(mx, Math.min(...xs), Math.max(...xs)) || !near(my, Math.min(...ys), Math.max(...ys))) return null;
        const at = { x: c.x + d.x * (tail + 1), y: c.y + d.y * (tail + 1) };
        return { zones, zone, tail: cells, door: { at, orientation: orientationOf(d), outside: true } };
      }
    }
    return null;
  }
  const inner = (sd: Side) => (sd === 'n' || sd === 'w' ? -1 : sd === 's' ? h - 2 : w - 2);
  const extreme = (sd: Side) => Math.max(...all.map((c) => depthToward(c, sd)));
  const sides = entrance === 'edge-any' ? SIDES : [({ 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' } as const)[entrance]];
  const side = sides.filter((sd) => inner(sd) - extreme(sd) >= ENTRANCE_TAIL[0])
    .reduce<Side | null>((b, sd) => (b === null || inner(sd) - extreme(sd) < inner(b) - extreme(b) ? sd : b), null);
  if (!side) return null;
  const d = DIRS[side];
  const top = extreme(side);
  const start = rng.pick(all.filter((c) => depthToward(c, side) === top).sort((p, q) => p.y - q.y || p.x - q.x));
  const length = inner(side) - top;
  const tail = Array.from({ length }, (_, i) => ({ x: start.x + d.x * (i + 1), y: start.y + d.y * (i + 1) }));
  const at = { x: start.x + d.x * (length + 1), y: start.y + d.y * (length + 1) };
  return { zones, zone: zoneAt(start), tail, door: { at, orientation: orientationOf(d), outside: true } };
}

/**
 * Cadre du plan : englobant des cases élargi d'une case. `center` (entrée au centre) : cadre symétrique
 * autour de la case (center, center), qui reste la case centrale du cadre.
 */
function cropFrame(pts: readonly Point[], center: number | null): Rect {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  if (center === null) return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  const hx = Math.max(center - x0, x1 - center), hy = Math.max(center - y0, y1 - center);
  return { x: center - hx, y: center - hy, w: 2 * hx + 1, h: 2 * hy + 1 };
}

