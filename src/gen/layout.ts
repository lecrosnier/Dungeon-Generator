import { OPPOSITE_SIDE, pointKey, rectCells, sameRect, type Point, type Rect, type Side } from '../core/geometry';
import type { CarvedShapeKind, EntrancePosition, GenerationParams, RoomShape } from '../core/model';
import { makeShape, shapeCells, shapeDoorSlots, translateShape } from '../core/shapes';
import type { Rng } from '../core/rng';
import type { ConnectionKind, DraftLinkKind, KindChooser } from './connectionKind';
import { FloorMap } from './floormap';
import { CORRIDOR_LENGTH } from './constants';
import { BigRoomPlanner } from './big';
import { linkBetween } from './loops';
import type { Band } from './building/footprint';

export interface DraftRoom {
  /** Ordre de création (entrée = 0). */
  key: number;
  shape: RoomShape;
  isEntrance: boolean;
  /** Galerie d'un plan symétrique (traitée comme une salle). */
  gallery?: true;
  /** Cour d'une emprise en U (salle d'entrée, spec §6 ter). */
  court?: true;
  /** Cage d'escalier d'un plan symétrique (salle à une porte). */
  stairs?: true;
}

export interface DraftDoor {
  at: Point;
  /** 'h' : porte dans un mur horizontal (côté n/s) ; 'v' : mur vertical (e/w). */
  orientation: 'h' | 'v';
  outside?: true;
  /** Type imposé par le plan (porte d'une pièce secrète, spec §5.4), que le tirage des types ne change pas. */
  forced?: 'secret';
}

export interface DraftConnection {
  a: number;
  b: number;
  kind: DraftLinkKind;
  /**
   * Direct : la porte commune ; couloir : porte côté `a` puis porte côté `b` ; galerie : la porte côté
   * salle taillée ; boyau et open : aucune.
   */
  doors: DraftDoor[];
  /** Cases du couloir (ou du boyau) dans l'ordre du chemin, portes exclues. */
  corridor?: Point[];
  /** `cave` : le couloir est un boyau (3b §5.1). */
  corridorStyle?: 'cave';
  isLoop: boolean;
}

export interface Draft {
  bounds: Rect;
  map: FloorMap;
  rooms: DraftRoom[];
  connections: DraftConnection[];
  /**
   * Porte extérieure ; sans `outside` (niveau d'un bâtiment hors du rez-de-chaussée), simple repère du bas de l'axe,
   * jamais posé comme porte.
   */
  entranceDoor: DraftDoor;
  /** Clés des grandes salles posées (présent seulement si des grandes salles sont demandées). */
  bigRooms?: number[];
  /** Vides d'un plan symétrique : massifs et vides sans explication (recopiés dans `Level.features`). */
  features?: { kind: 'solid' | 'void'; rect: Rect }[];
  /**
   * Plan symétrique (interne, non recopié dans le niveau), dans le repère du plan tourné : bord d'entrée
   * (`side`), coordonnée de l'axe (colonne si l'entrée est au nord ou au sud, rangée sinon), rectangles bâtis de
   * l'emprise, tous les vides (dessinés ou non) et, parmi eux, les vides sans explication (`empty`,
   * ni salle ni dessin) ; `relaxed` : portes posées aux
   * règles relâchées (dernier recours : rare, environ 1 plan sur 4000, même sans cage d'escalier imposée) ;
   * `bands` : bandes de l'emprise, dans le repère canonique (recopiées dans `Level.building`).
   */
  building?: { axis: number; side: Side; bands: Band[]; footprint: Rect[]; voids: Rect[]; empty: Rect[]; relaxed?: true };
}

const ROOM_SIZE = [3, 8] as const;
const ENTRANCE_SIZE = [3, 6] as const;
export const BEND_PROBABILITY = 0.5;
const CENTER_JITTER = 2;
const TRIES_PER_ROOM = 60;
const TRIES_PER_PARENT = 20;
/** Grandes salles : parents essayés (du plus profond au moins profond) et essais par parent et par type de connexion. */
const BIG_PARENTS = 4;
const BIG_TRIES = 20;
/** Côté moyen d'une grande salle, pour agrandir la zone de travail (aire ajoutée ≈ côté²). */
const BIG_MEAN_SIDE = { large: 12, xlarge: 17.5 } as const;

type ShapeKind = CarvedShapeKind;
/** Proportions du mode Variées (§5.1) : rectangle 50 %, ronde 15 %, octogonale 15 %, L 10 %, croix 10 %. */
const VARIED_KINDS: readonly ShapeKind[] = ['rect', 'round', 'octagon', 'ell', 'cross'];
const VARIED_WEIGHTS: readonly number[] = [50, 15, 15, 10, 10];
/** Sans la ronde : quand le nombre de salles rondes est imposé, seules les salles « dues » sont rondes. */
const VARIED_NO_ROUND = {
  kinds: VARIED_KINDS.filter((k) => k !== 'round'),
  weights: VARIED_WEIGHTS.filter((_, i) => VARIED_KINDS[i] !== 'round'),
};
/** Part de la croissance sur laquelle les salles rondes imposées sont réparties (le reste sert au rattrapage). */
const ROUND_SPAN = 2 / 3;

/**
 * Choix de la forme de chaque essai (§5.2, §5.4). Tous les tirages de forme se font sur le sous-flux
 * `shapes` (créé une fois par tentative de croissance) : le flux `layout` garde, en mode Rectangulaires
 * sans salles rondes imposées, exactement sa suite de tirages.
 */
export class ShapePicker {
  readonly rng: Rng;
  private readonly varied: boolean;
  private readonly requested: number | null;
  private readonly roomCount: number;
  /** Salles rondes posées dans cette tentative. */
  rounds = 0;

  constructor(rng: Rng, params: GenerationParams) {
    this.rng = rng;
    // Mixte : les salles taillées prennent les formes Variées (3b §5.3).
    this.varied = params.roomShapes === 'varied' || params.roomShapes === 'mixed';
    this.requested = params.roundRooms === 'auto' ? null : params.roundRooms;
    this.roomCount = params.roomCount;
  }

  /**
   * Une salle ronde est « due » pour la salle d'indice `index` (ordre de croissance, entrée = 0) si le
   * compte posé est en retard sur une répartition régulière sur les deux premiers tiers de la croissance,
   * round(N × (index + 1) / ⌈2/3 × nombre de salles⌉) : les rondes sont étalées, et une ronde ratée reste
   * due pour les salles suivantes, avec le dernier tiers comme marge de rattrapage.
   */
  private due(index: number): boolean {
    if (this.requested === null || this.rounds >= this.requested) return false;
    const span = Math.max(1, Math.ceil(this.roomCount * ROUND_SPAN));
    return this.rounds < Math.round((this.requested * (index + 1)) / span);
  }

  /** Une salle ronde imposée est-elle due pour la salle d'indice `index` ? (aucun tirage) */
  roundDue(index: number): boolean {
    return this.due(index);
  }

  /**
   * Genre de forme de l'essai `tryIndex` pour la salle d'indice `index` : ronde sur la première moitié
   * des essais d'un parent si elle est due (sur des essais alternés, un rectangle passe presque toujours
   * à l'essai suivant et la ronde n'a qu'une chance), puis forme du mode.
   */
  kindFor(index: number, tryIndex: number): ShapeKind {
    if (tryIndex < TRIES_PER_PARENT / 2 && this.due(index)) return 'round';
    if (!this.varied) return 'rect';
    const { kinds, weights } = this.requested === null ? { kinds: VARIED_KINDS, weights: VARIED_WEIGHTS } : VARIED_NO_ROUND;
    return this.rng.weighted(kinds, weights);
  }
}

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

/**
 * Côté de la zone de travail carrée (30 ≈ surface moyenne d'une salle 3–8) ; chaque grande salle demandée
 * ajoute l'aire d'une grande salle moyenne (côté²), avec la même marge. Sans grande salle : inchangé.
 */
export function workAreaSide(roomCount: number, bigRooms = 0, bigRoomSize: 'large' | 'xlarge' = 'large'): number {
  const big = bigRooms > 0 ? bigRooms * BIG_MEAN_SIDE[bigRoomSize] ** 2 * 3 : 0;
  return Math.max(24, Math.round(Math.sqrt(roomCount * 30 * 3 + big)));
}

export const step = (p: Point, d: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });
export const orientationOf = (d: Point): 'h' | 'v' => (d.y !== 0 ? 'h' : 'v');
export const sideOf = (d: Point): Side => (d.y < 0 ? 'n' : d.y > 0 ? 's' : d.x > 0 ? 'e' : 'w');

/** Emplacements de porte du côté `side` situés sur la ligne extérieure du rectangle englobant. */
function outerSlots(shape: RoomShape, side: Side): Point[] {
  const r = shape.rect;
  const line = { n: (p: Point) => p.y === r.y - 1, s: (p: Point) => p.y === r.y + r.h, e: (p: Point) => p.x === r.x + r.w, w: (p: Point) => p.x === r.x - 1 }[side];
  return shapeDoorSlots(shape).filter((d) => d.side === side && line(d.at)).map((d) => d.at);
}

/**
 * Case de mur tirée parmi les emplacements de porte du côté `side` de la forme (un seul tirage ;
 * pour un rectangle : position uniforme le long du côté, hors coins). Null si le côté n'en a aucun.
 * `outer` : seulement ceux de la ligne extérieure du rectangle englobant (porte sur le bord de la zone),
 * ce qui ne retire rien pour un rectangle.
 */
export function wallCell(rng: Rng, shape: RoomShape, side: Side, outer = false): Point | null {
  const slots = outer ? outerSlots(shape, side) : shapeDoorSlots(shape).filter((d) => d.side === side).map((d) => d.at);
  if (slots.length === 0) return null;
  return slots[rng.int(0, slots.length - 1)] as Point;
}

/** Salle rectangulaire w×h commençant juste après `door` dans la direction `dir` et couvrant sa ligne/colonne. */
function rectBeyond(rng: Rng, door: Point, dir: Point, w: number, h: number): RoomShape {
  const first = step(door, dir);
  if (dir.y !== 0) {
    return { kind: 'rect', rect: { x: door.x - rng.int(0, w - 1), y: dir.y < 0 ? first.y - h + 1 : first.y, w, h } };
  }
  return { kind: 'rect', rect: { x: dir.x < 0 ? first.x - w + 1 : first.x, y: door.y - rng.int(0, h - 1), w, h } };
}

/**
 * Forme non rectangulaire placée au-delà de `door`, vers `side` : un de ses emplacements de porte du
 * côté qui fait face à la porte (tiré sur le flux des formes) coïncide avec `door`. Seuls les emplacements
 * de la ligne extérieure du rectangle englobant sont retenus (pas le fond d'une encoche de L ou de croix) :
 * toute la salle est alors au-delà de la porte, comme un rectangle, et ne peut toucher son propre couloir.
 */
export function shapeBeyond(srng: Rng, shape: RoomShape, door: Point, side: Side): RoomShape | null {
  const slots = outerSlots(shape, OPPOSITE_SIDE[side]);
  if (slots.length === 0) return null;
  const at = slots[srng.int(0, slots.length - 1)] as Point;
  return translateShape(shape, door.x - at.x, door.y - at.y);
}

/**
 * Salle d'entrée et sa porte extérieure. Rectangle : tailles et position sur le flux `layout` (inchangé).
 * Autre genre (mode Variées, ou ronde due) : forme tirée sur le flux des formes, position et porte sur
 * `layout` ; au bord, la porte est sur la ligne extérieure du rectangle englobant, face au bord.
 */
export function placeEntrance(
  rng: Rng,
  map: FloorMap,
  entrance: EntrancePosition,
  shapes: ShapePicker,
): { room: RoomShape; door: DraftDoor } {
  const b = map.bounds;
  const kind = shapes.kindFor(0, 0);
  // Formes autres que rectangle : tailles habituelles du genre (§5.2), pas celles de l'entrée rectangulaire.
  const model = kind === 'rect' ? null : makeShape(kind, shapes.rng, 9);
  const w = model ? model.rect.w : rng.int(ENTRANCE_SIZE[0], ENTRANCE_SIZE[1]);
  const h = model ? model.rect.h : rng.int(ENTRANCE_SIZE[0], ENTRANCE_SIZE[1]);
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
  const shape: RoomShape = model ? translateShape(model, room.x, room.y) : { kind: 'rect', rect: room };
  // Bord : la case de mur du côté du bord est la case de marge, face à la salle.
  const at = wallCell(rng, shape, side, entrance !== 'center');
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

/**
 * Un essai de salle fille accrochée à `parent` ; null si la règle d'écart ou la zone est violée.
 * Rectangle : suite de tirages historique sur `rng`. Autre genre : la forme et l'emplacement de porte
 * qui reçoit la porte sont tirés sur `srng`, côté, porte du parent et couloir restant sur `rng`.
 * `given` : forme déjà tirée (grande salle), placée comme une forme non rectangulaire ; `shapeKind` et
 * `maxSize` sont alors ignorés.
 */
function tryPlace(
  rng: Rng,
  srng: Rng,
  map: FloorMap,
  parent: RoomShape,
  kind: ConnectionKind,
  maxSize: number,
  shapeKind: ShapeKind,
  given?: RoomShape,
): Placement | null {
  const side = rng.pick(SIDES);
  const isRect = !given && shapeKind === 'rect';
  const w = isRect ? rng.int(ROOM_SIZE[0], maxSize) : 0;
  const h = isRect ? rng.int(ROOM_SIZE[0], maxSize) : 0;
  // Les autres formes vont de 5 à 9 : leur borne suit celle des rectangles, décalée d'une case (9 → 5).
  const model = isRect ? null : (given ?? makeShape(shapeKind, srng, maxSize + 1));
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
  const room = model ? shapeBeyond(srng, model, last, sideOf(dir)) : rectBeyond(rng, last, dir, w, h);
  if (!room) return null;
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
  const draft = grow(rng, params, { x: 0, y: 0, w: side, h: side }, kinds, null);
  if (!draft) throw new Error('unreachable');
  return draft;
}

/**
 * Croissance dans la zone de travail `bounds` autour de zones imposées (multi-niveaux §5.4) : une salle amorce
 * ordinaire sur chaque zone (sur l'arrivée, c'est l'entrée), chaque amorce reliée au reste par des salles qui
 * grandissent l'une vers l'autre, puis la croissance habituelle. Null si une amorce ne se loge pas ou ne se
 * relie pas.
 */
export function growLayoutAround(rng: Rng, params: GenerationParams, bounds: Rect, kinds: KindChooser, plant: Plant): Draft | null {
  return grow(rng, params, bounds, kinds, plant);
}

function grow(rng: Rng, params: GenerationParams, bounds: Rect, kinds: KindChooser, plant: Plant | null): Draft | null {
  const map = new FloorMap(bounds, undefined, plant?.floorIn);
  // Sous-flux des formes : créé une fois par tentative ; `fork` ne consomme rien sur `rng`.
  const shapes = new ShapePicker(rng.fork('shapes'), params);
  // Grandes salles : sous-flux créé seulement si elles sont demandées (big=0 : aucun tirage nouveau).
  const big = params.bigRooms > 0 ? new BigRoomPlanner(rng.fork('big'), params) : null;
  const bigMode = params.roomShapes === 'varied' ? 'varied' : 'rect';
  const rooms: DraftRoom[] = [];
  const connections: DraftConnection[] = [];
  const degree: number[] = [];
  const exhausted: boolean[] = [];
  /** Profondeur dans l'arbre de croissance (entrée = 0). */
  const depth: number[] = [];
  /** Composante de chaque salle (clé de sa salle amorce ; 0 : celle de l'entrée). */
  const comp: number[] = [];
  const bigKeys: number[] = [];
  let budget = params.roomCount * TRIES_PER_ROOM;
  /** Pièces rondes des colimaçons : hors du nombre de salles. */
  let cages = 0;
  /** Pièce d'un colimaçon déjà reliée : sa seule porte est posée (multi-niveaux §6.1 bis). */
  const closed = (key: number): boolean => rooms[key]?.stairs === true && (degree[key] ?? 0) >= 1;
  /** Salle sans parent : entrée, amorce ou pièce d'un colimaçon (`stairs`). */
  const root = (shape: RoomShape, stairs = false): void => {
    const key = rooms.length;
    rooms.push(stairs ? { key, shape, isEntrance: key === 0, stairs: true } : { key, shape, isEntrance: key === 0 });
    if (stairs) cages++;
    degree[key] = 0;
    exhausted[key] = false;
    depth[key] = 0;
    comp[key] = key;
  };
  let entranceDoor: DraftDoor;
  const arrival = plant?.arrival ? plant.zones[0] : undefined;
  if (!arrival) {
    // Zone imposée trop petite pour la salle d'entrée (jusqu'à 9 cases, marge et décalage au centre compris).
    if (plant && Math.min(bounds.w, bounds.h) < ENTRANCE_AREA) return null;
    const entrance = placeEntrance(rng, map, params.entrance, shapes);
    if (entrance.room.kind === 'round') shapes.rounds++;
    root(entrance.room);
    entranceDoor = entrance.door;
  } else {
    // Arrivée par l'escalier : repère sans porte extérieure.
    entranceDoor = { at: { x: arrival.x, y: arrival.y }, orientation: 'h' };
  }

  const commit = (parent: DraftRoom, kind: ConnectionKind, placement: Placement): number => {
    map.place(placement.floor, placement.doors.map((d) => d.at));
    kinds.record(kind);
    if (placement.room.kind === 'round') shapes.rounds++;
    const key = rooms.length;
    rooms.push({ key, shape: placement.room, isEntrance: false });
    degree[parent.key] = (degree[parent.key] ?? 0) + 1;
    degree[key] = 1;
    exhausted[key] = false;
    depth[key] = (depth[parent.key] ?? 0) + 1;
    comp[key] = comp[parent.key] ?? 0;
    const connection: DraftConnection = { a: parent.key, b: key, kind, doors: placement.doors, isLoop: false };
    if (placement.corridor) connection.corridor = placement.corridor;
    connections.push(connection);
    return key;
  };

  /**
   * Grande salle : essayée sur les salles posées les plus profondes (au plus `BIG_PARENTS`), tous tirages sur
   * le flux `big` (le type de connexion reste sur celui des types). Faux si elle ne se loge pas.
   */
  const placeBig = (planner: BigRoomPlanner): boolean => {
    const brng = planner.stream;
    let candidates = rooms.filter((r) => !exhausted[r.key] && !closed(r.key));
    for (let n = 0; n < BIG_PARENTS && candidates.length > 0; n++) {
      const parent = planner.pickParent(candidates, (k) => depth[k] ?? 0);
      for (const kind of kinds.next()) {
        for (let i = 0; i < BIG_TRIES; i++) {
          const placement = tryPlace(brng, brng, map, parent.shape, kind, ROOM_SIZE[1], 'rect', planner.shape(bigMode));
          if (!placement) continue;
          bigKeys.push(commit(parent, kind, placement));
          planner.accept();
          return true;
        }
      }
      candidates = candidates.filter((r) => r.key !== parent.key);
    }
    return false;
  };

  if (plant) {
    // Colimaçons : leurs pièces rondes d'abord, pour qu'aucune amorce ne les recouvre.
    const spirals = new Map<Rect, RoomShape>();
    for (const z of plant.zones) {
      if (!plant.spirals?.some((s) => sameRect(s, z))) continue;
      const cage = spiralCage(z, (cells) => map.canPlace(cells, []));
      if (!cage) continue;
      map.place(shapeCells(cage), []);
      spirals.set(z, cage);
    }
    // Amorces : une salle ordinaire sur chaque zone que rien ne couvre encore (entrée comprise).
    for (const z of plant.zones) {
      const cage = spirals.get(z);
      if (cage) {
        root(cage, true);
        continue;
      }
      if (rooms.some((r) => coversRect(r.shape, z))) continue;
      const shape = seedRoom(rng, shapes, map, z, plant.minSide ?? SEED_MIN_SIDE, rooms.length);
      if (!shape) return null;
      map.place(shapeCells(shape), []);
      if (shape.kind === 'round') shapes.rounds++;
      root(shape);
    }
    for (const r of rooms) if (r.key !== 0 && comp[r.key] === r.key && !bridge(r.key)) return null;
  }

  while (rooms.length - cages < params.roomCount && budget > 0) {
    // Grande salle due : à défaut de se loger, une salle normale prend sa place.
    if (big && big.wantsBig(rooms.length) && placeBig(big)) continue;
    // Les salles peu connectées sont favorisées, pour un plan ramifié plutôt qu'une chaîne ;
    // une salle qui a déjà épuisé ses essais n'est plus choisie (la place ne fait que diminuer).
    const weights = rooms.map((r) => (exhausted[r.key] || closed(r.key) ? 0 : 1 / (1 + (degree[r.key] ?? 0))));
    if (!weights.some((w) => w > 0)) break;
    const parent = rng.weighted(rooms, weights);
    let placed: { kind: ConnectionKind; placement: Placement } | null = null;
    for (const kind of kinds.next()) {
      for (let i = 0; i < TRIES_PER_PARENT && budget > 0 && !placed; i++) {
        budget--;
        // Taille maximale réduite au fil des essais : les petites salles se glissent là où les grandes échouent.
        const maxSize = ROOM_SIZE[1] - Math.floor((i * (ROOM_SIZE[1] - ROOM_SIZE[0])) / TRIES_PER_PARENT);
        const shapeKind = shapes.kindFor(rooms.length, i);
        const placement = tryPlace(rng, shapes.rng, map, parent.shape, kind, maxSize, shapeKind);
        if (placement) placed = { kind, placement };
      }
      if (placed) break;
    }
    if (!placed) {
      exhausted[parent.key] = true;
      continue;
    }
    commit(parent, placed.kind, placed.placement);
  }

  const draft: Draft = { bounds, map, rooms, connections, entranceDoor };
  if (big) draft.bigRooms = bigKeys;
  return draft;

  /**
   * Relie la composante de l'amorce `seed` à celle de l'entrée : liaison directe ou couloir dès que deux de leurs
   * salles le permettent, sinon une salle de plus, posée depuis la salle (d'un côté ou de l'autre) la plus proche
   * de l'autre composante, là où elle s'en approche le plus. Faux si plus rien ne rapproche les deux composantes.
   */
  function bridge(seed: number): boolean {
    const members = (c: number) => rooms.filter((r) => comp[r.key] === c).map((r) => r.key);
    const centre = (sh: RoomShape) => ({ x: sh.rect.x + sh.rect.w / 2, y: sh.rect.y + sh.rect.h / 2 });
    const gap = (sh: RoomShape, others: readonly number[]) => {
      const c = centre(sh);
      return Math.min(...others.map((o) => { const d = centre((rooms[o] as DraftRoom).shape); return Math.hypot(d.x - c.x, d.y - c.y); }));
    };
    const dead = new Set<number>();
    let fresh: number | null = null;
    for (let n = 0; ; n++) {
      const main = members(0), other = members(seed);
      for (const a of main) {
        for (const b of other) {
          if ((fresh !== null && a !== fresh && b !== fresh) || closed(a) || closed(b)) continue;
          const link = linkBetween(map, (rooms[a] as DraftRoom).shape, (rooms[b] as DraftRoom).shape, JOIN_ORDER);
          if (!link) continue;
          map.place(link.corridor ?? [], link.doors.map((d) => d.at));
          kinds.record(link.kind);
          const connection: DraftConnection = { a, b, kind: link.kind, doors: link.doors, isLoop: false };
          if (link.corridor) connection.corridor = link.corridor;
          connections.push(connection);
          degree[a] = (degree[a] ?? 0) + 1;
          degree[b] = (degree[b] ?? 0) + 1;
          for (const k of other) comp[k] = 0;
          return true;
        }
      }
      if (n >= BRIDGE_ROOMS) return false;
      const far = (k: number) => gap((rooms[k] as DraftRoom).shape, comp[k] === 0 ? other : main);
      const candidates = [...main, ...other].filter((k) => !dead.has(k) && !closed(k)).sort((p, q) => far(p) - far(q) || p - q);
      fresh = null;
      for (const k of candidates) {
        const parent = rooms[k] as DraftRoom;
        const targets = comp[k] === 0 ? other : main;
        let best: { kind: ConnectionKind; placement: Placement; d: number } | null = null;
        for (let i = 0; i < TRIES_PER_PARENT; i++) {
          const kind = kinds.next()[0];
          const maxSize = ROOM_SIZE[1] - Math.floor((i * (ROOM_SIZE[1] - ROOM_SIZE[0])) / TRIES_PER_PARENT);
          const placement = tryPlace(rng, shapes.rng, map, parent.shape, kind, maxSize, shapes.kindFor(rooms.length, i));
          if (!placement) continue;
          const d = gap(placement.room, targets);
          if (d < far(k) && (!best || d < best.d)) best = { kind, placement, d };
        }
        if (best) {
          fresh = commit(parent, best.kind, best.placement);
          break;
        }
        dead.add(k);
      }
      if (fresh === null) return false;
    }
  }
}

/**
 * Zones imposées d'un niveau d'une pile (multi-niveaux §5.4), dans le repère de la zone de travail, déjà
 * regroupées (`clusterZones`). Chacune est couverte par une salle (ou grotte) ordinaire. `arrival` : la première
 * zone est l'arrivée par l'escalier, sa salle est l'entrée et le niveau n'a pas de porte extérieure ; sinon
 * l'entrée est posée comme d'habitude. `minSide` : côté minimal d'une salle amorce (4 par défaut).
 */
export interface Plant {
  zones: Rect[];
  arrival: boolean;
  minSide?: number;
  /**
   * Zones de colimaçon (multi-niveaux §6.1 bis) : celles de `zones` restées seules au regroupement reçoivent une
   * pièce ronde dédiée (`spiralCage`), salle `stairs` à une seule porte, hors du nombre de salles.
   */
  spirals?: Rect[];
  /** Sol posé seulement dans ces rectangles (emprise d'un bâtiment, génération de secours). */
  floorIn?: Rect[];
}

/** Côté minimal d'une salle amorce : la zone 3×3 et au moins une case autour d'un côté. */
const SEED_MIN_SIDE = 4;
const SEED_TRIES = 30;
/** Salles posées au plus pour relier une amorce. */
const BRIDGE_ROOMS = 40;
const JOIN_ORDER: readonly ConnectionKind[] = ['direct', 'corridor'];
/** Côté minimal d'une zone de travail où poser la salle d'entrée et sa porte extérieure. */
const ENTRANCE_AREA = 15;
/** Moins de cases que ceci entre deux zones : une seule salle les couvre. */
const ZONE_GAP = 3;

/**
 * Regroupe les zones trop proches pour être couvertes par des salles distinctes (moins de 3 cases entre elles)
 * en leur rectangle englobant, jusqu'à stabilité ; le groupe de la première zone reste le premier.
 */
export function clusterZones(zones: readonly Rect[]): Rect[] {
  const out = zones.map((z) => ({ ...z }));
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length && !merged; j++) {
        const a = out[i] as Rect, b = out[j] as Rect;
        const gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
        const gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
        if (Math.max(gx, gy) >= ZONE_GAP) continue;
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
        out.splice(j, 1);
        merged = true;
      }
    }
  }
  return out;
}

/**
 * Pièce ronde d'un colimaçon sur la zone `z` (multi-niveaux §6.1 bis) : ronde de 5 cases qui couvre la zone et une
 * case autour (ses emplacements de porte, au milieu des côtés, sont hors de l'anneau d'une case de la zone), sinon
 * ronde de 3 (la zone même) ; la première que `fits` accepte, sinon null.
 */
export function spiralCage(z: Rect, fits: (cells: Point[]) => boolean): RoomShape | null {
  for (const m of [1, 0]) {
    const shape: RoomShape = { kind: 'round', rect: { x: z.x - m, y: z.y - m, w: z.w + 2 * m, h: z.h + 2 * m } };
    if (fits(shapeCells(shape))) return shape;
  }
  return null;
}

/** Le sol de la forme couvre-t-il tout le rectangle ? */
export function coversRect(shape: RoomShape, z: Rect): boolean {
  const cells = new Set(shapeCells(shape).map(pointKey));
  return rectCells(z).every((c) => cells.has(pointKey(c)));
}

/**
 * Salle amorce couvrant la zone `z` : forme du mode (tirée comme celle de la salle d'indice `index`), placée au
 * hasard parmi les positions qui couvrent la zone, sinon rectangle de `minSide` à 8 cases de côté (au moins la
 * zone) ; taille réduite au fil des essais. Null si rien ne se loge.
 */
function seedRoom(rng: Rng, shapes: ShapePicker, map: FloorMap, z: Rect, minSide: number, index: number): RoomShape | null {
  for (let i = 0; i < SEED_TRIES; i++) {
    const maxSize = ROOM_SIZE[1] - Math.floor((i * (ROOM_SIZE[1] - minSide)) / SEED_TRIES);
    const kind = shapes.kindFor(index, i);
    if (kind !== 'rect') {
      const model = makeShape(kind, shapes.rng, maxSize + 1);
      const fits: RoomShape[] = [];
      for (let ty = z.y + z.h - model.rect.h; ty <= z.y; ty++) {
        for (let tx = z.x + z.w - model.rect.w; tx <= z.x; tx++) {
          const sh = translateShape(model, tx, ty);
          if (coversRect(sh, z)) fits.push(sh);
        }
      }
      if (fits.length > 0) {
        const sh = rng.pick(fits);
        if (map.canPlace(shapeCells(sh), [])) return sh;
      }
    }
    const w = Math.max(z.w, rng.int(minSide, maxSize)), h = Math.max(z.h, rng.int(minSide, maxSize));
    const sh: RoomShape = { kind: 'rect', rect: { x: z.x - rng.int(0, w - z.w), y: z.y - rng.int(0, h - z.h), w, h } };
    if (map.canPlace(shapeCells(sh), [])) return sh;
  }
  return null;
}
