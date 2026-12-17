import { pointKey, type Point, type Rect } from '../core/geometry';
import type { Level, Room } from '../core/model';
import { Rng } from '../core/rng';
import { shapeBounds, shapeCells } from '../core/shapes';
import { buildGeometry } from '../render/geometry';
import { pillarCenters } from '../render/parts/pillars';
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
  altar: { w: 2, h: 1 },
  anvil: { w: 1, h: 1 },
  barrel: { w: 1, h: 1 },
  bedroll: { w: 1, h: 2 },
  bones: { w: 1, h: 1 },
  candles: { w: 1, h: 1 },
  carcass: { w: 2, h: 1, smaller: 'bones' },
  'cell-bars': { w: 2, h: 2 },
  chains: { w: 1, h: 1 },
  chest: { w: 1, h: 1 },
  coffin: { w: 1, h: 2 },
  coins: { w: 2, h: 2, smaller: 'coin-pile' },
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
  table: { w: 3, h: 1 },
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
  nest: { w: 2, h: 2, smaller: 'bones' },
  mushrooms: { w: 1, h: 1 },
  chasm: { w: 2, h: 2, smaller: 'boulder' },
  crystals: { w: 1, h: 1 },
  pew: { w: 3, h: 1 },
  bed: { w: 1, h: 2, smaller: 'bedroll' },
  bookshelf: { w: 2, h: 1 },
  firepit: { w: 1, h: 1 },
  cage: { w: 1, h: 1 },
  totem: { w: 1, h: 1 },
  cauldron: { w: 1, h: 1 },
  'summoning-circle': { w: 3, h: 3, smaller: 'candles' },
  telescope: { w: 1, h: 1 },
  minecart: { w: 1, h: 1 },
  ore: { w: 1, h: 1 },
  'tool-rack': { w: 2, h: 1 },
  tree: { w: 1, h: 1 },
  fountain: { w: 2, h: 2, smaller: 'urn' },
  'round-table': { w: 3, h: 3, smaller: 'table' },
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
};

/**
 * Très grandes salles (spec 5a §6.1) : une salle de `casesLibres` cases libres strictes multiplie les nombres
 * tirés par `k = max(1, floor(casesLibres / 40))`.
 */
const CELLS_PER_FACTOR = 40;
/** Objets centraux uniques : jamais multipliés par le facteur de taille. */
const UNIQUE_CENTER: ReadonlySet<PropId> = new Set(['throne', 'altar', 'sarcophagus', 'summoning-circle', 'fountain', 'telescope']);

/** Seuls la grille d'égout et les débris flottants (Inondé) se posent dans l'eau. */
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
export class RoomPlacer {
  readonly out: PlacedProp[] = [];
  private readonly cells: Point[];
  /** Cases entières de la salle (ni partielles ni hors salle) : le reste compte comme paroi. */
  private readonly full: Set<string>;
  private readonly free: Set<string>;
  private readonly wetFree: Set<string>;
  private readonly occupied = new Set<string>();
  private readonly openings: Point[];
  private readonly pass: Set<string>;
  private readonly components: number;
  private readonly bounds: Rect;
  readonly freeCount: number;
  /** Cases couvertes par les objets hors éléments `fill`. */
  covered = 0;
  /** L'élément en cours compte-t-il dans la densité ? */
  countsCover = true;

  constructor(
    level: Level,
    private readonly room: Room,
    private readonly rng: Rng,
    partial: ReadonlySet<string>,
    owners: ReadonlyMap<string, number>,
    pillars: boolean,
    water: ReadonlySet<string>,
    occupied: ReadonlySet<string> = new Set(),
    keepFree: ReadonlySet<string> = new Set(),
  ) {
    this.cells = shapeCells(room.shape);
    this.bounds = shapeBounds(room.shape);
    this.full = new Set(this.cells.map(pointKey).filter((k) => !partial.has(k)));
    this.openings = openingsOf(room, owners);
    // cases touchées par un pilier : interdites aux objets ; seule la case de son centre bloque le passage
    // (un pilier d'une demi-case laisse passer à côté de lui dans les cases qu'il ne fait qu'effleurer)
    const pillarCells = new Set<string>();
    const pillarCores = new Set<string>();
    if (pillars) {
      for (const [cx, cy] of pillarCenters(room, level)) {
        pillarCores.add(pointKey({ x: Math.floor(cx), y: Math.floor(cy) }));
        for (const x of [Math.floor(cx - 0.25), Math.floor(cx + 0.25)]) {
          for (const y of [Math.floor(cy - 0.25), Math.floor(cy + 0.25)]) pillarCells.add(pointKey({ x, y }));
        }
      }
    }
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
    // la densité se compte sur les cases libres strictes : une salle repliée ne reçoit que ses éléments `fill`
    // et l'objet garanti par « au moins un objet par salle »
    this.freeCount = cells.dry.size;
    // repli des petites salles (spec 5a §6.1) : sans case libre, ni marge autour du cartouche ni exclusion des
    // voisines des ouvertures ; cartouche, ouvertures, eau, piliers et allée de circulation restent exigés
    if (cells.dry.size === 0) cells = freeCells(true);
    this.free = cells.dry;
    this.wetFree = cells.wet;
    const openingKeys = new Set(this.openings.map(pointKey));
    this.pass = new Set(this.cells.map(pointKey).filter((k) => !pillarCores.has(k) && (!partial.has(k) || openingKeys.has(k))));
    for (const k of occupied) {
      if (!this.full.has(k)) continue;
      this.occupied.add(k);
      this.pass.delete(k);
    }
    this.components = this.openingComponents();
  }

  /** Nombre de composantes de cases praticables qui contiennent une ouverture. */
  private openingComponents(): number {
    const seen = new Set<string>();
    let n = 0;
    for (const o of this.openings) {
      const k0 = pointKey(o);
      if (seen.has(k0) || !this.pass.has(k0)) continue;
      n++;
      seen.add(k0);
      const stack = [o];
      while (stack.length > 0) {
        const c = stack.pop()!;
        for (const [dx, dy] of N4) {
          const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
          if (this.pass.has(k) && !seen.has(k)) { seen.add(k); stack.push(q); }
        }
      }
    }
    return n;
  }

  private isWall(x: number, y: number): boolean {
    return !this.full.has(`${x},${y}`);
  }

  /** Pose l'objet si son empreinte est libre et ne sépare aucune ouverture des autres. */
  tryPlace(prop: PropId, c: Candidate): boolean {
    const keys = rectCellsOf(c).map(pointKey);
    const wetOk = WATER_PROPS.has(prop);
    if (!keys.every((k) => !this.occupied.has(k) && (this.free.has(k) || (wetOk && this.wetFree.has(k))))) return false;
    if (this.openings.length > 1) {
      for (const k of keys) this.pass.delete(k);
      if (this.openingComponents() > this.components) {
        for (const k of keys) this.pass.add(k);
        return false;
      }
    } else {
      for (const k of keys) this.pass.delete(k);
    }
    for (const k of keys) this.occupied.add(k);
    if (this.countsCover) this.covered += c.w * c.h;
    this.out.push({ prop, x: c.x, y: c.y, w: c.w, h: c.h, rot: c.rot, roomId: this.room.id });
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

  /**
   * `row` : rangées parallèles au grand côté de la salle, une case d'allée entre deux rangées, objets côte à
   * côte le long de la rangée. Renvoie le nombre d'objets posés (au plus `max`).
   */
  placeRows(prop: PropId, max: number, allowed: () => boolean): number {
    const b = this.bounds;
    const horizontal = b.w >= b.h;
    const rot: Rot = horizontal ? 0 : 90;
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

  candidates(item: RecipeItem, prop: PropId): Candidate[] {
    switch (item.rule) {
      case 'wall':
      case 'wall-row': return this.wallCandidates(prop);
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
 * - Occupé : le mobilier est repoussé contre les murs (règle `wall`) ; un élément `fill` devient `PUSHED_FILL`
 *   exemplaires.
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
    case 'active':
      return recipe.map((item) => (PROP_TAG[item.prop] === 'stock' && item.count !== 'fill'
        ? { ...item, count: [Math.ceil(item.count[0] * FULL_STOCK), Math.ceil(item.count[1] * FULL_STOCK)] as const }
        : item));
    case 'ruined':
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
/** Au moins une case libre entre les deux empreintes (diagonales comprises). */
const apart = (a: Rect, b: Rect): boolean => a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y;

/**
 * Pose jusqu'à `n` exemplaires de l'élément `item` tant que `allowed()`, en passant à la variante plus petite
 * quand l'empreinte ne tient pas. `spaced` (copies d'un élément central d'une très grande salle) : chaque copie
 * garde au moins une case libre autour des précédentes ; une copie de même empreinte et de même rotation que la
 * première se pose aussi sur sa grille (pas de l'empreinte plus une case), d'où des rangées au plus près du
 * centre. Une copie en variante `smaller` ou dans l'autre rotation est seulement espacée, pas alignée.
 */
export function placeItem(placer: RoomPlacer, item: RecipeItem, n: number, allowed: () => boolean, spaced = false): void {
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
  const list = (p: PropId) => lists.get(p) ?? lists.set(p, placer.candidates(item, p)).get(p)!;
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
      const c = list(prop).find((q) => fits(q) && placer.tryPlace(prop!, q));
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
 * cases laissées libres en plus (zones d'escalier et leurs abords, voir `RoomPlacer`).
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
    const placer = new RoomPlacer(level, room, rng, partial, owners, pillarRooms.includes(room.id), water, undefined, keepFree);
    const dense = () => placer.covered >= DECOR_DENSITY * placer.freeCount;
    // très grandes salles : facteur de taille ; k = 1 sous 80 cases libres, sans aucun tirage de plus
    const k = Math.max(1, Math.floor(placer.freeCount / CELLS_PER_FACTOR));
    const recipe = stateRecipe(fn.recipe, state);
    recipe.forEach((item, i) => {
      const fill = item.count === 'fill';
      const base = item.count === 'fill' ? Infinity : rng.int(item.count[0], item.count[1]);
      // l'unicité tient à l'objet central de la recette d'origine, pas à la règle de l'état : un télescope repoussé
      // contre les murs (Occupé) reste unique ; `stateRecipe` garde l'ordre des éléments
      const factor = UNIQUE_CENTER.has(item.prop) && fn.recipe[i]!.rule === 'center' ? 1 : k;
      const n = base * factor;
      const allowed = fill ? () => true : () => !dense();
      placer.countsCover = !fill;
      const before = placer.out.length;
      placeItem(placer, item, n, allowed, item.rule === 'center' && factor >= 2);
      // un élément d'angle qui n'a pas trouvé assez d'angles continue le long des murs, jusqu'au nombre tiré
      const left = n - (placer.out.length - before);
      if (item.rule === 'corner' && k >= 2 && left > 0) placeItem(placer, { ...item, rule: 'wall' }, left, allowed);
    });
    // au moins un objet par salle : sans limite de densité, un élément après l'autre jusqu'à en poser un ; les
    // éléments dont l'état a changé la règle sont réessayés avec leur règle d'origine
    for (const item of recipe === fn.recipe ? recipe : [...recipe, ...fn.recipe]) {
      if (placer.out.length > 0) break;
      placer.countsCover = item.count !== 'fill';
      placeItem(placer, item, 1, () => true);
    }
    out.push(...placer.out);
  }
  return out;
}
