import { pointKey, type Point, type Rect } from '../core/geometry';
import type { Level, Room } from '../core/model';
import { Rng } from '../core/rng';
import { shapeBounds, shapeCells } from '../core/shapes';
import { buildGeometry } from '../render/geometry';
import { pillarCenters, pillarFootprint } from '../render/parts/pillars';
import { labelRectAt } from '../render/parts/labels';
import { labelCells } from './label';
import { floorOwners, openingsOf } from './openings';
import type { StateId } from './ids';
import { PROP_TAG } from './tags';
import type { PropId, RecipeItem, Theme } from './types';

/**
 * Part des cases libres couverte par les objets, hors éléments `fill` (spec §6.1 ; réglée au point d'arrêt :
 * 25 % laissait des salles presque vides).
 */
export const DECOR_DENSITY = 0.5;

type Rot = 0 | 90 | 180 | 270;

/**
 * Objet posé, en coordonnées de cases : `(x, y)` est le coin haut gauche de l'empreinte posée, `w × h` sa
 * taille après rotation. `rot` est la rotation horaire du symbole, dessiné par défaut dos au mur nord
 * (face au sud) : 0 dos au nord, 90 dos à l'est, 180 dos au sud, 270 dos à l'ouest.
 */
export interface PlacedProp {
  prop: PropId;
  x: number;
  y: number;
  w: number;
  h: number;
  rot: Rot;
  roomId: number;
  /** État À l'abandon : objet renversé, tourné de `tilt` degrés (sens horaire) autour du centre de l'empreinte. */
  tilt?: number;
  /** Éclairage (étiquette `light`) : allumé (avec sa flamme) ou éteint ; non défini, il est allumé. */
  lit?: boolean;
  /** État Inondé : à demi immergé (palier 2, ligne de flottaison) ou sous l'eau (palier 3, pâli). */
  submerged?: 'half' | 'full';
}

/**
 * Empreinte de chaque objet du catalogue, à la rotation 0 : `w` le long du mur (ou de la rangée), `h` en
 * profondeur ; `smaller` : variante essayée quand l'empreinte ne tient pas.
 */
export const PROP_FOOTPRINT: Record<PropId, { w: number; h: number; smaller?: PropId }> = {
  'cargo-bale': { w: 2, h: 1, smaller: 'crate' },
  'moored-boat': { w: 3, h: 1, smaller: 'moored-boat-small' },
  'moored-boat-small': { w: 2, h: 1, smaller: 'bollard' },
  bollard: { w: 1, h: 1 },
  'dock-crane': { w: 1, h: 1 },
  'sail': { w: 4, h: 3, smaller: 'pennant' },
  'pennant': { w: 2, h: 1, smaller: 'pennant-small' },
  'cloth-roll': { w: 2, h: 1 },
  'printing-press': { w: 2, h: 2, smaller: 'hand-press' },
  'hand-press': { w: 1, h: 1 },
  'type-case': { w: 2, h: 1 },
  'ration-table': { w: 2, h: 1, smaller: 'table-small' },
  'leaflet-table': { w: 2, h: 1, smaller: 'leaflet-table-small' },
  'careened-hull': { w: 5, h: 2, smaller: 'small-hull' },
  'small-hull': { w: 2, h: 1 },
  'ship-ribs': { w: 2, h: 1 },
  'council-chart': { w: 4, h: 3, smaller: 'chart' },
  'chart': { w: 2, h: 1 },
  'ballot-box': { w: 1, h: 1 },
  'false-rack': { w: 3, h: 2, smaller: 'shelf' },
  altar: { w: 2, h: 1 },
  anvil: { w: 1, h: 1 },
  barrel: { w: 1, h: 1 },
  bedroll: { w: 1, h: 2 },
  bones: { w: 1, h: 1 },
  candles: { w: 1, h: 1 },
  carcass: { w: 2, h: 1, smaller: 'bones' },
  'cell-bars': { w: 2, h: 2, smaller: 'cell-bars-small' },
  'cell-bars-small': { w: 1, h: 1 },
  chains: { w: 1, h: 1 },
  chest: { w: 1, h: 1 },
  coffin: { w: 1, h: 2, smaller: 'coffin-niche' },
  coins: { w: 2, h: 2, smaller: 'coin-pile' },
  'coffin-niche': { w: 1, h: 1 },
  'table-small': { w: 1, h: 1 },
  'leaflet-table-small': { w: 1, h: 1 },
  'pennant-small': { w: 1, h: 1 },
  'coin-pile': { w: 1, h: 1 },
  crate: { w: 1, h: 1 },
  eggs: { w: 1, h: 1 },
  forge: { w: 2, h: 1 },
  grate: { w: 1, h: 1 },
  refuse: { w: 1, h: 1 },
  sarcophagus: { w: 1, h: 2, smaller: 'coffin' },
  scorch: { w: 2, h: 2 },
  shelf: { w: 2, h: 1 },
  skull: { w: 1, h: 1 },
  statue: { w: 1, h: 1 },
  table: { w: 3, h: 1, smaller: 'table-small' },
  'table-benches': { w: 3, h: 3, smaller: 'table' },
  throne: { w: 1, h: 1 },
  urn: { w: 1, h: 1 },
  valve: { w: 1, h: 1 },
  'weapon-rack': { w: 2, h: 1 },
  // état À l'abandon (spec §6.3) : tas de gravats et variantes brisées, à l'empreinte de l'objet intact
  rubble: { w: 1, h: 1 },
  'barrel-broken': { w: 1, h: 1 },
  'crate-broken': { w: 1, h: 1 },
  'statue-broken': { w: 1, h: 1 },
  'table-broken': { w: 3, h: 1 },
  'urn-broken': { w: 1, h: 1 },
  // objets de l'étape 5b (spec 5b §5)
  'torture-rack': { w: 1, h: 2 },
  brazier: { w: 1, h: 1 },
  desk: { w: 2, h: 1 },
  well: { w: 1, h: 1 },
  boulder: { w: 1, h: 1 },
  nest: { w: 2, h: 2, smaller: 'nest-small' },
  'nest-small': { w: 1, h: 1 },
  mushrooms: { w: 1, h: 1 },
  chasm: { w: 2, h: 2, smaller: 'chasm-small' },
  'chasm-small': { w: 1, h: 1 },
  crystals: { w: 1, h: 1 },
  pew: { w: 3, h: 1 },
  bed: { w: 1, h: 2, smaller: 'bedroll' },
  bookshelf: { w: 2, h: 1 },
  firepit: { w: 1, h: 1 },
  cage: { w: 1, h: 1 },
  totem: { w: 1, h: 1 },
  cauldron: { w: 1, h: 1 },
  'summoning-circle': { w: 3, h: 3, smaller: 'summoning-circle-small' },
  'summoning-circle-small': { w: 1, h: 1 },
  telescope: { w: 1, h: 1 },
  minecart: { w: 1, h: 1 },
  ore: { w: 1, h: 1 },
  'tool-rack': { w: 2, h: 1 },
  tree: { w: 1, h: 1 },
  fountain: { w: 2, h: 2, smaller: 'urn' },
  'round-table': { w: 3, h: 3, smaller: 'round-table-small' },
  'round-table-small': { w: 1, h: 1 },
  // stocks pleins et restes (spec lieux et états §11 point 6), à l'empreinte de l'objet
  'barrel-full': { w: 1, h: 1 },
  'barrel-remnant': { w: 1, h: 1 },
  'chest-full': { w: 1, h: 1 },
  'chest-remnant': { w: 1, h: 1 },
  'coin-pile-full': { w: 1, h: 1 },
  'coin-pile-remnant': { w: 1, h: 1 },
  'coins-full': { w: 2, h: 2 },
  'coins-remnant': { w: 2, h: 2 },
  'crate-full': { w: 1, h: 1 },
  'crate-remnant': { w: 1, h: 1 },
  'ore-full': { w: 1, h: 1 },
  'ore-remnant': { w: 1, h: 1 },
  'urn-full': { w: 1, h: 1 },
  'urn-remnant': { w: 1, h: 1 },
  // ajouts d'état (spec lieux et états §7) : butin et camp des monstres
  loot: { w: 1, h: 1 },
  flotsam: { w: 1, h: 1 },
  campfire: { w: 1, h: 1 },
  'fur-bedroll': { w: 1, h: 2 },
  // variantes cassées du mobilier (spec lieux et états §8), à l'empreinte de l'objet intact
  'bed-broken': { w: 1, h: 2 },
  'bookshelf-broken': { w: 2, h: 1 },
  'desk-broken': { w: 2, h: 1 },
  'minecart-broken': { w: 1, h: 1 },
  'pew-broken': { w: 3, h: 1 },
  'shelf-broken': { w: 2, h: 1 },
  'tool-rack-broken': { w: 2, h: 1 },
  'weapon-rack-broken': { w: 2, h: 1 },
  // grandes bibliothèques (spec bibliothèques) : lutrin, échelle de bibliothèque, pile de livres, globe
  lectern: { w: 1, h: 1 },
  'library-ladder': { w: 1, h: 1 },
  'book-pile': { w: 1, h: 1 },
  globe: { w: 1, h: 1 },
};

/**
 * Très grandes salles (spec 5a §6.1) : une salle de `casesLibres` cases libres strictes multiplie les nombres
 * tirés par `k = max(1, floor(casesLibres / 40))`.
 */
const CELLS_PER_FACTOR = 40;
/** Objets centraux uniques : jamais multipliés par le facteur de taille. */
const UNIQUE_CENTER: ReadonlySet<PropId> = new Set(['throne', 'altar', 'sarcophagus', 'summoning-circle', 'fountain', 'telescope']);

/** Règle `stacks` : petit côté de l'emprise (en cases) à partir duquel une bibliothèque est rangée en travées. */
export const STACKS_MIN_SIDE = 6;
/** Table de travail des travées et des salles de lecture. */
const STACKS_TABLE: PropId = 'table';
/**
 * Bonus des tables dans le choix d'une disposition : la première vaut plus que toute rangée qu'elle raccourcit, la
 * seconde (très grande salle) une quarantaine de cases de rayonnage.
 */
/** Bonus des rangées doubles (dos à dos) sur les rangées simples. */
const STACKS_DOUBLE_BONUS = 100;
const stacksTableBonus = (n: number): number => (n >= 1 ? 2000 : 0) + (n >= 2 ? 150 : 0);
/**
 * Grande bibliothèque : part des cases libres que rayonnages et tables peuvent couvrir (au-delà de `DECOR_DENSITY`,
 * les rayonnages étant l'objet de la salle).
 */
export const STACKS_DENSITY = 0.7;
/** À l'abandon, travées : part des rayonnages du bloc restés debout, part d'entre eux penchés, part des penchés cassés. */
const STACKS_RUIN_KEEP = 0.5;
const STACKS_RUIN_TILT = 0.8;
const STACKS_RUIN_BROKEN = 0.25;
/** Inclinaison des rayonnages penchés d'une bibliothèque à l'abandon (degrés, en valeur absolue). */
const STACKS_TILT = [10, 35] as const;
/** À l'abandon : inclinaison d'une échelle de bibliothèque tombée (degrés, en valeur absolue). */
const NOOK_LADDER_TILT = [50, 80] as const;
/** À l'abandon : part des piles de livres jetées n'importe où (sinon posées comme en activité). */
const NOOK_SCATTERED = 0.7;
/** Deux tables de travail : très grande salle dont le grand côté a au moins ce nombre de cases. */
const STACKS_TWO_TABLES = 14;
/** Variantes d'une grande bibliothèque : travées (table à un bout) ou salle de lecture (table au centre). */
export type StacksVariant = 'aisles' | 'reading';

/** Objets d'appoint d'une grande bibliothèque (`placeNooks`). */
const NOOK_PROPS: ReadonlySet<PropId> = new Set(['lectern', 'library-ladder', 'book-pile', 'globe']);
/** Objets d'appoint multipliés dans une très grande salle (la moitié du facteur de taille) ; le globe non. */
const NOOK_FILLERS: ReadonlySet<PropId> = new Set(['lectern', 'library-ladder', 'book-pile']);
/** Seuls la grille d'égout et les débris flottants (Inondé) se posent dans l'eau. */
const BOATS = new Set(['moored-boat', 'moored-boat-small']);
const WATER_PROPS: ReadonlySet<PropId> = new Set(['grate', 'flotsam']);
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const SIDE_VEC = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] } as const;
/** Rotation d'un objet dos au mur de ce côté. */
const SIDE_ROT = { n: 0, e: 90, s: 180, w: 270 } as const;

interface Candidate extends Rect {
  rot: Rot;
}

const oriented = (prop: PropId, rot: Rot): { w: number; h: number } => {
  const fp = PROP_FOOTPRINT[prop]!;
  return rot === 90 || rot === 270 ? { w: fp.h, h: fp.w } : { w: fp.w, h: fp.h };
};

/** Au moins une case libre entre les deux empreintes (diagonales comprises). */
const apart = (a: Rect, b: Rect): boolean => a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y;

/** Cases (entières) touchées par un rectangle quelconque (cartouche). */
export const touchedCells = (r: Rect): Point[] => {
  const out: Point[] = [];
  for (let y = Math.floor(r.y); y < Math.ceil(r.y + r.h); y++) for (let x = Math.floor(r.x); x < Math.ceil(r.x + r.w); x++) out.push({ x, y });
  return out;
};

const rectCellsOf = (r: Rect): Point[] => {
  const out: Point[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push({ x, y });
  return out;
};

/**
 * Placeur d'une salle : cases libres, allée de circulation, densité. `occupied` : cases déjà prises par
 * d'autres objets (gravats posés après le décor), traitées comme des objets déjà posés. `keepFree` : cases
 * interdites aux objets dans tous les cas, repli compris, mais praticables (zones d'escalier et leurs abords,
 * numéro déplacé ; spec multi-niveaux §7).
 */
function placementGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x - b.x - b.w + 1, b.x - a.x - a.w + 1);
  const dy = Math.max(0, a.y - b.y - b.h + 1, b.y - a.y - a.h + 1);
  return Math.max(0, dx + dy - 1);
}

/** Mobilier qu'il faut pouvoir atteindre depuis une ouverture, sur au moins un côté. */
const USABLE_PROPS = new Set([
  'bed', 'bedroll', 'fur-bedroll', 'chest', 'desk', 'table', 'table-benches',
  'round-table', 'round-table-small', 'anvil', 'forge', 'printing-press',
  'hand-press', 'leaflet-table-small', 'table-small', 'cage', 'sarcophagus', 'valve', 'cauldron', 'coins', 'coin-pile', 'leaflet-table', 'ration-table', ...BOATS, 'dock-crane', 'bollard',
]);

function needsAccess(prop: PropId): boolean {
  return USABLE_PROPS.has(prop.replace(/-(broken|full|remnant)$/, ''));
}

function sidesOf(r: Rect): string[] {
  const sides: string[] = [];
  for (let x = r.x; x < r.x + r.w; x++) sides.push(`${x},${r.y - 1}`, `${x},${r.y + r.h}`);
  for (let y = r.y; y < r.y + r.h; y++) sides.push(`${r.x - 1},${y}`, `${r.x + r.w},${y}`);
  return sides;
}

interface PlacementConstraints {
  existing?: readonly PlacedProp[];
  cocoons?: ReadonlySet<string>;
  dryAccess?: boolean;
}

export class RoomPlacer {
  readonly out: PlacedProp[] = [];
  private readonly cells: Point[];
  /** Cases entières de la salle (ni partielles ni hors salle) : le reste compte comme paroi. */
  private readonly full: Set<string>;
  private readonly free: Set<string>;
  private readonly wetFree: Set<string>;
  private readonly occupied = new Set<string>();
  private readonly access = new Map<PlacedProp, string[]>();
  readonly aisle = new Set<string>();
  private seatingRotation?: Rot;
  private readonly openings: Point[];
  private readonly pass: Set<string>;
  private readonly components: number;
  private readonly cocoons?: ReadonlySet<string>;
  private readonly dryAccess: boolean;
  private readonly dryOpenings: Point[];
  private readonly dryComponents: number;
  private readonly bounds: Rect;
  readonly freeCount: number;
  /** Cases couvertes par les objets hors éléments `fill`. */
  covered = 0;
  /** L'élément en cours compte-t-il dans la densité ? */
  countsCover = true;
  /** Un élément `stacks` a-t-il posé ses travées (rangées ou table) ? */
  stacked = false;
  /** État À l'abandon : travées en désordre (`placeStacks`). */
  ruined = false;
  /**
   * Grande bibliothèque : le cartouche du numéro peut quitter le centre de la salle pour laisser le milieu au bloc
   * (`placeStacks`) ; faux par défaut (replis et effets des états : cartouche au centre).
   */
  moveLabel = false;
  /** Cartouche déplacé par `placeStacks`, null s'il reste au centre (`labelRect`). */
  label: Rect | null = null;
  /** Cases que seul le cartouche au centre (marge comprise) retire des cases libres strictes. */
  private readonly labelHeld: string[] = [];
  /** Cases d'eau que seul le cartouche au centre (marge comprise) retire des cases d'eau libres. */
  private readonly labelWet: string[] = [];
  /** Cases d'eau où une embarcation peut accoster en dernier recours, aux abords des ouvertures compris. */
  private readonly lastWet: string[] = [];
  /** Une case de la salle est-elle `keepFree` (escalier, numéro déplacé par un escalier) ? */
  private readonly keepsFree: boolean;

  constructor(
    level: Level,
    private readonly room: Room,
    private readonly rng: Rng,
    partial: ReadonlySet<string>,
    owners: ReadonlyMap<string, number>,
    pillars: boolean,
    private readonly water: ReadonlySet<string>,
    occupied: ReadonlySet<string> = new Set(),
    keepFree: ReadonlySet<string> = new Set(),
    { existing = [], cocoons, dryAccess = false }: PlacementConstraints = {},
  ) {
    this.cocoons = cocoons;
    this.dryAccess = dryAccess;
    this.cells = shapeCells(room.shape);
    this.bounds = shapeBounds(room.shape);
    this.full = new Set(this.cells.map(pointKey).filter((k) => !partial.has(k)));
    this.openings = openingsOf(room, owners);
    // cases touchées par un pilier : interdites aux objets ; seule la case de son centre bloque le passage
    // (un pilier d'une demi-case laisse passer à côté de lui dans les cases qu'il ne fait qu'effleurer)
    const centers = pillars ? pillarCenters(room, level) : [];
    const pillarCells = pillarFootprint(centers);
    const pillarCores = new Set(centers.map(([x, y]) => pointKey({ x: Math.floor(x), y: Math.floor(y) })));
    const freeCells = (relaxed: boolean) => {
      const blocked = labelCells(room, relaxed ? 0 : 0.5);
      for (const o of this.openings) {
        blocked.add(pointKey(o));
        if (!relaxed) for (const [dx, dy] of N4) blocked.add(pointKey({ x: o.x + dx, y: o.y + dy }));
      }
      const dry = new Set<string>(), wet = new Set<string>();
      for (const k of this.full) {
        if (blocked.has(k) || pillarCells.has(k) || keepFree.has(k)) continue;
        (water.has(k) ? wet : dry).add(k);
      }
      return { dry, wet };
    };
    let cells = freeCells(false);
    let relaxedCells = false;
    this.keepsFree = this.cells.some((c) => keepFree.has(pointKey(c)));
    const label = labelCells(room);
    for (const c of this.cells) {
      const k = pointKey(c);
      if (!label.has(k) || !this.full.has(k) || pillarCells.has(k) || keepFree.has(k) || water.has(k) || cocoons?.has(k)) continue;
      if (!this.openings.some((o) => Math.abs(o.x - c.x) + Math.abs(o.y - c.y) <= 1)) this.labelHeld.push(k);
    }
    // la densité se compte sur les cases libres strictes : une salle repliée ne reçoit que ses éléments `fill`
    // et l'objet garanti par « au moins un objet par salle »
    this.freeCount = cells.dry.size;
    // repli des petites salles (spec 5a §6.1) : sans case libre, ni marge autour du cartouche ni exclusion des
    // voisines des ouvertures ; cartouche, ouvertures, eau, piliers et allée de circulation restent exigés
    if (cells.dry.size === 0) {
      cells = freeCells(true);
      relaxedCells = true;
    }
    this.free = cells.dry;
    this.wetFree = cells.wet;
    // eau sous le cartouche (marge comprise) : rendue à l'embarcation d'un quai si le numéro quitte le centre
    // (`placeMooring`) ; eau de dernier recours : aux abords des ouvertures, jamais sur l'une d'elles ni sous le numéro
    const labelArea = labelCells(room, relaxedCells ? 0 : 0.5);
    const doorCells = new Set(this.openings.map(pointKey));
    const nearOpening = new Set(this.openings.flatMap(o => [o, ...N4.map(([dx, dy]) => ({ x: o.x + dx, y: o.y + dy }))]
      .slice(0, relaxedCells ? 1 : 5).map(pointKey)));
    for (const k of this.full) {
      if (!water.has(k) || doorCells.has(k) || pillarCells.has(k) || keepFree.has(k) || cocoons?.has(k)) continue;
      if (!labelArea.has(k)) this.lastWet.push(k);
      else if (!nearOpening.has(k)) this.labelWet.push(k);
    }
    for (const k of cocoons ?? []) {
      this.free.delete(k);
      this.wetFree.delete(k);
    }
    const openingKeys = new Set(this.openings.map(pointKey));
    this.pass = new Set(this.cells.map(pointKey).filter((k) => !pillarCores.has(k) && (!partial.has(k) || openingKeys.has(k))));
    for (const k of occupied) {
      if (!this.full.has(k)) continue;
      this.occupied.add(k);
      this.pass.delete(k);
    }
    this.components = this.openingComponents();
    this.dryOpenings = dryAccess ? this.openings.filter(p => !water.has(pointKey(p))) : [];
    this.dryComponents = this.openingComponents(this.dryOpenings, dryAccess);
    const usable = existing.filter(p => p.roomId === room.id && needsAccess(p.prop));
    if (usable.length > 0) {
      const reached = this.reachable(dryAccess);
      for (const p of usable) {
        const sides = sidesOf(p);
        if (sides.some(k => reached.has(k))) this.access.set(p, sides);
      }
    }
  }

  /** Nombre de composantes de cases praticables qui contiennent une ouverture. */
  private openingComponents(openings = this.openings, dry = false): number {
    const seen = new Set<string>();
    let n = 0;
    for (const o of openings) {
      const k0 = pointKey(o);
      if (seen.has(k0) || !this.pass.has(k0)) continue;
      n++;
      seen.add(k0);
      const stack = [o];
      while (stack.length > 0) {
        const c = stack.pop()!;
        for (const [dx, dy] of N4) {
          const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
          if (this.pass.has(k) && !seen.has(k) && (!dry || !this.water.has(k))) { seen.add(k); stack.push(q); }
        }
      }
    }
    return n;
  }

  /** Petit côté de l'emprise de la salle, en cases. */
  get minSide(): number {
    return Math.min(this.bounds.w, this.bounds.h);
  }

  private isWall(x: number, y: number): boolean {
    return !this.full.has(`${x},${y}`);
  }

  /** Pose l'objet si son empreinte est libre et ne sépare aucune ouverture des autres. */
  tryPlace(prop: PropId, c: Candidate): boolean {
    const keys = rectCellsOf(c).map(pointKey);
    const boat = BOATS.has(prop);
    if (boat && !keys.every(k => this.wetFree.has(k))) return false;
    const wetOk = WATER_PROPS.has(prop) || boat;
    if (!keys.every((k) => !this.occupied.has(k) && (this.free.has(k) || (wetOk && this.wetFree.has(k))))) return false;
    for (const k of keys) this.pass.delete(k);
    const sides = this.openings.length > 0 && needsAccess(prop) ? sidesOf(c) : undefined;
    if ((this.openings.length > 1 && this.openingComponents() > this.components)
      || (this.dryOpenings.length > 1 && this.openingComponents(this.dryOpenings, true) > this.dryComponents)
      || !this.preservesAccess(sides)) {
      for (const k of keys) this.pass.add(k);
      return false;
    }
    for (const k of keys) this.occupied.add(k);
    if (this.countsCover) this.covered += c.w * c.h;
    const placed = { prop, x: c.x, y: c.y, w: c.w, h: c.h, rot: c.rot, roomId: this.room.id };
    this.out.push(placed);
    if (sides) this.access.set(placed, sides);
    return true;
  }

  /** `wall` : dos à la paroi, toute l'arrière de l'empreinte contre elle ; ordre tiré au sort. */
  wallCandidates(prop: PropId): Candidate[] {
    const out: Candidate[] = [];
    for (const c of this.cells) {
      if (!this.free.has(pointKey(c)) && !this.wetFree.has(pointKey(c))) continue;
      for (const side of ['n', 'e', 's', 'w'] as const) {
        const [dx, dy] = SIDE_VEC[side];
        if (!this.isWall(c.x + dx, c.y + dy)) continue;
        const rot = SIDE_ROT[side];
        const { w, h } = oriented(prop, rot);
        const x = side === 'e' ? c.x - w + 1 : c.x;
        const y = side === 's' ? c.y - h + 1 : c.y;
        const r = { x, y, w, h, rot };
        const back = rectCellsOf(r).filter((p) => (dx !== 0 ? p.x === c.x : p.y === c.y));
        if (back.every((p) => this.isWall(p.x + dx, p.y + dy))) out.push(r);
      }
    }
    return this.rng.shuffle(out);
  }

  /** `corner` : un coin de l'empreinte dans un angle convexe (deux parois perpendiculaires). */
  cornerCandidates(prop: PropId): Candidate[] {
    const out: Candidate[] = [];
    for (const c of this.cells) {
      for (const v of ['n', 's'] as const) {
        for (const hz of ['w', 'e'] as const) {
          if (!this.isWall(c.x, c.y + SIDE_VEC[v][1]) || !this.isWall(c.x + SIDE_VEC[hz][0], c.y)) continue;
          const rot = SIDE_ROT[v];
          const { w, h } = oriented(prop, rot);
          out.push({ x: hz === 'e' ? c.x - w + 1 : c.x, y: v === 's' ? c.y - h + 1 : c.y, w, h, rot });
        }
      }
    }
    return this.rng.shuffle(out);
  }

  /** `center` : au plus près du centre de gravité, le grand côté de l'objet suivant celui de la salle. */
  centerCandidates(prop: PropId): Candidate[] {
    const n = this.cells.length;
    const gx = this.cells.reduce((s, c) => s + c.x + 0.5, 0) / n;
    const gy = this.cells.reduce((s, c) => s + c.y + 0.5, 0) / n;
    const fp = PROP_FOOTPRINT[prop]!;
    const tall = this.bounds.h > this.bounds.w;
    const main: Rot = (tall ? fp.w > fp.h : fp.h > fp.w) ? 90 : 0;
    const rots: Rot[] = fp.w === fp.h ? [main] : [main, main === 0 ? 90 : 0];
    const out: { c: Candidate; d: number; pref: number }[] = [];
    rots.forEach((rot, pref) => {
      const { w, h } = oriented(prop, rot);
      for (const c of this.cells) {
        out.push({ c: { x: c.x, y: c.y, w, h, rot }, d: Math.hypot(c.x + w / 2 - gx, c.y + h / 2 - gy), pref });
      }
    });
    out.sort((a, b) => a.pref - b.pref || a.d - b.d || a.c.y - b.c.y || a.c.x - b.c.x);
    return out.map((o) => o.c);
  }

  /** `scatter` : n'importe quelle case libre, rotation au hasard. */
  scatterCandidates(prop: PropId): Candidate[] {
    const rots: Rot[] = [0, 90, 180, 270];
    return this.rng.shuffle(this.cells).map((c) => {
      const rot = this.rng.pick(rots);
      return { x: c.x, y: c.y, ...oriented(prop, rot), rot };
    });
  }

  /** Lots de manutention de quatre cases sur deux, séparés par des allées continues. */
  private cargoCandidates(prop: PropId): Candidate[] {
    if (this.minSide < 6) return this.wallCandidates(prop);
    const b = this.bounds;
    const wide = b.w >= b.h;
    const rot: Rot = wide ? 0 : 90;
    const { w, h } = oriented(prop, rot);
    const length = wide ? b.w : b.h, depth = wide ? b.h : b.w;
    const step = wide ? w : h, rows = wide ? h : w;
    const out: Candidate[] = [];
    for (let v = 0; v < depth; v += 3) {
      for (let u = 0; u < length; u += 5) {
        for (let j = v; j + rows <= Math.min(v + 2, depth); j += rows) {
          for (let i = u; i + step <= Math.min(u + 4, length); i += step) {
            out.push({ x: b.x + (wide ? i : j), y: b.y + (wide ? j : i), w, h, rot });
          }
        }
      }
    }
    return out;
  }

  /** Réserve les cases entières de l'allée, au milieu ou devant l'autel. */
  reserveAisle(anchor?: PlacedProp): void {
    const b = this.bounds;
    const reserve = (x: number, y: number): boolean => {
      const key = pointKey({ x, y });
      if (!this.pass.has(key) || this.water.has(key)) return false;
      this.aisle.add(key);
      this.free.delete(key);
      return true;
    };
    if (anchor) {
      const direction = (['n', 'e', 's', 'w'] as const).find(side => SIDE_ROT[side] === anchor.rot)!;
      const [dx, dy] = SIDE_VEC[direction];
      const x = anchor.x + (dx < 0 ? anchor.w - 1 : dx > 0 ? 0 : Math.floor((anchor.w - 1) / 2));
      const y = anchor.y + (dy < 0 ? anchor.h - 1 : dy > 0 ? 0 : Math.floor((anchor.h - 1) / 2));
      let step = 1;
      while (reserve(x - dx * step, y - dy * step)) step++;
      this.seatingRotation = (anchor.rot + 180) % 360 as Rot;
      return;
    }
    const wide = b.w >= b.h;
    const cross = wide ? b.y + Math.floor(b.h / 2) : b.x + Math.floor(b.w / 2);
    for (let u = wide ? b.x : b.y; u < (wide ? b.x + b.w : b.y + b.h); u++) {
      reserve(wide ? u : cross, wide ? cross : u);
    }
  }

  /** : rangées parallèles au grand côté de la salle, une case d'allée entre deux rangées, objets côte à
   * côte le long de la rangée. Renvoie le nombre d'objets posés (au plus `max`).
   */
  placeRows(prop: PropId, max: number, allowed: () => boolean): number {
    const b = this.bounds;
    const rot = (prop === 'pew' ? this.seatingRotation : undefined) ?? (b.w >= b.h ? 0 : 90);
    const horizontal = rot === 0 || rot === 180;
    const { w, h } = oriented(prop, rot);
    const depth = horizontal ? h : w, step = horizontal ? w : h;
    const [lo, hi] = horizontal ? [b.y, b.y + b.h] : [b.x, b.x + b.w];
    const [alo, ahi] = horizontal ? [b.x, b.x + b.w] : [b.y, b.y + b.h];
    let placed = 0;
    for (let o = lo; o + depth <= hi && placed < max;) {
      let inBand = 0;
      for (let a = alo; a + step <= ahi && placed < max && allowed();) {
        const c = horizontal ? { x: a, y: o, w, h, rot } : { x: o, y: a, w, h, rot };
        if (this.tryPlace(prop, c)) { placed++; inBand++; a += step; } else a++;
      }
      o += inBand > 0 ? depth + 1 : 1;
    }
    return placed;
  }

  /**
   * `wall-row` (spec style symétrique §6 bis) : objets le long des deux murs longs (nord et sud, ou ouest et est
   * pour une salle plus haute que large), dos au mur, alignés à une case d'écart en partant d'un angle tiré ; les
   * deux murs se remplissent tour à tour, aux mêmes positions, face à face. Le second mur n'est garni que si une
   * allée d'une case au moins reste entre les deux rangées. Sur une salle à forme (rotonde, octogone), chaque
   * position se pose contre la paroi, au plus près du mur long. Renvoie le nombre d'objets posés (au plus `max`).
   */
  placeWallRows(prop: PropId, max: number, allowed: () => boolean): number {
    const b = this.bounds;
    const fp = PROP_FOOTPRINT[prop]!;
    const wide = b.w >= b.h;
    const sides = wide ? (['n', 's'] as const) : (['w', 'e'] as const);
    const walls = (wide ? b.h : b.w) >= 2 * fp.h + 1 ? sides : sides.slice(0, 1);
    const [alo, ahi] = wide ? [b.x, b.x + b.w] : [b.y, b.y + b.h];
    const reverse = this.rng.chance(0.5);
    // curseur de chaque mur : début de l'empreinte le long du mur, de l'angle de départ vers l'autre
    const cursor = walls.map(() => (reverse ? ahi - fp.w : alo));
    const inside = (a: number) => a >= alo && a + fp.w <= ahi;
    let placed = 0;
    while (placed < max && allowed() && cursor.some(inside)) {
      walls.forEach((side, i) => {
        while (placed < max && allowed() && inside(cursor[i]!)) {
          const c = this.wallRowCandidate(prop, side, cursor[i]!);
          const ok = c !== null && this.tryPlace(prop, c);
          cursor[i]! += (reverse ? -1 : 1) * (ok ? fp.w + 1 : 1);
          if (ok) { placed++; break; }
        }
      });
    }
    return placed;
  }

  /** Pose dos au mur `side` à la position `a` le long du mur : au plus près de ce mur, l'arrière contre la paroi. */
  private wallRowCandidate(prop: PropId, side: 'n' | 's' | 'e' | 'w', a: number): Candidate | null {
    const b = this.bounds;
    const rot = SIDE_ROT[side];
    const { w, h } = oriented(prop, rot);
    const [dx, dy] = SIDE_VEC[side];
    const vertical = side === 'n' || side === 's';
    const span = vertical ? b.h - h : b.w - w;
    for (let i = 0; i <= span; i++) {
      const d = side === 'n' || side === 'w' ? i : span - i;
      const r = vertical ? { x: a, y: b.y + d, w, h, rot } : { x: b.x + d, y: a, w, h, rot };
      const cells = rectCellsOf(r);
      if (!cells.every((p) => this.full.has(pointKey(p)))) continue;
      const back = cells.filter((p) => (dx > 0 ? p.x === r.x + w - 1 : dx < 0 ? p.x === r.x : dy > 0 ? p.y === r.y + h - 1 : p.y === r.y));
      return back.every((p) => this.isWall(p.x + dx, p.y + dy)) ? r : null;
    }
    return null;
  }

  /** Retire les `count` derniers objets posés (essai d'une disposition qui n'a pas pu être posée en entier). */
  undo(count: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.out.pop()!;
      this.access.delete(p);
      for (const k of rectCellsOf(p).map(pointKey)) {
        this.occupied.delete(k);
        this.pass.add(k);
      }
      if (this.countsCover) this.covered -= p.w * p.h;
    }
  }

  /** Réserver un angle pour le numéro avant de centrer la pièce principale. */
  reserveCornerLabel(): void {
    if (this.minSide < 6 || this.keepsFree || this.labelHeld.length === 0) return;
    const label = this.labelSpot();
    if (!label) return;
    for (const k of this.labelHeld) this.free.add(k);
    for (const p of touchedCells(label)) this.free.delete(pointKey(p));
    this.label = label;
  }

  private preservesAccess(sides?: readonly string[]): boolean {
    if (!sides && this.access.size === 0) return true;
    const reachable = this.reachable(this.dryAccess);
    const hasAccess = (edge: readonly string[]) => edge.some(k => reachable.has(k));
    if (sides && !hasAccess(sides)) return false;
    for (const edge of this.access.values()) if (!hasAccess(edge)) return false;
    return true;
  }

  /** Cases praticables atteintes depuis les ouvertures. */
  private reachable(dry = false): Set<string> {
    const seen = new Set<string>();
    const stack: Point[] = [];
    for (const o of dry ? this.dryOpenings : this.openings) {
      const k = pointKey(o);
      if (this.pass.has(k) && !seen.has(k)) { seen.add(k); stack.push(o); }
    }
    while (stack.length > 0) {
      const c = stack.pop()!;
      for (const [dx, dy] of N4) {
        const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
        if (this.pass.has(k) && !seen.has(k) && (!dry || !this.water.has(k))) { seen.add(k); stack.push(q); }
      }
    }
    return seen;
  }

  /**
   * `stacks` dans une grande salle (spec bibliothèques). Les rayonnages du milieu forment un bloc régulier de rangées
   * doubles (deux rayonnages dos à dos ; simples si les doubles ne tiennent pas) : même longueur, bouts alignés, une
   * allée d'une case entre deux rangées et tout autour du bloc (paroi, tables). Le bloc est cherché parmi toutes ses
   * positions et tailles : aucune rangée n'est coupée, le cartouche du numéro, les piliers, les escaliers et les abords
   * des ouvertures tombent dans une allée ou hors du bloc ; s'ils gênent, le bloc rétrécit. Deux variantes :
   * - `aisles` (travées) : rangées parallèles au grand côté, à deux cases au moins des murs longs (un rayonnage mural
   *   et une allée de chaque côté) ; elles vont d'un bout à l'autre de la salle, à une case d'allée des murs, sauf au
   *   bout de la table de travail : perpendiculaire aux rangées, elle se pose en travers de ce bout du bloc, après une
   *   allée ; une allée centrale plus large (deux ou trois cases) peut séparer le bloc en deux autour d'un obstacle ; à
   *   un bord du bloc, une rangée simple, de même longueur, quand une double n'y tient pas ;
   * - `reading` (salle de lecture) : la table au centre, une allée d'une case autour ; tout autour, des rangées :
   *   perpendiculaires au grand côté de part et d'autre (autant de chaque côté, même longueur), parallèles aux deux
   *   bouts quand la place le permet (même longueur, autant que la place en laisse de chaque bout), chacune séparée des
   *   autres par une allée qui mène à celle de la table ; le choix compte aussi les rayonnages muraux que la
   *   disposition laisse poser (`wallEst`).
   * Sans disposition possible pour la variante tirée, l'autre est essayée. Une table en travées ; deux tables jointes
   * au centre d'une salle de lecture très grande : facteur de taille ≥ 2 et grand côté d'au moins
   * `STACKS_TWO_TABLES` cases. Le cartouche du numéro quitte le centre (`moveLabel`) pour une allée près d'un angle
   * (`labelSpot`). Puis des rayonnages contre les murs, murs longs d'abord, jointifs, à une case au moins du bloc et des
   * tables, tant que toutes les allées restent atteintes depuis les ouvertures. Les rayonnages étant l'objet de la
   * salle, la pose dépasse `DECOR_DENSITY`, jusqu'à `STACKS_DENSITY` des cases libres (tables comprises) et `max`.
   * `variant` : tirée à pile ou face sur le flux de la salle si absente. Renvoie le nombre de rayonnages posés.
   */
  placeStacks(prop: PropId, max: number, allowed: () => boolean, variant?: StacksVariant): number {
    const b = this.bounds;
    const horizontal = b.w >= b.h;
    const [alo, ahi] = horizontal ? [b.x, b.x + b.w] : [b.y, b.y + b.h];
    const [olo, ohi] = horizontal ? [b.y, b.y + b.h] : [b.x, b.x + b.w];
    // rectangle en coordonnées de la salle : `a` le long du grand côté, `o` en travers
    const at = (a: number, o: number, la: number, lo: number, rot: Rot): Candidate =>
      (horizontal ? { x: a, y: o, w: la, h: lo, rot } : { x: o, y: a, w: lo, h: la, rot });
    const key = (a: number, o: number) => pointKey(horizontal ? { x: a, y: o } : { x: o, y: a });
    const kind = variant ?? (this.rng.chance(0.5) ? 'reading' : 'aisles');
    const highEnd = this.rng.chance(0.5);
    if (!allowed()) return 0;
    const tableCount = Math.floor(this.freeCount / CELLS_PER_FACTOR) >= 2 && ahi - alo >= STACKS_TWO_TABLES ? 2 : 1;
    const cap = STACKS_DENSITY * this.freeCount;
    const room = () => this.covered < cap;
    // cases de rayonnage permises dans le bloc, la place des tables mise à part
    const budget = Math.min(2 * max, Math.floor(cap - this.covered) - 3 * tableCount);
    const isFull = (a: number, o: number) => this.full.has(key(a, o));
    const isFree = (a: number, o: number) => { const k = key(a, o); return this.free.has(k) && !this.occupied.has(k); };
    /** Case libre dont les huit voisines sont dans la salle : une allée d'une case l'entoure. */
    const ok = (a: number, o: number): boolean => {
      if (!isFree(a, o)) return false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!isFull(a + dx, o + dy)) return false;
      return true;
    };
    // longueur des suites de cases `ok` : le long de `a` sur chaque ligne `o`, le long de `o` sur chaque ligne `a`
    // (recalculées à chaque essai de pose : le cartouche déplacé rend ses cases au bloc)
    const runA = new Map<number, number[]>(), runO = new Map<number, number[]>();
    const scan = (): void => {
      for (let o = olo; o < ohi; o++) {
        const r: number[] = [];
        for (let a = ahi; a >= alo; a--) r[a - alo] = a < ahi && ok(a, o) ? 1 + r[a - alo + 1]! : 0;
        runA.set(o, r);
      }
      for (let a = alo; a < ahi; a++) {
        const r: number[] = [];
        for (let o = ohi; o >= olo; o--) r[o - olo] = o < ohi && ok(a, o) ? 1 + r[o - olo + 1]! : 0;
        runO.set(a, r);
      }
    };
    /** Rangée de profondeur `D` le long de `a` (lignes `o`…`o+D-1`) ou le long de `o` (lignes `a`…`a+D-1`). */
    const rowA = (o: number, D: number, s: number, L: number) => {
      for (let i = 0; i < D; i++) if ((runA.get(o + i)?.[s - alo] ?? 0) < L) return false;
      return true;
    };
    const rowO = (a: number, D: number, s: number, L: number) => {
      for (let i = 0; i < D; i++) if ((runO.get(a + i)?.[s - olo] ?? 0) < L) return false;
      return true;
    };
    /**
     * Rayonnages d'une rangée : `lines` lignes de la rangée, de la plus basse à la plus haute coordonnée ; `faceLow`
     * vrai : la première ligne fait face aux coordonnées basses (dos à dos par paires, la seconde face aux hautes).
     */
    const shelvesA = (o: number, D: number, s: number, L: number, faceLow: boolean): Candidate[] =>
      Array.from({ length: D }, (_, i) => {
        const low = D === 2 ? i === 0 : faceLow;
        const rot: Rot = horizontal ? (low ? 180 : 0) : (low ? 90 : 270);
        return Array.from({ length: L / 2 }, (_, j) => at(s + 2 * j, o + i, 2, 1, rot));
      }).flat();
    const shelvesO = (a: number, D: number, s: number, L: number, faceLow: boolean): Candidate[] =>
      Array.from({ length: D }, (_, i) => {
        const low = D === 2 ? i === 0 : faceLow;
        const rot: Rot = horizontal ? (low ? 90 : 270) : (low ? 180 : 0);
        return Array.from({ length: L / 2 }, (_, j) => at(a + i, s + 2 * j, 1, 2, rot));
      }).flat();
    const ac = (alo + ahi) / 2, oc = (olo + ohi) / 2;
    /** Table possible : cases libres, une allée d'une case tout autour dans la salle. */
    const tableOk = (c: Rect): boolean => rectCellsOf(c).every((p) => (horizontal ? ok(p.x, p.y) : ok(p.y, p.x)));

    /** Étendue d'un groupe d'objets en coordonnées de la salle : `a0 ≤ a < a1`, `o0 ≤ o < o1`. */
    interface Span { a0: number; a1: number; o0: number; o1: number }
    const span = (r: Rect): Span => (horizontal
      ? { a0: r.x, a1: r.x + r.w, o0: r.y, o1: r.y + r.h }
      : { a0: r.y, a1: r.y + r.h, o0: r.x, o1: r.x + r.w });
    /**
     * Estimation des cases de rayonnages muraux que laissent les groupes `spans` : cases des quatre lignes du bord de
     * l'emprise (angles comptés sur les murs longs) à une case au moins de tout groupe.
     */
    const wallEst = (spans: readonly Span[]): number => {
      const line = (lo: number, hi: number, near: (g: Span) => boolean, from: (g: Span) => number, to: (g: Span) => number): number => {
        let n = 0;
        for (let i = lo; i < hi; i++) if (!spans.some((g) => near(g) && i >= from(g) - 1 && i <= to(g))) n++;
        return n;
      };
      return line(alo, ahi, (g) => g.o0 <= olo + 1, (g) => g.a0, (g) => g.a1)
        + line(alo, ahi, (g) => g.o1 >= ohi - 1, (g) => g.a0, (g) => g.a1)
        + line(olo + 1, ohi - 1, (g) => g.a0 <= alo + 1, (g) => g.o0, (g) => g.o1)
        + line(olo + 1, ohi - 1, (g) => g.a1 >= ahi - 1, (g) => g.o0, (g) => g.o1);
    };
    interface Layout { shelves: Candidate[]; tables: Candidate[]; score: number }
    const best: Layout[] = [];
    const KEEP = 8;
    const offer = (score: number, make: () => Layout): void => {
      if (best.length >= KEEP && score <= best[best.length - 1]!.score) return;
      best.push(make());
      best.sort((p, q) => q.score - p.score);
      if (best.length > KEEP) best.pop();
    };

    const aislesLayouts = (): void => {
      // rangées à deux cases au moins des murs longs : un rayonnage mural et une allée de chaque côté
      const rowIn = (v: number, D: number, s: number, L: number) => v >= olo + 2 && v + D <= ohi - 2 && rowA(v, D, s, L);
      for (const D of [2, 1]) {
        for (let s = alo + 1; s < ahi - 1; s++) {
          for (let L = 2; s + L <= ahi - 1; L += 2) {
            const maxRows = Math.floor(budget / (L * D));
            if (maxRows < 1) break;
            for (let v0 = olo + 1; v0 <= ohi - 1 - D; v0++) {
              if (!rowIn(v0, D, s, L)) continue;
              for (const G of [1, 2, 3]) {
                for (let p = 1; p <= (G === 1 ? 1 : maxRows); p++) {
                  const rows: number[] = [];
                  let v = v0;
                  let fine = true;
                  // première moitié (p rangées, sauf sans allée centrale), puis l'allée centrale, puis la seconde
                  for (let i = 0; i < p && G > 1; i++, v += D + 1) {
                    if (!rowIn(v, D, s, L)) { fine = false; break; }
                    rows.push(v);
                  }
                  if (!fine) break;
                  if (G > 1) v = v - 1 + G;
                  while (rows.length < maxRows && rowIn(v, D, s, L)) { rows.push(v); v += D + 1; }
                  if (G > 1 && rows.length <= p) continue;
                  // rangées doubles : une rangée simple de plus à un bord du bloc quand une double n'y tient pas
                  // (son allée s'élargit jusqu'à trois cases si le cartouche la borde)
                  const extra: number[] = [];
                  if (D === 2) {
                    for (const dir of [-1, 1]) {
                      const edge = dir < 0 ? rows[0]! - 1 : rows[rows.length - 1]! + D;
                      for (let g = 1; g <= 3; g++) {
                        const e = dir < 0 ? edge - g : edge + g;
                        if ((rows.length * D + extra.length + 1) * L > budget) break;
                        if (rowIn(e, 1, s, L)) { extra.push(e); break; }
                      }
                    }
                  }
                  const cells = (rows.length * D + extra.length) * L;
                  const top = Math.min(rows[0]!, ...extra), bottom = Math.max(rows[rows.length - 1]! + D, ...extra.map((e) => e + 1));
                  const mid = (top + bottom) / 2;
                  // table en travers d'un bout du bloc, centrée sur le bloc
                  const spot = (end: boolean): Candidate | null => {
                    const a = end ? s + L + 1 : s - 2;
                    for (const d of [0, -1, 1]) {
                      const c = at(a, Math.round(mid - 1.5) + d, 1, 3, horizontal ? 90 : 0);
                      if (tableOk(c)) return c;
                    }
                    return null;
                  };
                  const tables: Candidate[] = [];
                  // une table, au bout du bloc : les rangées vont d'une allée le long du mur à l'autre bout
                  for (const e of [highEnd, !highEnd]) {
                    if (tables.length >= 1) break;
                    const t = spot(e);
                    if (t) tables.push(t);
                  }
                  const score = cells * 4 + stacksTableBonus(tables.length) + (D === 2 ? STACKS_DOUBLE_BONUS : 0) - (G - 1) * 2 - Math.abs(mid - oc) - 0.5 * Math.abs(s + L / 2 - ac);
                  offer(score, () => ({
                    tables,
                    score,
                    shelves: [
                      ...rows.flatMap((o, i) => shelvesA(o, D, s, L, i % 2 === 0)),
                      // la rangée simple d'un bord fait face à l'allée qui la sépare du bloc
                      ...extra.flatMap((o) => shelvesA(o, 1, s, L, o > rows[0]!)),
                    ],
                  }));
                }
              }
            }
          }
        }
      }
    };

    const readingLayouts = (): void => {
      // tables au plus près du centre, une allée tout autour ; deux tables jointes bout à bout le long du grand côté
      const groups: Candidate[][] = [];
      const centre = (ts: Rect[]) => {
        const x0 = Math.min(...ts.map((t) => t.x)), x1 = Math.max(...ts.map((t) => t.x + t.w));
        const y0 = Math.min(...ts.map((t) => t.y)), y1 = Math.max(...ts.map((t) => t.y + t.h));
        return Math.hypot((x0 + x1) / 2 - (b.x + b.w / 2), (y0 + y1) / 2 - (b.y + b.h / 2));
      };
      const singles = this.centerCandidates(STACKS_TABLE).filter(tableOk);
      if (tableCount === 2) {
        // paires jointes bout à bout le long du grand côté (largeur paire : rangées des deux côtés symétriques), la paire
        // au plus près du centre
        const pairs: Candidate[][] = [];
        for (const c of singles.slice(0, 60)) {
          const step = horizontal ? c.w : c.h;
          const twin = { ...c, x: c.x + (horizontal ? step : 0), y: c.y + (horizontal ? 0 : step) };
          if (tableOk(twin)) pairs.push([c, twin]);
        }
        pairs.sort((p, q) => centre(p) - centre(q));
        groups.push(...pairs.slice(0, 4));
      }
      groups.push(...singles.slice(0, 4).map((c) => [c]));
      for (const tables of groups) {
        const ta0 = Math.min(...tables.map((t) => (horizontal ? t.x : t.y)));
        const ta1 = Math.max(...tables.map((t) => (horizontal ? t.x + t.w : t.y + t.h)));
        const to0 = Math.min(...tables.map((t) => (horizontal ? t.y : t.x)));
        const to1 = Math.max(...tables.map((t) => (horizontal ? t.y + t.h : t.x + t.w)));
        const dist = centre(tables);
        for (const D of [2, 1]) {
          for (let s = olo + 1; s < ohi - 1; s++) {
            for (let L = 2; s + L <= ohi - 1; L += 2) {
              for (let d = 0; d <= 2; d++) {
                // de part et d'autre : rangées perpendiculaires au grand côté, autant de chaque côté
                const left: number[] = [], right: number[] = [];
                for (let k = 0; 2 * (k + 1) * L * D <= budget; k++) {
                  const la = ta0 - 1 - D - d - (D + 1) * k, ra = ta1 + 1 + d + (D + 1) * k;
                  if (!rowO(la, D, s, L) || !rowO(ra, D, s, L)) break;
                  left.push(la);
                  right.push(ra);
                }
                if (left.length === 0) continue;
                let cells = 2 * left.length * L * D;
                // aux deux bouts : rangées parallèles au grand côté, entre les rangées des côtés, autant à chaque bout
                const lo = ta0 - d, W = ta1 - ta0 + 2 * d;
                const Le = W - (W % 2), es = lo + Math.floor((W - Le) / 2);
                // de chaque bout, le plus de rangées possible ; l'allée vers la table s'élargit (`e` cases de plus)
                // quand le cartouche ou un obstacle la borde
                const ends = (dir: -1 | 1): number[] => {
                  let out: number[] = [];
                  for (let e = 0; e <= 3; e++) {
                    const rows: number[] = [];
                    for (let k = 0; Le >= 2 && cells + (rows.length + 1) * Le * D <= budget; k++) {
                      const u = dir < 0 ? to0 - 1 - D - e - (D + 1) * k : to1 + 1 + e + (D + 1) * k;
                      if (!rowA(u, D, es, Le)) break;
                      rows.push(u);
                    }
                    if (rows.length > out.length) out = rows;
                  }
                  return out;
                };
                const above = ends(-1);
                cells += above.length * Le * D;
                const below = ends(1);
                cells += below.length * Le * D;
                const groups: Span[] = [
                  { a0: left[left.length - 1]!, a1: left[0]! + D, o0: s, o1: s + L },
                  { a0: right[0]!, a1: right[right.length - 1]! + D, o0: s, o1: s + L },
                  ...tables.map(span),
                ];
                if (above.length > 0) groups.push({ a0: es, a1: es + Le, o0: above[above.length - 1]!, o1: above[0]! + D });
                if (below.length > 0) groups.push({ a0: es, a1: es + Le, o0: below[0]!, o1: below[below.length - 1]! + D });
                const score = (cells + wallEst(groups)) * 4 + stacksTableBonus(tables.length) + (D === 2 ? STACKS_DOUBLE_BONUS : 0) - d * 2 - dist * 4 - Math.abs(s + L / 2 - oc);
                offer(score, () => ({
                  tables,
                  score,
                  shelves: [
                    ...left.flatMap((a) => shelvesO(a, D, s, L, false)),
                    ...right.flatMap((a) => shelvesO(a, D, s, L, true)),
                    ...above.flatMap((o) => shelvesA(o, D, es, Le, false)),
                    ...below.flatMap((o) => shelvesA(o, D, es, Le, true)),
                  ],
                }));
              }
            }
          }
        }
      }
    };

    /** Pose une disposition en entier, ou rien (une pose refusée, par exemple qui séparerait les ouvertures, annule tout). */
    const commit = (l: Layout): boolean => {
      let n = 0;
      for (const t of l.tables) {
        if (!this.tryPlace(STACKS_TABLE, t)) { this.undo(n); return false; }
        n++;
      }
      for (const c of l.shelves) {
        if (!this.tryPlace(prop, c)) { this.undo(n); return false; }
        n++;
      }
      return true;
    };
    /** À l'abandon : seule une partie des rayonnages du bloc reste debout (tirage sur le flux de la salle). */
    const ruin = (l: Layout): Layout => (this.ruined ? { ...l, shelves: l.shelves.filter(() => this.rng.chance(STACKS_RUIN_KEEP)) } : l);
    const first = (ok: (l: Layout) => boolean): Layout | null => {
      for (const l of best) {
        if (!ok(l)) continue;
        const r = ruin(l);
        if (commit(r)) return r;
      }
      return null;
    };
    const order: (() => void)[] = kind === 'reading' ? [readingLayouts, aislesLayouts] : [aislesLayouts, readingLayouts];
    /** Bloc et tables posés (rien si aucune disposition ne tient). */
    const lay = (): { tables: Candidate[]; shelves: Candidate[] } => {
      scan();
      let chosen: Layout | null = null;
      for (const search of order) {
        best.length = 0;
        search();
        // travées sans table possible : l'autre variante d'abord, ces travées en dernier recours
        chosen = first((l) => search !== aislesLayouts || l.tables.length > 0);
        if (chosen) break;
      }
      if (!chosen) {
        best.length = 0;
        aislesLayouts();
        chosen = first(() => true);
      }
      const tables = chosen ? [...chosen.tables] : [];
      const shelves = chosen ? chosen.shelves : [];
      if (this.ruined) {
        // rayonnages restés au milieu : la plupart penchés (10 à 35°), quelques-uns cassés ; posés en dernier par
        // `commit`, ce sont les derniers objets de la salle
        for (const p of this.out.slice(this.out.length - shelves.length)) {
          if (!this.rng.chance(STACKS_RUIN_TILT)) continue;
          p.tilt = Math.round(STACKS_TILT[0] + this.rng.next() * (STACKS_TILT[1] - STACKS_TILT[0])) * (this.rng.chance(0.5) ? 1 : -1);
          if (this.rng.chance(STACKS_RUIN_BROKEN)) p.prop = `${p.prop}-broken`;
        }
      }
      // sans table dans la disposition : au plus près du centre, à une case du bloc
      if (tables.length === 0) {
        const t = this.centerCandidates(STACKS_TABLE).find((c) => shelves.every((r) => apart(r, c)) && this.tryPlace(STACKS_TABLE, c));
        if (t) tables.push(t);
      }
      return { tables, shelves };
    };
    // grande bibliothèque : le cartouche quitte le centre (ses cases rendues au bloc) pour une allée près d'un angle ;
    // sans place pour lui, le bloc est reposé autour du cartouche au centre
    const relabel = this.moveLabel && !this.keepsFree && this.labelHeld.length > 0;
    if (relabel) for (const k of this.labelHeld) this.free.add(k);
    let { tables, shelves } = lay();
    if (relabel) {
      this.label = this.labelSpot();
      if (this.label) {
        for (const p of touchedCells(this.label)) this.free.delete(pointKey(p));
      } else {
        this.undo(tables.length + shelves.length);
        for (const k of this.labelHeld) this.free.delete(k);
        ({ tables, shelves } = lay());
      }
    }
    // allées : cases autour du bloc et des tables, qui doivent rester atteintes depuis les ouvertures
    const aisles = new Set<string>();
    for (const r of [...shelves, ...tables]) {
      for (const p of rectCellsOf({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 })) {
        const k = pointKey(p);
        if (this.pass.has(k)) aisles.add(k);
      }
    }
    const reached = this.reachable();
    for (const k of [...aisles]) if (!reached.has(k)) aisles.delete(k);
    // rayonnages muraux jointifs, murs longs d'abord, à une case au moins du bloc et des tables (pas entre eux)
    let placed = shelves.length;
    const others: Rect[] = [...shelves, ...tables];
    const fp = PROP_FOOTPRINT[prop]!;
    const sides = horizontal ? (['n', 's', 'w', 'e'] as const) : (['w', 'e', 'n', 's'] as const);
    const keepAisles = (c: Candidate): boolean => {
      if (!others.every((r) => apart(r, c)) || !this.tryPlace(prop, c)) return false;
      const now = this.reachable();
      if ([...aisles].every((k) => now.has(k))) return true;
      this.undo(1);
      return false;
    };
    if (this.ruined) {
      // À l'abandon : contre les murs en désordre (règle `wall`), une place sur deux ; renversés ou cassés ensuite
      // par l'état comme le reste du mobilier
      for (const c of this.wallCandidates(prop)) {
        if (placed >= max || !room()) break;
        if (this.rng.chance(0.5) && keepAisles(c)) placed++;
      }
    }
    for (const side of this.ruined ? [] : sides) {
      const [lo, hi] = side === 'n' || side === 's' ? [b.x, b.x + b.w] : [b.y, b.y + b.h];
      for (let a = lo; a + fp.w <= hi && placed < max && room();) {
        const c = this.wallRowCandidate(prop, side, a);
        if (c && keepAisles(c)) { placed++; a += fp.w; continue; }
        a++;
      }
    }
    if (tables.length > 0 || shelves.length > 0) this.stacked = true;
    return placed;
  }

  /**
   * Objets d'appoint d'une grande bibliothèque (éléments `onlyStacks`, après les travées) : jusqu'à `n` exemplaires 1×1,
   * chacun dans une case libre qui ne coupe rien : ni passage (ses voisines praticables restent reliées autour d'elle),
   * ni seul accès d'un rayonnage, d'une table ou d'un objet voisin, ni contre un autre objet d'appoint (sauf une pile de
   * livres, par un coin), et toutes les allées restent atteintes depuis les ouvertures. Places préférées : le lutrin au
   * bout d'une table (à défaut à côté d'elle, puis au bout d'une rangée) ; l'échelle contre le bout d'un rayonnage,
   * sinon contre un mur, dos à lui ; la pile de livres contre un rayonnage ou une table ; le globe là où le sol est le
   * plus dégagé ; à préférence égale, ordre tiré. À l'abandon, une échelle est tombée (`tilt` de 50 à 80°) et les piles
   * de livres sont deux fois plus nombreuses, la plupart jetées n'importe où (seul le passage entre les ouvertures est
   * gardé). Renvoie le nombre d'objets posés.
   */
  placeNooks(prop: PropId, n: number, allowed: () => boolean): number {
    const open = (x: number, y: number) => { const k = `${x},${y}`; return this.full.has(k) && this.pass.has(k); };
    const occ = (x: number, y: number) => this.occupied.has(`${x},${y}`);
    const propAt = new Map<string, PlacedProp>();
    for (const p of this.out) for (const c of rectCellsOf(p)) propAt.set(pointKey(c), p);
    /** Le pas de côté `(dx, dy)` depuis `c` mène-t-il au bout (côté court) d'un rayonnage ? */
    const shelfEnd = (c: Point, dx: number, dy: number): boolean => {
      const p = propAt.get(`${c.x + dx},${c.y + dy}`);
      return p !== undefined && /^bookshelf/.test(p.prop) && (dx !== 0 ? p.w > p.h : p.h > p.w);
    };
    const near = (c: Point, r: Rect) => Math.max(r.x - c.x, c.x - (r.x + r.w - 1), r.y - c.y, c.y - (r.y + r.h - 1), 0);
    const tables = this.out.filter((p) => p.prop === STACKS_TABLE || p.prop === `${STACKS_TABLE}-broken`);
    const extras = (): PlacedProp[] => this.out.filter((p) => NOOK_PROPS.has(p.prop));
    /** La case `c` est-elle le seul accès d'un objet voisin (aucune autre case praticable ne le borde) ? */
    const soleAccess = (c: Point): boolean => N4.some(([dx, dy]) => {
      const q = { x: c.x + dx, y: c.y + dy };
      if (!occ(q.x, q.y)) return false;
      const cells = rectCellsOf(propAt.get(pointKey(q)) ?? { x: q.x, y: q.y, w: 1, h: 1 });
      const mine = new Set(cells.map(pointKey));
      return !cells.some((r) => N4.some(([ex, ey]) => {
        const t = { x: r.x + ex, y: r.y + ey };
        return !mine.has(pointKey(t)) && (t.x !== c.x || t.y !== c.y) && open(t.x, t.y);
      }));
    });
    /**
     * Les cases praticables autour de `c` restent-elles reliées entre elles sans passer par `c` ? Parcours des huit
     * voisines dans l'ordre : les voisines par un côté doivent tomber dans une seule suite de cases praticables.
     */
    const RING = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;
    const simple = (c: Point): boolean => {
      const o = RING.map(([dx, dy]) => open(c.x + dx, c.y + dy));
      const start = o.indexOf(false);
      if (start < 0) return true;
      let runs = 0, inRun = false, side = false;
      for (let i = 1; i <= 8; i++) {
        const j = (start + i) % 8;
        if (o[j]) { inRun = true; if (j % 2 === 0) side = true; continue; }
        if (inRun && side) runs++;
        inRun = false;
        side = false;
      }
      return runs <= 1;
    };
    const scattered = this.ruined && prop === 'book-pile';
    let placed = 0;
    // à l'abandon, deux fois plus de livres, jetés au sol
    for (let k = 0; k < (scattered ? 2 * n : n) && allowed(); k++) {
      const loose = scattered && this.rng.chance(NOOK_SCATTERED);
      const before = this.reachable();
      // allées : cases praticables voisines d'un objet, atteintes depuis les ouvertures
      const aisles = [...before].filter((key) => {
        const [x, y] = key.split(',').map(Number) as [number, number];
        return N4.some(([dx, dy]) => occ(x + dx, y + dy));
      });
      const list: { c: Point; score: number; rot: Rot }[] = [];
      for (const c of this.rng.shuffle(this.cells)) {
        const key = pointKey(c);
        if (!this.free.has(key) || occ(c.x, c.y) || !before.has(key)) continue;
        if (!loose) {
          if (!simple(c)) continue;
          if (soleAccess(c)) continue;
        }
        // dos à l'objet ou au mur voisin le plus parlant
        const sides = (['n', 'e', 's', 'w'] as const).map((side) => {
          const [dx, dy] = SIDE_VEC[side];
          const end = shelfEnd(c, dx, dy);
          const shelf = /^bookshelf/.test(propAt.get(`${c.x + dx},${c.y + dy}`)?.prop ?? '');
          return { side, rank: end ? 0 : shelf ? 1 : this.isWall(c.x + dx, c.y + dy) ? 2 : occ(c.x + dx, c.y + dy) ? 3 : 4 };
        }).sort((a, b) => a.rank - b.rank);
        const back = prop === 'library-ladder' ? sides.find((q) => q.rank !== 1) ?? sides[0]! : sides[0]!;
        let score: number;
        switch (prop) {
          case 'lectern': {
            // au bout d'une table (dans l'axe), sinon à côté, sinon au bout d'une rangée
            const t = tables.find((r) => near(c, r) === 1);
            const inLine = t !== undefined && (t.w > t.h ? c.y >= t.y && c.y < t.y + t.h : c.x >= t.x && c.x < t.x + t.w);
            score = inLine ? 0 : t ? 2 : back.rank === 0 ? 3 : 5;
            break;
          }
          case 'library-ladder': score = back.rank; break;
          case 'book-pile': score = back.rank <= 1 || tables.some((t) => near(c, t) === 1) ? 0 : 2; break;
          default: {
            let openN = 0;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (open(c.x + dx, c.y + dy)) openN++;
            score = 9 - openN;
          }
        }
        // échelle : contre le bout d'un rayonnage ou contre un mur
        if (prop === 'library-ladder' && back.rank !== 0 && back.rank !== 2) continue;
        // jamais contre un autre objet d'appoint (une pile de livres peut en toucher un par un coin)
        const touches = (p: Rect) => N4.some(([dx, dy]) => near({ x: c.x + dx, y: c.y + dy }, p) === 0);
        if (!loose && extras().some((p) => near(c, p) === 1 && (prop !== 'book-pile' || touches(p)))) continue;
        const rot = back.rank <= 3 ? SIDE_ROT[back.side] : this.rng.pick([0, 90, 180, 270] as const);
        list.push({ c, score: loose ? 0 : score, rot });
      }
      list.sort((a, b) => a.score - b.score);
      let ok = false;
      for (const { c, rot } of list) {
        if (!this.tryPlace(prop, { x: c.x, y: c.y, w: 1, h: 1, rot })) continue;
        const now = this.reachable();
        // les objets d'appoint voisins (par un coin) ne coupent toujours aucun passage
        const cut = !loose && extras().some((p) => p !== this.out[this.out.length - 1] && near(c, p) === 1 && !simple(p));
        if (cut || (!loose && !aisles.every((key) => key === pointKey(c) || now.has(key)))) { this.undo(1); continue; }
        const p = this.out[this.out.length - 1]!;
        if (this.ruined && prop === 'library-ladder') {
          p.tilt = Math.round(NOOK_LADDER_TILT[0] + this.rng.next() * (NOOK_LADDER_TILT[1] - NOOK_LADDER_TILT[0])) * (this.rng.chance(0.5) ? 1 : -1);
        }
        propAt.set(pointKey(c), p);
        ok = true;
        break;
      }
      if (!ok) break;
      placed++;
    }
    return placed;
  }

  /**
   * Place du cartouche déplacé d’une bibliothèque ou d’un atelier : une ou deux cases côte à côte (selon sa largeur) libres et
   * non prises, chacune entourée de cases de la salle (dans une allée, jamais contre une paroi), au plus près d'un
   * angle de l'emprise ; null sans place.
   */
  private labelSpot(): Rect | null {
    const b = this.bounds;
    const sample = labelRectAt(this.room, 0, 0);
    const usable = (x: number, y: number): boolean => {
      const k = `${x},${y}`;
      if (!this.free.has(k) || this.occupied.has(k)) return false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (this.isWall(x + dx, y + dy) || this.cocoons?.has(`${x + dx},${y + dy}`)) return false;
      }
      return true;
    };
    const corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]] as const;
    let best: { r: Rect; d: number } | null = null;
    for (const c of this.cells) {
      if (!usable(c.x, c.y)) continue;
      // une case si le cartouche y tient (un chiffre), sinon deux côte à côte, le cartouche à cheval sur leur joint
      const spots = sample.w <= 1 ? [c.x + 0.5] : usable(c.x + 1, c.y) ? [c.x + 1] : [];
      for (const cx of spots) {
        const cy = c.y + 0.5;
        const d = Math.min(...corners.map(([x, y]) => Math.hypot(cx - x, cy - y)));
        if (!best || d < best.d - 1e-9) best = { r: labelRectAt(this.room, cx, cy), d };
      }
    }
    return best?.r ?? null;
  }

  /**
   * La grue et la chaloupe se posent ensemble. Si le cartouche du numéro, au centre, leur prend la place, il
   * gagne un angle de la rive sèche (`moveLabel`). Sans paire accessible, une bitte marque le bord du quai.
   */
  placeMooring(): void {
    const scattered = this.scatterCandidates('dock-crane');
    const shore = () => scattered.filter(c =>
      this.free.has(pointKey(c)) && N4.some(([dx, dy]) => this.water.has(pointKey({ x: c.x + dx, y: c.y + dy }))));
    // La grue consomme une case sèche avant la dernière empreinte, comme pour le reste du mobilier.
    const crane = DECOR_DENSITY * this.freeCount >= 1;
    if (crane && (this.moor(shore()) || this.moorAwayFromLabel(shore))) return;
    // quai étroit : l'embarcation seule, au besoin contre un seuil, la grue si une case de rive le permet
    if (this.moorLast(crane ? shore : () => [])) return;
    if (!shore().some(c => this.tryPlace('bollard', c))) {
      this.wallCandidates('bollard').some(c => this.tryPlace('bollard', c));
    }
  }

  /**
   * Pose une embarcation (la plus grande qui tient) et sa grue sur une case de rive le long de son flanc ; sans
   * `withCrane`, l'embarcation reste seule si aucune case de rive ne reçoit la grue.
   */
  private moor(shore: readonly Candidate[], withCrane = true): boolean {
    for (const prop of BOATS) {
      for (const boat of this.candidates({ rule: 'mooring' }, prop)) {
        const alongside = shore.filter(c => boat.w > boat.h
          ? c.x >= boat.x && c.x < boat.x + boat.w && Math.abs(boat.y - c.y) === 1
          : c.y >= boat.y && c.y < boat.y + boat.h && Math.abs(boat.x - c.x) === 1);
        if ((withCrane && alongside.length === 0) || !this.tryPlace(prop, boat)) continue;
        if (alongside.some(c => this.tryPlace('dock-crane', c)) || !withCrane) return true;
        this.undo(1);
      }
    }
    return false;
  }

  /**
   * Dernier essai : l'eau aux abords des ouvertures s'offre aussi à l'embarcation. Une case d'eau ne sert pas au
   * passage, que le placeur garantit sur le sec ; le numéro et sa marge restent dégagés.
   */
  private moorLast(shore: () => Candidate[]): boolean {
    const added = this.lastWet.filter(k => !this.wetFree.has(k) && !this.occupied.has(k));
    for (const k of added) this.wetFree.add(k);
    const done = this.moor(shore(), false);
    for (const k of added) this.wetFree.delete(k);
    return done;
  }

  /** Nouvel essai d'amarrage, le cartouche déplacé près d'un angle ; tout est rétabli en cas d'échec. */
  private moorAwayFromLabel(shore: () => Candidate[]): boolean {
    if (!this.moveLabel || this.keepsFree || this.label || (this.labelHeld.length === 0 && this.labelWet.length === 0)) {
      return false;
    }
    const held = this.labelHeld.filter(k => !this.free.has(k));
    const wet = this.labelWet.filter(k => !this.wetFree.has(k));
    for (const k of held) this.free.add(k);
    for (const k of wet) this.wetFree.add(k);
    const label = this.labelSpot();
    const under = label ? touchedCells(label).map(pointKey) : [];
    const taken = under.filter(k => this.free.delete(k)), takenWet = under.filter(k => this.wetFree.delete(k));
    if (label && this.moor(shore())) {
      this.label = label;
      return true;
    }
    for (const k of taken) this.free.add(k);
    for (const k of takenWet) this.wetFree.add(k);
    for (const k of held) this.free.delete(k);
    for (const k of wet) this.wetFree.delete(k);
    return false;
  }

  /** Classe les poses qui dépendent d'un autre objet après le tirage de leurs candidats. */
  orderedCandidates(item: RecipeItem, prop: PropId): Candidate[] {
    const candidates = this.candidates(item, prop);
    if (item.atEnd) {
      const wide = this.bounds.w >= this.bounds.h;
      const cross = wide ? this.bounds.y + this.bounds.h / 2 : this.bounds.x + this.bounds.w / 2;
      const offset = (c: Candidate) => Math.abs((wide ? c.y + c.h / 2 : c.x + c.w / 2) - cross);
      const shortWall = (c: Candidate) => (c.rot % 180 === 90) === wide;
      const distance = (c: Candidate) => this.openings.reduce((d, p) =>
        Math.min(d, Math.abs(p.x + 0.5 - c.x - c.w / 2) + Math.abs(p.y + 0.5 - c.y - c.h / 2)), Infinity);
      return candidates.sort((a, b) => Number(shortWall(b)) - Number(shortWall(a)) || offset(a) - offset(b)
        || (this.openings.length ? distance(b) - distance(a) : 0));
    }
    const opening = item.near === 'entrance' ? this.openings[0] : undefined;
    const anchorProps = new Set<PropId>();
    for (let prop = item.near; prop && prop !== 'entrance'; prop = PROP_FOOTPRINT[prop]?.smaller) anchorProps.add(prop);
    const anchor = opening ? { ...opening, w: 1, h: 1 } : this.out.find(p => anchorProps.has(p.prop));
    const gap = item.gap ?? 0;
    if (anchor) return candidates.map(c => ({ c, score: Math.abs(placementGap(c, anchor) - gap) }))
      .sort((a, b) => a.score - b.score).map(({ c }) => c);
    if (item.prop === 'minecart') {
      const railLength = (c: Candidate, dx: number, dy: number) => {
        let length = 1;
        for (const sign of [-1, 1]) for (let i = 1; i <= 2; i++) {
          const key = pointKey({ x: c.x + sign * i * dx, y: c.y + sign * i * dy });
          if (!this.free.has(key) || this.occupied.has(key)) break;
          length++;
        }
        return length;
      };
      return candidates.map(c => ({ c, score: Math.max(railLength(c, 1, 0), railLength(c, 0, 1)) }))
        .sort((a, b) => b.score - a.score).map(({ c }) => c);
    }
    return candidates;
  }

  candidates(item: Pick<RecipeItem, 'rule'>, prop: PropId): Candidate[] {
    switch (item.rule) {
      case 'cargo': return this.cargoCandidates(prop);
      case 'mooring': {
        if (prop === 'bollard') return this.wallCandidates(prop);
        // Accoster par le flanc qui longe le plus de cases sèches. À égalité, préférer le milieu du bassin.
        const bank = (c: Candidate) => rectCellsOf(c).reduce((sum, p) => {
          const sides = c.w > c.h ? [[0, -1], [0, 1]] as const : [[-1, 0], [1, 0]] as const;
          return sum + sides.filter(([dx, dy]) => {
            const k = pointKey({ x: p.x + dx, y: p.y + dy });
            return this.free.has(k);
          }).length;
        }, 0);
        const wet = this.centerCandidates(prop).filter(c => rectCellsOf(c).every(p => this.wetFree.has(pointKey(p))));
        return wet.map(c => ({ c, bank: bank(c) })).sort((a, b) => b.bank - a.bank).map(({ c }) => c);
      }
      case 'wall':
      case 'wall-row':
      case 'stacks': return this.wallCandidates(prop);
      case 'corner': return this.cornerCandidates(prop);
      case 'center': return this.centerCandidates(prop);
      case 'scatter': return this.scatterCandidates(prop);
      case 'row': return [];
    }
  }
}

/** Stocks pleins (spec lieux et états §11 point 6) : fourchettes des objets « stock » multipliées par 1,5. */
const FULL_STOCK = 1.5;
/** Occupé : nombre d'exemplaires d'un élément `fill` du mobilier repoussé contre les murs. */
const PUSHED_FILL = [2, 4] as const;

/**
 * Recette d'une fonction modifiée par l'état (spec lieux et états §7 et §11 point 6), avant la pose :
 * - En activité : les fourchettes `count` des objets « stock » sont multipliées par 1,5, arrondies au-dessus
 *   (le nombre de tirages ne change pas) ;
 * - À l'abandon : les rangées `wall-row` sont posées en désordre, par la règle `wall` (spec style symétrique §6 ter) ;
 *   les travées `stacks` gardent leur règle, mises en désordre par la pose (`RoomPlacer.placeStacks`) ;
 * - Occupé : le mobilier est repoussé contre les murs (règle `wall`, travées `stacks` comprises) ; un élément `fill`
 *   devient `PUSHED_FILL` exemplaires.
 * Les éléments gardent leur ordre. Sans état, ou quand l'état ne change aucun élément, la recette est rendue telle
 * quelle (même tableau).
 */
export function stateRecipe(recipe: readonly RecipeItem[], state?: StateId): readonly RecipeItem[] {
  const out = changedRecipe(recipe, state);
  // rien de changé : la recette elle-même, pour que le repli « au moins un objet » ne la réessaie pas deux fois
  return out.every((item, i) => item === recipe[i]) ? recipe : out;
}

function changedRecipe(recipe: readonly RecipeItem[], state?: StateId): readonly RecipeItem[] {
  switch (state) {
    case 'blockade':
      return recipe.map(item => {
        if (item.underBlockade) return { ...item, prop: item.underBlockade };
        if (PROP_TAG[item.prop] === 'stock') return { ...item, count: [1, 1] as const };
        return item;
      });
    case 'active':
      return recipe.map((item) => (PROP_TAG[item.prop] === 'stock' && item.count !== 'fill'
        ? { ...item, count: [Math.ceil(item.count[0] * FULL_STOCK), Math.ceil(item.count[1] * FULL_STOCK)] as const }
        : item));
    case 'ruined':
      // les travées `stacks` gardent leur règle : la pose les met en désordre (`RoomPlacer.ruined`)
      return recipe.map((item) => (item.rule === 'wall-row' ? { ...item, rule: 'wall' as const } : item));
    case 'occupied':
      // un remplissage (bancs du temple) repoussé contre les murs ne garde que quelques exemplaires
      return recipe.map((item) => (PROP_TAG[item.prop] !== 'furniture' || item.rule === 'wall' ? item
        : { ...item, rule: 'wall' as const, count: item.count === 'fill' ? PUSHED_FILL : item.count }));
    default:
      return recipe;
  }
}

const mod = (a: number, m: number): number => ((a % m) + m) % m;

/**
 * Pose jusqu'à `n` exemplaires de l'élément `item` tant que `allowed()`, en passant à la variante plus petite
 * quand l'empreinte ne tient pas. `spaced` (copies d'un élément central d'une très grande salle) : chaque copie
 * garde au moins une case libre autour des précédentes ; une copie de même empreinte et de même rotation que la
 * première se pose aussi sur sa grille (pas de l'empreinte plus une case), d'où des rangées au plus près du
 * centre. Une copie en variante `smaller` ou dans l'autre rotation est seulement espacée, pas alignée.
 */
export function placeItem(placer: RoomPlacer, item: RecipeItem, n: number, allowed: () => boolean, spaced = false): void {
  if (item.unlessStacks && placer.stacked) return;
  if (item.onlyStacks) {
    if (placer.stacked) placer.placeNooks(item.prop, n, allowed);
    return;
  }
  if (item.rule === 'stacks' && placer.minSide >= STACKS_MIN_SIDE) {
    placer.placeStacks(item.prop, n, allowed);
    return;
  }
  if (item.rule === 'mooring') {
    if (n > 0 && allowed()) placer.placeMooring();
    return;
  }
  if (item.rule === 'row') {
    let prop: PropId | undefined = item.prop;
    while (prop !== undefined && placer.placeRows(prop, n, allowed) === 0) prop = PROP_FOOTPRINT[prop]!.smaller;
    return;
  }
  if (item.rule === 'wall-row') {
    // rangées le long des murs longs ; si aucune empreinte n'y tient (petite salle, murs longs pris), règle `wall`
    for (let prop: PropId | undefined = item.prop; prop !== undefined; prop = PROP_FOOTPRINT[prop]!.smaller) {
      if (placer.placeWallRows(prop, n, allowed) > 0) return;
    }
  }
  const lists = new Map<PropId, Candidate[]>();
  const list = (p: PropId) => lists.get(p) ?? lists.set(p, placer.orderedCandidates(item, p)).get(p)!;
  const mine: Candidate[] = [];
  const fits = (c: Candidate): boolean => {
    if (!spaced || mine.length === 0) return true;
    const a = mine[0]!;
    if (c.w === a.w && c.h === a.h && c.rot === a.rot && (mod(c.x - a.x, a.w + 1) !== 0 || mod(c.y - a.y, a.h + 1) !== 0)) return false;
    return mine.every((m) => apart(m, c));
  };
  for (let k = 0; k < n && allowed(); k++) {
    let ok = false;
    for (let prop: PropId | undefined = item.prop; prop !== undefined && !ok; prop = PROP_FOOTPRINT[prop]!.smaller) {
      const candidates = list(prop);
      const group = item.cluster && mine.length % item.cluster ? mine[mine.length - mine.length % item.cluster] : undefined;
      const ranked = group ? [...candidates].sort((a, b) => placementGap(a, group) - placementGap(b, group)) : candidates;
      const c = ranked.find(q => fits(q) && placer.tryPlace(prop!, q));
      if (c) { ok = true; mine.push(c); }
    }
    if (!ok) break;
  }
}

/**
 * Décor d'un niveau (spec §6.1) : chaque salle reçoit les objets de la recette de sa fonction, éléments
 * traités dans l'ordre, sur le sous-flux `fork('decor').fork('room-<id>')`. Les objets évitent les cases
 * partielles, les ouvertures et leurs voisines, le cartouche (marge d'une demi-case), les piliers des salles
 * `pillarRooms` et l'eau (sauf la grille d'égout) ; ils laissent les ouvertures reliées entre elles. Une salle
 * sans aucune case libre perd la marge du cartouche et l'exclusion des voisines des ouvertures (repli). La pose
 * s'arrête à `DECOR_DENSITY` des cases libres, sauf pour les éléments `fill`. Dans une très grande salle, les
 * nombres tirés sont multipliés par le facteur de taille (sauf objets centraux uniques), les copies d'un objet
 * central se posent espacées au plus près du centre et un élément d'angle sans assez d'angles libres suit les
 * murs. Si la recette n'a rien posé, ses éléments sont réessayés un par un sans limite de densité jusqu'à en
 * poser un. Une empreinte qui ne tient pas est remplacée par sa variante `smaller`, sinon omise. `partial` :
 * cases partielles du niveau (`buildGeometry(level).partialCells`), à passer si on les a déjà ; calculées sinon.
 * `state` : modificateurs de l'état (`stateRecipe`) ; non défini, la recette est posée telle quelle. `keepFree` :
 * cases laissées libres en plus (zones d'escalier et leurs abords, voir `RoomPlacer`). Un élément `stacks` d'une
 * grande salle (petit côté ≥ `STACKS_MIN_SIDE`) pose ses rayonnages jusqu'à la densité, sans tirer de nombre
 * (`RoomPlacer.placeStacks`) ; un élément `unlessStacks` est alors omis, et le cartouche du numéro peut quitter le
 * centre pour une allée près d'un angle : `labels` reçoit alors son rectangle, à dessiner à la place de
 * `labelRect` et à laisser libre par la suite du décor.
 */
export function placeDecor(
  level: Level,
  theme: Theme,
  functions: ReadonlyMap<number, string>,
  pillarRooms: readonly number[],
  water: ReadonlySet<string>,
  seed: string,
  partial?: ReadonlySet<string>,
  state?: StateId,
  keepFree?: ReadonlySet<string>,
  labels?: Map<number, Rect>,
  cocoons?: ReadonlySet<string>,
  aisles?: Set<string>,
): PlacedProp[] {
  const decor = new Rng(seed).fork('decor');
  let owners: Map<string, number> | null = null;
  const out: PlacedProp[] = [];
  for (const room of level.rooms) {
    const fn = theme.functions.find((f) => f.id === functions.get(room.id));
    if (!fn || fn.recipe.length === 0) continue;
    partial ??= new Set(buildGeometry(level).partialCells.map(pointKey));
    owners ??= floorOwners(level);
    const rng = decor.fork(`room-${room.id}`);
    const placer = new RoomPlacer(level, room, rng, partial, owners, pillarRooms.includes(room.id), water, undefined, keepFree, {
      cocoons, dryAccess: fn.water === 'dock' || fn.water === 'bath',
    });
    placer.ruined = state === 'ruined';
    placer.moveLabel = true;
    const dense = () => placer.covered >= DECOR_DENSITY * placer.freeCount;
    // très grandes salles : facteur de taille ; k = 1 sous 80 cases libres, sans aucun tirage de plus
    const k = Math.max(1, Math.floor(placer.freeCount / CELLS_PER_FACTOR));
    const recipe = stateRecipe(fn.recipe, state);
    const essential = recipe.find(item => item.essential);
    if ((essential?.rule === 'center' && labels) || (theme.id === 'flotilla' && recipe[0]?.rule === 'center')) {
      placer.reserveCornerLabel();
    }
    if (fn.aisle === true) placer.reserveAisle();
    const ordered = recipe.map((item, i) => ({ item, i }));
    if (essential) ordered.sort((a, b) => Number(!!b.item.essential) - Number(!!a.item.essential));
    for (const { item, i } of ordered) {
      // objets d'appoint d'une grande bibliothèque : rien, pas même un tirage, sans travées
      if (item.onlyStacks && !placer.stacked) continue;
      const fill = item.count === 'fill';
      // travées d'une grande bibliothèque : rayonnages posés jusqu'à la densité
      const stacks = item.rule === 'stacks' && placer.minSide >= STACKS_MIN_SIDE;
      const base = item.count === 'fill' || stacks ? Infinity : rng.int(item.count[0], item.count[1]);
      // l'unicité tient à l'objet central de la recette d'origine, pas à la règle de l'état : un télescope repoussé
      // contre les murs (Occupé) reste unique ; `stateRecipe` garde l'ordre des éléments
      // objets d'appoint : nombre tiré pour une grande salle, multiplié par la moitié du facteur de taille pour les
      // lutrins, les échelles et les piles de livres ; jusqu'à `STACKS_DENSITY` comme les travées
      const nook = NOOK_FILLERS.has(item.prop) ? Math.max(1, Math.floor(k / 2)) : 1;
      const factor = UNIQUE_CENTER.has(item.prop) && fn.recipe[i]!.rule === 'center' ? 1 : item.onlyStacks ? nook : k;
      const limitedStock = state === 'blockade' && (PROP_TAG[item.prop] === 'stock' || item.underBlockade !== undefined);
      const n = limitedStock || item.fixedCount ? base : base * factor;
      const allowed = fill ? () => true
        : item.onlyStacks ? () => placer.covered < STACKS_DENSITY * placer.freeCount : () => !dense();
      placer.countsCover = !fill;
      const before = placer.out.length;
      placeItem(placer, item, n, () => allowed() || (!!item.essential && placer.out.length === before),
        item.rule === 'center' && factor >= 2);
      if (fn.aisle === item.prop && placer.out[before]) placer.reserveAisle(placer.out[before]);
      // un élément d'angle qui n'a pas trouvé assez d'angles continue le long des murs, jusqu'au nombre tiré
      const left = n - (placer.out.length - before);
      if (item.rule === 'corner' && k >= 2 && left > 0) placeItem(placer, { ...item, rule: 'wall' }, left, allowed);
    }
    // au moins un objet par salle : sans limite de densité, un élément après l'autre jusqu'à en poser un ; les
    // éléments dont l'état a changé la règle sont réessayés avec leur règle d'origine
    for (const item of recipe === fn.recipe ? recipe : [...recipe, ...fn.recipe]) {
      if (placer.out.length > 0) break;
      placer.countsCover = item.count !== 'fill';
      placeItem(placer, item, 1, () => true);
    }
    out.push(...placer.out);
    if (aisles) for (const key of placer.aisle) aisles.add(key);
    if (placer.label) labels?.set(room.id, placer.label);
  }
  return out;
}
