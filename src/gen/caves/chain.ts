import { pointKey, rectCells, sameRect, type Point, type Rect, type Side } from '../../core/geometry';
import type { EntrancePosition, GenerationParams, RoomShape } from '../../core/model';
import type { Rng } from '../../core/rng';
import { caveShape, makeShape, shapeCells, shapeDoorSlots } from '../../core/shapes';
import { BigRoomPlanner } from '../big';
import { CORRIDOR_LENGTH, N4 } from '../constants';
import { FloorMap } from '../floormap';
import { adjacency, bfsDistances } from '../graph';
import {
  BEND_PROBABILITY, DIRS, SIDES, ShapePicker, orientationOf, shapeBeyond, sideOf, spiralCage, step, wallCell,
  type Draft, type DraftConnection, type DraftDoor, type DraftRoom, type Plant,
} from '../layout';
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

/**
 * Grotte posée : cases, centre et rayon nominal de sa forme de base. En Mixte, une salle taillée est
 * rangée dans la même liste (`carved` : sa forme ; centre et demi-côté de son rectangle englobant).
 */
export interface Cave {
  key: number;
  cells: Point[];
  cx: number;
  cy: number;
  r: number;
  carved?: RoomShape;
  /** Pièce ronde d'un colimaçon (multi-niveaux §6.1 bis) : salle taillée `stairs`, une seule porte. */
  stairs?: true;
}

/** Côtés des salles taillées du Mixte (comme la croissance des salles taillées : 3 à 8, réduits au fil des essais). */
const CARVED_SIZE = [3, 8] as const;

/** Liaison d'un enfant à son parent : boyau, zones ouvertes, galerie (une porte) ou couloir (deux portes). */
type Link =
  | { kind: 'tunnel'; corridor: Point[] }
  | { kind: 'open' }
  | { kind: 'gallery' | 'corridor'; corridor: Point[]; doors: DraftDoor[] };

/** Enfant prêt à poser et sa liaison au parent. */
interface Attachment { child: Omit<Cave, 'key'>; link: Link }

/** Grille d'occupation des grottes : propriétaire de chaque case et cases réservées (abords du boyau d'entrée). */
export class CaveGrid {
  /** Largeur et hauteur de la zone de travail (carrée hors multi-niveaux). */
  readonly w: number;
  readonly h: number;
  private readonly owner: Int32Array;
  private readonly reserved: Uint8Array;

  constructor(w: number, h = w) {
    this.w = w;
    this.h = h;
    this.owner = new Int32Array(w * h).fill(EMPTY);
    this.reserved = new Uint8Array(w * h);
  }

  private inside(p: Point): boolean {
    return p.x >= 0 && p.y >= 0 && p.x < this.w && p.y < this.h;
  }

  /** Case de la zone hors marge. */
  interior(p: Point): boolean {
    return p.x >= 1 && p.y >= 1 && p.x <= this.w - 2 && p.y <= this.h - 2;
  }

  ownerAt(p: Point): number {
    return this.inside(p) ? (this.owner[p.y * this.w + p.x] as number) : EMPTY;
  }

  isReserved(p: Point): boolean {
    return this.inside(p) && this.reserved[p.y * this.w + p.x] === 1;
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
    for (const c of cells) this.owner[c.y * this.w + c.x] = owner;
  }

  /** Réserve les cases à moins d'une case (8-voisinage) de `cells` : aucun autre espace n'y viendra. */
  reserveAround(cells: readonly Point[]): void {
    for (const c of cells) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const q = { x: c.x + dx, y: c.y + dy };
          if (this.inside(q) && this.ownerAt(q) === EMPTY) this.reserved[q.y * this.w + q.x] = 1;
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
 * « Connexion préférée » et « Nombre de couloirs » sont ignorés (§5.5).
 *
 * `carvedRatio` : part de salles taillées (Mixte, §5.3 : 0,35 ; Grottes : 0, et aucun tirage nouveau). La salle
 * d'indice i est taillée si le compte de salles taillées reste sous ⌊ratio × (i + 1) + u⌋ (u tiré) : la part
 * suit le ratio à une salle près, sans motif régulier. Formes : celles de Variées (sous-flux `shapes`), avec
 * « Nombre de salles rondes ». Liaisons : boyau entre deux grottes ; galerie (porte côté salle taillée) entre une
 * grotte et une salle taillée ; couloir à deux portes entre deux salles taillées. Une salle taillée qui ne se
 * loge pas cède la place à une grotte sur le même parent. Grandes salles du Mixte : taillées (formes de §5.7) ;
 * à défaut de place, une grande grotte.
 */
export function growCaves(rng: Rng, params: GenerationParams, side: number, opts: { carvedRatio: number }): Draft {
  const draft = growCavesIn(rng, params, side, side, opts, null);
  if (!draft) throw new Error('unreachable');
  return draft;
}

/**
 * Grottes en chapelet dans une zone de travail w×h autour de zones imposées (multi-niveaux §5.4) : une grotte
 * amorce sur chaque zone (sur l'arrivée, c'est l'entrée), reliée au reste par des grottes qui grandissent l'une
 * vers l'autre puis un boyau, avant la croissance habituelle. Null si une amorce ne se loge pas ou ne se relie pas.
 */
export function growCavesAround(rng: Rng, params: GenerationParams, w: number, h: number, opts: { carvedRatio: number }, plant: Plant): Draft | null {
  return growCavesIn(rng, params, w, h, opts, plant);
}

function growCavesIn(rng: Rng, params: GenerationParams, w: number, h: number, opts: { carvedRatio: number }, plant: Plant | null): Draft | null {
  const bounds: Rect = { x: 0, y: 0, w, h };
  const grid = new CaveGrid(w, h);
  const mixed = opts.carvedRatio > 0;
  // Grandes grottes : sous-flux créé seulement si elles sont demandées.
  const big = params.bigRooms > 0 ? new BigRoomPlanner(rng.fork('big'), params) : null;
  const arrival = plant?.arrival ? plant.zones[0] : undefined;
  const entrance = arrival ? null : placeEntrance(rng, grid, params.entrance);
  // Mixte : formes des salles taillées sur leur propre sous-flux (absent en Grottes).
  const shapes = mixed ? new ShapePicker(rng.fork('shapes'), params) : null;
  const caves: Cave[] = entrance ? [entrance.cave] : [];
  // Arrivée par l'escalier : repère sans porte extérieure.
  const entranceDoor: DraftDoor = entrance?.door ?? { at: { x: arrival?.x ?? 0, y: arrival?.y ?? 0 }, orientation: 'h' };
  const connections: DraftConnection[] = [];
  const degree: number[] = entrance ? [0] : [];
  const exhausted: boolean[] = entrance ? [false] : [];
  const depth: number[] = entrance ? [0] : [];
  /** Composante de chaque salle (clé de sa grotte amorce ; 0 : celle de l'entrée). */
  const comp: number[] = entrance ? [0] : [];
  const bigKeys: number[] = [];
  let tunnels = 0;
  let carvedCount = 0;
  let budget = params.roomCount * TRIES_PER_ROOM;
  const nextOwner = () => tunnelOwner(tunnels++);
  /** Pièces rondes des colimaçons : hors du nombre de salles. */
  let cages = 0;
  /** Pièce d'un colimaçon déjà reliée : sa seule porte est posée. */
  const closed = (c: Cave): boolean => c.stairs === true && (degree[c.key] ?? 0) >= 1;

  const commit = (parent: Cave, { child, link }: Attachment): number => {
    const key = caves.length;
    caves.push({ key, ...child });
    grid.put(child.cells, key);
    degree[parent.key] = (degree[parent.key] ?? 0) + 1;
    degree[key] = 1;
    exhausted[key] = false;
    depth[key] = (depth[parent.key] ?? 0) + 1;
    comp[key] = comp[parent.key] ?? 0;
    if (child.carved) {
      carvedCount++;
      if (shapes && child.carved.kind === 'round') shapes.rounds++;
    }
    if (link.kind === 'tunnel') {
      grid.put(link.corridor, nextOwner());
      connections.push({ a: parent.key, b: key, kind: 'tunnel', doors: [], corridor: link.corridor, corridorStyle: 'cave', isLoop: false });
    } else if (link.kind === 'open') {
      connections.push({ a: parent.key, b: key, kind: 'open', doors: [], isLoop: false });
    } else {
      grid.put(link.corridor, nextOwner());
      // Chaque porte a son propre propriétaire : aucun espace ne viendra la toucher.
      for (const d of link.doors) grid.put([d.at], nextOwner());
      connections.push({ a: parent.key, b: key, kind: link.kind, doors: link.doors, corridor: link.corridor, isLoop: false });
    }
    return key;
  };

  /** Enfant grotte : boyau depuis une grotte, galerie depuis une salle taillée. */
  const caveChild = (r: Rng, parent: Cave, radius: number, minCells: number): Attachment | null => {
    if (parent.carved) return tryCaveFromCarved(r, grid, parent, radius, minCells);
    const placed = tryTunnelChild(r, grid, parent, radius, minCells);
    return placed ? { child: placed.child, link: { kind: 'tunnel', corridor: placed.tunnel } } : null;
  };

  const placeBig = (planner: BigRoomPlanner): boolean => {
    const brng = planner.stream;
    let candidates = caves.filter((c) => !exhausted[c.key] && !closed(c));
    for (let n = 0; n < BIG_PARENTS && candidates.length > 0; n++) {
      const parent = planner.pickParent(candidates.map(asDraftRoom), (k) => depth[k] ?? 0);
      const p = caves[parent.key] as Cave;
      for (let i = 0; i < BIG_TRIES; i++) {
        const placed = caveChild(brng, p, planner.caveRadius(), planner.caveMinCells);
        if (!placed) continue;
        bigKeys.push(commit(p, placed));
        planner.accept();
        return true;
      }
      candidates = candidates.filter((c) => c.key !== parent.key);
    }
    return false;
  };

  /** Mixte : grande salle taillée (rectangle, ronde, octogone ou croix), tirages sur le flux `big`. */
  const placeBigCarved = (planner: BigRoomPlanner): boolean => {
    const brng = planner.stream;
    let candidates = caves.filter((c) => !exhausted[c.key] && !closed(c));
    for (let n = 0; n < BIG_PARENTS && candidates.length > 0; n++) {
      const parent = planner.pickParent(candidates.map(asDraftRoom), (k) => depth[k] ?? 0);
      const p = caves[parent.key] as Cave;
      for (let i = 0; i < BIG_TRIES; i++) {
        const placed = tryCarvedChild(brng, brng, grid, p, planner.shape('varied'));
        if (!placed) continue;
        bigKeys.push(commit(p, placed));
        planner.accept();
        return true;
      }
      candidates = candidates.filter((c) => c.key !== parent.key);
    }
    return false;
  };

  /**
   * Mixte : la salle d'indice `index` est-elle taillée ? (un tirage) Oui aussi quand une salle ronde imposée
   * est due : seules les salles taillées peuvent être rondes.
   */
  const wantsCarved = (sp: ShapePicker, index: number): boolean => {
    const quota = carvedCount < Math.floor(opts.carvedRatio * (index + 1) + rng.next());
    return quota || sp.roundDue(index);
  };

  if (plant) {
    // Colimaçons : leurs pièces rondes d'abord, pour qu'aucune amorce ne les recouvre (cases tenues par un
    // propriétaire d'attente jusqu'à leur pose).
    const spirals = new Map<Rect, Omit<Cave, 'key'>>();
    for (const z of plant.zones) {
      if (!plant.spirals?.some((s) => sameRect(s, z))) continue;
      const shape = spiralCage(z, (cells) => grid.canHold(cells));
      if (!shape) continue;
      const cage = { ...carvedChild(shape, shapeCells(shape)), stairs: true as const };
      grid.put(cage.cells, PENDING_CAGE);
      spirals.set(z, cage);
    }
    // Amorces : une grotte sur chaque zone que rien ne couvre encore (entrée comprise).
    for (const z of plant.zones) {
      const cage = spirals.get(z);
      if (!cage && caves.some((c) => coversCells(c.cells, z))) continue;
      const child = cage ?? seedCave(rng, grid, z);
      if (!child) return null;
      if (cage) cages++;
      const key = caves.length;
      caves.push({ key, ...child });
      grid.put(child.cells, key);
      degree[key] = 0;
      exhausted[key] = false;
      depth[key] = 0;
      comp[key] = key;
    }
    for (const c of caves) if (c.key !== 0 && comp[c.key] === c.key && !bridge(c.key)) return null;
  }

  while (caves.length - cages < params.roomCount && budget > 0) {
    if (big && big.wantsBig(caves.length) && ((mixed && placeBigCarved(big)) || placeBig(big))) continue;
    // Comme la croissance des salles taillées : les grottes peu reliées sont favorisées.
    const weights = caves.map((c) => (exhausted[c.key] || closed(c) ? 0 : 1 / (1 + (degree[c.key] ?? 0))));
    if (!weights.some((w) => w > 0)) break;
    const parent = rng.weighted(caves, weights);
    const carved = shapes !== null && wantsCarved(shapes, caves.length);
    // Genre de l'enfant tiré une fois (une fusion se loge plus facilement qu'un boyau : la tirer à chaque
    // essai la rendrait bien plus fréquente que 22 %). Une fusion ratée n'épuise pas le parent. Une fusion
    // ne concerne que deux grottes.
    const fused = !carved && !parent.carved && rng.chance(FUSION_PROBABILITY);
    let placed = false;
    if (shapes && carved) {
      for (let i = 0; i < TRIES_PER_PARENT && budget > 0 && !placed; i++) {
        budget--;
        // Taille maximale réduite au fil des essais, comme pour les salles taillées (3 à 8, formes jusqu'à 9).
        const maxSize = CARVED_SIZE[1] - Math.floor((i * (CARVED_SIZE[1] - CARVED_SIZE[0])) / TRIES_PER_PARENT);
        const model = makeShape(shapes.kindFor(caves.length, i), shapes.rng, maxSize + 1);
        const result = tryCarvedChild(rng, shapes.rng, grid, parent, model);
        if (result) {
          commit(parent, result);
          placed = true;
        }
      }
    }
    for (let i = 0; i < TRIES_PER_PARENT && budget > 0 && !placed; i++) {
      budget--;
      const radius = between(rng, CAVE_RADIUS[0], CAVE_RADIUS[1]);
      if (fused) {
        const child = tryFusedChild(rng, grid, parent, radius);
        if (child) {
          commit(parent, { child, link: { kind: 'open' } });
          placed = true;
        }
      } else {
        const result = caveChild(rng, parent, radius, 1);
        if (result) {
          commit(parent, result);
          placed = true;
        }
      }
    }
    if (!placed && !fused) exhausted[parent.key] = true;
  }

  // Boucles : sur leur propre sous-flux (le taux de boucles ne change pas la croissance). En Mixte, une boucle
  // entre une salle taillée et une grotte est une galerie ; deux salles taillées ne sont pas bouclées.
  const planned = Math.round(params.loopRate * params.roomCount);
  const tunnelLink: LoopLinker = (r, a, b) => tunnelLoop(r, grid, a, b, nextOwner);
  const link: LoopLinker = !mixed ? tunnelLink : (r, a, b) => {
    if (!a.carved && !b.carved) return tunnelLink(r, a, b);
    const [room, cave] = a.carved ? [a, b] : [b, a];
    return galleryLoop(r, grid, room, cave, nextOwner);
  };
  // Les grandes grottes restent en fin de parcours : aucune boucle ne les raccourcit.
  addCaveLoops(rng.fork('loops'), grid, caves.filter((c) => !bigKeys.includes(c.key) && !c.stairs), caves.length, connections, planned, nextOwner,
    (a, b) => !(a.carved && b.carved), link);

  const map = new FloorMap(bounds);
  for (const c of caves) map.place(c.cells, []);
  for (const c of connections) if (c.corridor) map.place(c.corridor, []);
  map.place([], [...(entranceDoor.outside ? [entranceDoor.at] : []), ...connections.flatMap((c) => c.doors.map((d) => d.at))]);
  const rooms: DraftRoom[] = caves.map(asDraftRoom);
  const draft: Draft = { bounds, map, rooms, connections, entranceDoor };
  if (big) draft.bigRooms = bigKeys;
  return draft;

  /**
   * Relie la composante de l'amorce `seed` à celle de l'entrée : boyau entre deux de leurs grottes assez proches,
   * sinon une grotte de plus, posée depuis la salle (d'un côté ou de l'autre) la plus proche de l'autre
   * composante, là où elle s'en approche le plus. Faux si plus rien ne rapproche les deux composantes.
   */
  function bridge(seed: number): boolean {
    const members = (c: number) => caves.filter((x) => comp[x.key] === c);
    const gap = (x: { cx: number; cy: number }, others: readonly Cave[]) => Math.min(...others.map((o) => Math.hypot(o.cx - x.cx, o.cy - x.cy)));
    const dead = new Set<number>();
    let fresh: number | null = null;
    for (let n = 0; ; n++) {
      const main = members(0), other = members(seed);
      const pairs: { a: Cave; b: Cave; d: number }[] = [];
      for (const a of main) {
        for (const b of other) {
          if (a.carved || b.carved || (fresh !== null && a.key !== fresh && b.key !== fresh)) continue;
          const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
          if (d - a.r - b.r <= JOIN_REACH) pairs.push({ a, b, d });
        }
      }
      pairs.sort((p, q) => p.d - q.d || p.a.key - q.a.key || p.b.key - q.b.key);
      for (const { a, b } of pairs.slice(0, JOIN_TRIES)) {
        const tunnel = connect(rng, grid, a, b, { x: b.cx, y: b.cy }, false);
        if (!tunnel) continue;
        grid.put(tunnel, nextOwner());
        connections.push({ a: a.key, b: b.key, kind: 'tunnel', doors: [], corridor: tunnel, corridorStyle: 'cave', isLoop: false });
        degree[a.key] = (degree[a.key] ?? 0) + 1;
        degree[b.key] = (degree[b.key] ?? 0) + 1;
        for (const x of other) comp[x.key] = 0;
        return true;
      }
      if (n >= BRIDGE_CAVES) return false;
      const far = (x: Cave) => gap(x, comp[x.key] === 0 ? other : main);
      const candidates = [...main, ...other].filter((x) => !dead.has(x.key) && !closed(x)).sort((p, q) => far(p) - far(q) || p.key - q.key);
      fresh = null;
      for (const parent of candidates) {
        const targets = comp[parent.key] === 0 ? other : main;
        let best: { at: Attachment; d: number } | null = null;
        for (let i = 0; i < TRIES_PER_PARENT; i++) {
          const at = caveChild(rng, parent, between(rng, CAVE_RADIUS[0], CAVE_RADIUS[1]), 1);
          if (!at) continue;
          const d = gap(at.child, targets);
          if (d < far(parent) && (!best || d < best.d)) best = { at, d };
        }
        if (best) {
          fresh = commit(parent, best.at);
          break;
        }
        dead.add(parent.key);
      }
      if (fresh === null) return false;
    }
  }
}

/** Grottes posées au plus pour relier une amorce ; écart entre parois (cases) et paires essayées pour un boyau. */
const BRIDGE_CAVES = 40;
const JOIN_REACH = TUNNEL_LENGTH[1] + 4;
const JOIN_TRIES = 6;
const SEED_TRIES = 20;
/** Propriétaire d'attente des cases d'une pièce de colimaçon, avant sa pose (aucune clé de salle n'y arrive). */
const PENDING_CAGE = 1 << 20;

/** Les cases couvrent-elles tout le rectangle ? */
export function coversCells(cells: readonly Point[], z: Rect): boolean {
  const set = new Set(cells.map(pointKey));
  return rectCells(z).every((c) => set.has(pointKey(c)));
}

/**
 * Grotte amorce sur la zone `z` : grotte centrée sur la zone (rayon au moins la demi-diagonale de la zone, réduit
 * au fil des essais), à laquelle la zone est ajoutée. Null si elle ne se loge pas.
 */
function seedCave(rng: Rng, grid: CaveGrid, z: Rect): Omit<Cave, 'key'> | null {
  const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
  const need = Math.hypot(z.w, z.h) / 2;
  const zone = rectCells(z);
  for (let i = 0; i < SEED_TRIES; i++) {
    const radius = Math.max(need, between(rng, need + 1, need + 3) - i * 0.15);
    const blob = caveBlob(rng, cx, cy, radius);
    if (blob.kind !== 'cave') continue;
    const own = new Set(blob.cells.map(pointKey));
    const cells = fillHoles(largestComponent([...blob.cells, ...zone.filter((c) => !own.has(pointKey(c)))]));
    if (coversCells(cells, z) && grid.canHold(cells)) return { cells, cx, cy, r: radius };
  }
  return null;
}

function asDraftRoom(c: Cave): DraftRoom {
  const room: DraftRoom = { key: c.key, shape: c.carved ?? caveShape(c.cells), isEntrance: c.key === 0 };
  if (c.stairs) room.stairs = true;
  return room;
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
  const { w, h } = grid;
  const radius = between(rng, ENTRANCE_RADIUS[0], ENTRANCE_RADIUS[1]);
  const tail = rng.int(ENTRANCE_TAIL[0], ENTRANCE_TAIL[1]);
  const center = entrance === 'center';
  const side: Side = center || entrance === 'edge-any' ? rng.pick(SIDES) : (({ 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' } as const)[entrance]);
  const vertical = side === 'n' || side === 's';
  // Au bord, la position le long du bord est tirée (axe x pour n/s, axe y pour e/w) ; l'autre axe est recalé.
  const along = 1 + between(rng, radius * 1.6, (vertical ? w : h) - 2 - radius * 1.6);
  const cx = center ? w / 2 + rng.int(-CENTER_JITTER, CENTER_JITTER) : vertical ? along : w / 2;
  const cy = center ? h / 2 + rng.int(-CENTER_JITTER, CENTER_JITTER) : vertical ? h / 2 : along;
  const shape = caveBlob(rng, cx, cy, radius);
  const cells = shape.kind === 'cave' ? shape.cells : [];
  // Recalage : dans la zone, et au bord, la grotte s'arrête à `tail` cases de la ligne intérieure.
  const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
  let dx = Math.max(0, 1 - Math.min(...xs)) - Math.max(0, Math.max(...xs) - (w - 2));
  let dy = Math.max(0, 1 - Math.min(...ys)) - Math.max(0, Math.max(...ys) - (h - 2));
  if (!center) {
    const inner = side === 'n' || side === 'w' ? -1 : side === 's' ? h - 2 : w - 2;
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

/** Liaison de boucle entre deux salles : posée sur la grille et renvoyée, ou null si elle ne se loge pas. */
export type LoopLinker = (rng: Rng, a: Cave, b: Cave) => DraftConnection | null;

/** Boyau de boucle entre deux grottes (au plus 2 × 10 cases). */
export function tunnelLoop(rng: Rng, grid: CaveGrid, a: Cave, b: Cave, nextOwner: () => number): DraftConnection | null {
  const target = nearest(b.cells, a.cx, a.cy) as Point;
  const tunnel = connect(rng, grid, a, b, { x: target.x + 0.5, y: target.y + 0.5 }, false);
  if (!tunnel || tunnel.length > LOOP_MAX_GAP * 2) return null;
  grid.put(tunnel, nextOwner());
  return { a: a.key, b: b.key, kind: 'tunnel', doors: [], corridor: tunnel, corridorStyle: 'cave', isLoop: true };
}

/**
 * Boucles (3b §5.1) : liaisons (boyaux par défaut) entre salles proches (parois à ≤ 10 cases) que le graphe
 * sépare d'au moins 3 liaisons, tirées en favorisant les plus éloignées dans le graphe. `caves` : salles
 * candidates ; `total` : nombre de salles du plan ; `pairOk` : paires admises (toutes par défaut) ; `link` :
 * pose de la liaison (Mixte : galerie dès qu'une salle taillée est concernée).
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
  link: LoopLinker = (r, a, b) => tunnelLoop(r, grid, a, b, nextOwner),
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
      const connection = link(rng, a, b);
      if (!connection) continue;
      connections.push(connection);
      placed++;
      done = true;
    }
    if (!done) return;
  }
}

/** Couloir taillé (3a) depuis `first` vers `dir` : 2 à 8 cases, coudé une fois sur deux. Renvoie aussi la direction finale. */
function bentPath(rng: Rng, first: Point, dir: Point): { cells: Point[]; dir: Point } {
  const length = rng.int(CORRIDOR_LENGTH[0], CORRIDOR_LENGTH[1]);
  const bendAfter = rng.chance(BEND_PROBABILITY) ? rng.int(1, length - 1) : length;
  const turn: Point = bendAfter < length ? rng.pick([{ x: dir.y, y: dir.x }, { x: -dir.y, y: -dir.x }]) : dir;
  const cells = [first];
  let d = dir;
  for (let i = 1; i < length; i++) {
    if (i === bendAfter) d = turn;
    cells.push(step(cells[cells.length - 1] as Point, d));
  }
  return { cells, dir: d };
}

/** Parties d'une liaison à poser : salle taillée nouvelle, grotte nouvelle, couloir (ou galerie), portes. */
type PartTag = 'room' | 'cave' | 'corridor' | 'door';

/**
 * Une liaison taillée (galerie ou couloir) et l'éventuelle salle nouvelle peuvent-elles se poser ? Toutes les
 * cases sont utilisables ; aucun 8-voisinage entre éléments distincts, sauf : une porte et sa salle taillée
 * (`carvedKey` si elle est déjà posée), une porte et son couloir, et la case de bout `mouth` de la galerie avec
 * sa grotte (`caveKey` si elle est déjà posée, sinon les cases `cave`). Une porte touche donc une seule salle et
 * son couloir, et la galerie ne touche sa grotte que par son bout.
 */
function canLink(
  grid: CaveGrid,
  parts: readonly { tag: PartTag; cells: readonly Point[] }[],
  carvedKey: number | null,
  caveKey: number | null,
  mouth: number,
): boolean {
  const pending = new Map<string, { tag: PartTag; index: number }>();
  for (const { tag, cells } of parts) {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i] as Point;
      const k = pointKey(c);
      if (pending.has(k) || !grid.open(c)) return false;
      pending.set(k, { tag, index: i });
    }
  }
  const pairOk = (p: { tag: PartTag; index: number }, q: { tag: PartTag; index: number }): boolean => {
    if (p.tag === q.tag) return true;
    const tags = new Set([p.tag, q.tag]);
    if (tags.has('door') && (tags.has('room') || tags.has('corridor'))) return true;
    if (tags.has('corridor') && tags.has('cave')) return (p.tag === 'corridor' ? p : q).index === mouth;
    return false;
  };
  for (const [k, p] of pending) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const q = { x: x + dx, y: y + dy };
        const other = pending.get(pointKey(q));
        if (other) {
          if (!pairOk(p, other)) return false;
          continue;
        }
        const o = grid.ownerAt(q);
        if (o === EMPTY) continue;
        if (o === carvedKey && p.tag === 'door') continue;
        if (o === caveKey && p.tag === 'corridor' && p.index === mouth) continue;
        return false;
      }
    }
  }
  return true;
}

/** Salle taillée de forme `model` (en (0,0)) placée au-delà de `door`, vers `dir` ; ses cases et sa porte. */
function carvedBeyond(srng: Rng, model: RoomShape, door: Point, dir: Point): { shape: RoomShape; cells: Point[] } | null {
  const shape = shapeBeyond(srng, model, door, sideOf(dir));
  return shape ? { shape, cells: shapeCells(shape) } : null;
}

function carvedChild(shape: RoomShape, cells: Point[]): Omit<Cave, 'key'> {
  const { x, y, w, h } = shape.rect;
  return { cells, cx: x + w / 2, cy: y + h / 2, r: Math.max(w, h) / 2, carved: shape };
}

/**
 * Mixte : salle taillée accrochée à `parent`. Parent grotte : galerie qui part perpendiculairement d'une case
 * de paroi tournée vers un côté tiré, porte au bout, salle au-delà (cases de la galerie du bout côté grotte
 * vers la porte). Parent taillé : couloir à deux portes depuis un emplacement de porte du parent. La forme et
 * l'emplacement de porte qui reçoit la porte sont tirés sur `srng`, le reste sur `rng`.
 */
function tryCarvedChild(rng: Rng, srng: Rng, grid: CaveGrid, parent: Cave, model: RoomShape): Attachment | null {
  const side = rng.pick(SIDES);
  const dir = DIRS[side];
  if (parent.carved) {
    const start = wallCell(rng, parent.carved, side);
    if (!start) return null;
    const path = bentPath(rng, step(start, dir), dir);
    const end = step(path.cells[path.cells.length - 1] as Point, path.dir);
    const room = carvedBeyond(srng, model, end, path.dir);
    if (!room) return null;
    const doors = [start, end];
    if (!canLink(grid, [{ tag: 'room', cells: room.cells }, { tag: 'corridor', cells: path.cells }, { tag: 'door', cells: doors }], parent.key, null, -1)) return null;
    return {
      child: carvedChild(room.shape, room.cells),
      link: { kind: 'corridor', corridor: path.cells, doors: [{ at: start, orientation: orientationOf(dir) }, { at: end, orientation: orientationOf(path.dir) }] },
    };
  }
  const back = { x: -dir.x, y: -dir.y };
  const mouths = rim(grid, parent.cells).filter((m) => grid.ownerAt(step(m, back)) === parent.key);
  if (mouths.length === 0) return null;
  const path = bentPath(rng, rng.pick(mouths), dir);
  const end = step(path.cells[path.cells.length - 1] as Point, path.dir);
  const room = carvedBeyond(srng, model, end, path.dir);
  if (!room) return null;
  if (!canLink(grid, [{ tag: 'room', cells: room.cells }, { tag: 'corridor', cells: path.cells }, { tag: 'door', cells: [end] }], null, parent.key, 0)) return null;
  return {
    child: carvedChild(room.shape, room.cells),
    link: { kind: 'gallery', corridor: path.cells, doors: [{ at: end, orientation: orientationOf(path.dir) }] },
  };
}

/**
 * Mixte : grotte accrochée à une salle taillée par une galerie (porte côté salle taillée) : la grotte est
 * tirée au-delà du bout de la galerie, puis recalée le long de la galerie pour que sa case la plus proche, dans
 * l'axe, touche le bout.
 */
function tryCaveFromCarved(rng: Rng, grid: CaveGrid, parent: Cave, radius: number, minCells: number): Attachment | null {
  if (!parent.carved) return null;
  const side = rng.pick(SIDES);
  const dir = DIRS[side];
  const start = wallCell(rng, parent.carved, side);
  if (!start) return null;
  const path = bentPath(rng, step(start, dir), dir);
  const last = path.cells[path.cells.length - 1] as Point;
  const d = path.dir;
  const cx = last.x + 0.5 + d.x * (radius + 1), cy = last.y + 0.5 + d.y * (radius + 1);
  if (!roomFor(grid, cx, cy, radius)) return null;
  const shape = caveBlob(rng, cx, cy, radius);
  if (shape.kind !== 'cave' || shape.cells.length < minCells) return null;
  // Case de la grotte dans l'axe du bout, la plus proche de la galerie.
  const axis = shape.cells.filter((c) => (d.x === 0 ? c.x === last.x : c.y === last.y));
  if (axis.length === 0) return null;
  const front = axis.reduce((best, c) => (c.x * d.x + c.y * d.y < best.x * d.x + best.y * d.y ? c : best));
  const target = step(last, d);
  const sx = target.x - front.x, sy = target.y - front.y;
  const cells = shape.cells.map((c) => ({ x: c.x + sx, y: c.y + sy }));
  if (cells.length < minCells) return null;
  const parts = [{ tag: 'door' as const, cells: [start] }, { tag: 'corridor' as const, cells: path.cells }, { tag: 'cave' as const, cells }];
  if (!canLink(grid, parts, parent.key, null, path.cells.length - 1)) return null;
  return {
    child: { cells, cx: cx + sx, cy: cy + sy, r: radius },
    link: { kind: 'gallery', corridor: path.cells, doors: [{ at: start, orientation: orientationOf(dir) }] },
  };
}

/**
 * Galerie de boucle entre une salle taillée et une grotte déjà posées : parmi les galeries possibles (depuis
 * chaque emplacement de porte, droites ou coudées une fois, 2 à 8 cases, bout face à une case de la grotte),
 * une tirée au hasard.
 */
function galleryLoop(rng: Rng, grid: CaveGrid, room: Cave, cave: Cave, nextOwner: () => number): DraftConnection | null {
  if (!room.carved) return null;
  const [lo, hi] = CORRIDOR_LENGTH;
  const found: { door: Point; dir: Point; cells: Point[] }[] = [];
  const tryPath = (door: Point, dir: Point, cells: Point[], d: Point) => {
    if (cells.length < lo || grid.ownerAt(step(cells[cells.length - 1] as Point, d)) !== cave.key) return;
    if (canLink(grid, [{ tag: 'door', cells: [door] }, { tag: 'corridor', cells }], room.key, cave.key, cells.length - 1)) found.push({ door, dir, cells: [...cells] });
  };
  for (const slot of shapeDoorSlots(room.carved)) {
    const dir = DIRS[slot.side];
    const cells: Point[] = [];
    for (let c = step(slot.at, dir); cells.length < hi && grid.open(c); c = step(c, dir)) {
      cells.push(c);
      tryPath(slot.at, dir, cells, dir);
      for (const turn of [{ x: dir.y, y: dir.x }, { x: -dir.y, y: -dir.x }]) {
        const bent = [...cells];
        for (let b = step(c, turn); bent.length < hi && grid.open(b); b = step(b, turn)) {
          bent.push(b);
          tryPath(slot.at, dir, bent, turn);
        }
      }
    }
  }
  if (found.length === 0) return null;
  const pick = rng.pick(found);
  const door: DraftDoor = { at: pick.door, orientation: orientationOf(pick.dir) };
  grid.put(pick.cells, nextOwner());
  grid.put([pick.door], nextOwner());
  return { a: room.key, b: cave.key, kind: 'gallery', doors: [door], corridor: pick.cells, isLoop: true };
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
