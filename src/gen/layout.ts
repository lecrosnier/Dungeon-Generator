import type { Point, Rect, Side } from '../core/geometry';
import type { CarvedShapeKind, EntrancePosition, GenerationParams, RoomShape } from '../core/model';
import { makeShape, shapeCells, shapeDoorSlots, translateShape } from '../core/shapes';
import type { Rng } from '../core/rng';
import type { ConnectionKind, DraftLinkKind, KindChooser } from './connectionKind';
import { FloorMap } from './floormap';
import { CORRIDOR_LENGTH } from './constants';
import { BigRoomPlanner } from './big';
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
const OPPOSITE: Record<Side, Side> = { n: 's', s: 'n', e: 'w', w: 'e' };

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
  const slots = outerSlots(shape, OPPOSITE[side]);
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
  const bounds: Rect = { x: 0, y: 0, w: side, h: side };
  const map = new FloorMap(bounds);
  // Sous-flux des formes : créé une fois par tentative ; `fork` ne consomme rien sur `rng`.
  const shapes = new ShapePicker(rng.fork('shapes'), params);
  // Grandes salles : sous-flux créé seulement si elles sont demandées (big=0 : aucun tirage nouveau).
  const big = params.bigRooms > 0 ? new BigRoomPlanner(rng.fork('big'), params) : null;
  const bigMode = params.roomShapes === 'varied' ? 'varied' : 'rect';
  const entrance = placeEntrance(rng, map, params.entrance, shapes);
  if (entrance.room.kind === 'round') shapes.rounds++;
  const rooms: DraftRoom[] = [{ key: 0, shape: entrance.room, isEntrance: true }];
  const connections: DraftConnection[] = [];
  const degree: number[] = [0];
  const exhausted: boolean[] = [false];
  /** Profondeur dans l'arbre de croissance (entrée = 0). */
  const depth: number[] = [0];
  const bigKeys: number[] = [];
  let budget = params.roomCount * TRIES_PER_ROOM;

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
    let candidates = rooms.filter((r) => !exhausted[r.key]);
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

  while (rooms.length < params.roomCount && budget > 0) {
    // Grande salle due : à défaut de se loger, une salle normale prend sa place.
    if (big && big.wantsBig(rooms.length) && placeBig(big)) continue;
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

  const draft: Draft = { bounds, map, rooms, connections, entranceDoor: entrance.door };
  if (big) draft.bigRooms = bigKeys;
  return draft;
}
