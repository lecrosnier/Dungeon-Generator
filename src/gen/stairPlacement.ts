import { pointKey, rectCells, rectInside, rectsOverlap, type Point, type Rect } from '../core/geometry';
import type { Level, Room } from '../core/model';
import type { Rng } from '../core/rng';
import { shapeBounds, shapeCells } from '../core/shapes';
import type { FrozenContour } from '../core/stack';
import type { ThemeId } from '../decor/ids';
import { labelCells } from '../decor/label';
import { doorApproach, floorOwners } from '../decor/openings';
import { getTheme } from '../decor/themes';
import { buildGeometry } from '../render/geometry';
import { pillarCenters } from '../render/parts/pillars';
import { MIN_SIDE } from './building/cut';
import { bandRects, HALF_AREA_PER_PIECE, MIN_HALL_H, MIN_HW, sidePieces, type Band } from './building/footprint';
import { canonicalRect, orientRect } from './building/orient';
import { contourFloors, contourRect } from './fallback';

/** Côté d'une zone d'escalier (spec multi-niveaux §5.2). */
const ZONE = 3;
/** Tirages de bandes d'étage essayés par `drawUpperBands`, en plus des bandes du dessous telles quelles. */
const UPPER_SAMPLES = 60;

export interface StairContext {
  theme: ThemeId | 'none';
  direction: 'up' | 'down';
  /**
   * L'escalier sera un colimaçon (le niveau du haut est une Tour de sorcier, `stairKind`) : hors d'un bâtiment
   * symétrique, la zone va dans un coin (`spiralCorner`).
   */
  spiral?: boolean;
  /** Fonctions actuelles des salles du niveau (`assignFunctions`) ; vide sans lieu. */
  functions: ReadonlyMap<number, string>;
  /** Zones d'escalier déjà posées sur ce niveau : évitées. */
  existing?: readonly Rect[];
  /**
   * Celles de ces zones qui portent un colimaçon (`Stairway.spiral`) : sur une Tour de sorcier non symétrique, le
   * colimaçon commun, renvoyé tel quel si le nouvel escalier est aussi un colimaçon (`spiral`). Seuls deux colimaçons
   * partagent une zone.
   */
  spiralZones?: readonly Rect[];
  /** Salles qui ont des piliers (retouche `pil`) : la zone évite leurs piliers. */
  pillarRooms?: readonly number[];
  /** Contour figé du niveau : la zone y tient (`contourHolds`) si possible. */
  contour?: FrozenContour;
}

/**
 * Degrés d'exigence successifs de la recherche d'une zone libre (spec §5.5 ; repli au choix du constructeur, §13) :
 * 0 strict (salle ordinaire, hors abords des portes, numéro sans marge, piliers, cases partielles, à une case au
 * moins des cages existantes) ; 1 le numéro (déplacé au rendu) et les piliers sont acceptés ; 2 les voisines des
 * ouvertures aussi ; 3 galeries et cour aussi, cages existantes seulement sans chevauchement ; 4 tout le sol plein
 * d'une salle accessible, ouvertures comprises. Les cages d'escalier (`stairs`) sont exclues à tous les degrés.
 */
const PASSES = 5;

/** Zone candidate et sa salle. */
interface Candidate {
  rect: Rect;
  room: Room;
}

/**
 * Zone(s) 3×3 d'une extrémité d'escalier posée sur le niveau existant `level`, sans le modifier (spec §5.5, §6) :
 * dans le sol d'une salle accessible depuis l'entrée, hors des abords des portes, du numéro, des piliers et des
 * cages `existing`, à une case au moins des bornes. Bâtiment symétrique : vers le haut, escalier d'honneur (deux
 * zones en miroir, contre l'axe dans la bande après la grande salle de préférence ; à défaut une zone) ; vers le
 * bas, escalier de service dans une aile, contre le mur extérieur, loin de l'entrée. Autres niveaux : vers le bas,
 * salle d'une fonction préférée du lieu puis la plus loin de l'entrée ; vers le haut, la plus grande salle ; Tour de
 * sorcier : salle ronde de préférence, colimaçon existant (`spiralZones`) repris tel quel si le nouvel escalier en
 * est un aussi ; colimaçon (`spiral`) : dans un coin, loin des portes (`spiralCorner`), avec les mêmes préférences
 * de salle. Sans zone libre, les exigences sont relâchées pas à pas (`PASSES`, puis `lastResort`) ; jamais dans la
 * roche ni dans une salle inaccessible (sauf niveau dont aucune salle ordinaire accessible n'a 3×3 cases de sol : la
 * zone couvre au mieux le sol de la plus grande).
 */
export function placeStairway(level: Level, ctx: StairContext): Rect[] {
  const existing = ctx.existing ?? [];
  const spiralZones = ctx.spiralZones ?? [];
  if (!level.building && ctx.theme === 'wizard' && ctx.spiral && spiralZones.length > 0) return spiralZones.map((r) => ({ ...r }));
  const contour = ctx.contour;
  const site = new Site(level, existing, ctx.pillarRooms ?? [], contour ? (r) => contourHolds(contour, r) : () => true);
  const frame = level.building ? buildingFrame(level, level.building) : null;
  const prefs = ctx.theme === 'none' ? [] : getTheme(ctx.theme).stairFunctions ?? [];
  const preferred = (c: Candidate) => (prefs.includes(ctx.functions.get(c.room.id) ?? '') ? 1 : 0);
  const fromEntrance = (c: Candidate) => distance(centre(c.rect), site.entrance);

  if (frame && ctx.direction === 'up') {
    const honour = (c: Candidate) => {
      const band = frame.band(c.rect);
      return [frame.bordersAxis(c.room) && band === 1 ? 1 : 0, -Math.abs(band - 1), -frame.axisGap(c.rect)];
    };
    const strict = site.candidates(0);
    const byCorner = new Map(strict.map((c) => [pointKey(c.rect), c]));
    const pairs = strict.filter((c) => {
      if (!frame.cageFits(c.rect)) return false;
      const m = frame.mirror(c.rect);
      const twin = byCorner.get(pointKey(m));
      return twin !== undefined && twin.room.id !== c.room.id && !near(c.rect, m);
    });
    const best = pick(pairs, honour);
    if (best) return [best.rect, frame.mirror(best.rect)];
    return [site.choose(honour, frame.cageFits)];
  }
  if (frame) {
    return [site.choose((c) => [frame.inWing(c.room) ? 1 : 0, frame.exterior(c.rect) ? 1 : 0, preferred(c), fromEntrance(c)], frame.cageFits)];
  }
  const round = (c: Candidate) => (ctx.theme === 'wizard' && c.room.shape.kind === 'round' ? 1 : 0);
  if (ctx.spiral) {
    // préférences de salle seulement (la place dans la salle vient ensuite)
    const roomScore = (c: Candidate) => (ctx.direction === 'down'
      ? [round(c), preferred(c), distance(centre(shapeBounds(c.room.shape)), site.entrance)]
      : [round(c), site.area(c.room)]);
    return [spiralCorner(site, level, roomScore, fromEntrance)];
  }
  if (ctx.direction === 'down') return [site.choose((c) => [round(c), preferred(c), fromEntrance(c)])];
  return [site.choose((c) => [round(c), site.area(c.room), -distance(centre(c.rect), centre(shapeBounds(c.room.shape)))])];
}

/**
 * Zone d'un colimaçon posé dans un niveau existant (spec §6.1 bis) : dans un coin d'une salle accessible — deux côtés
 * adjacents de la zone longent le mur de la salle ; dans une salle ronde, contre le bord, le plus loin possible du
 * centre — sans porte, abord de porte, pilier ni zone d'escalier existante à moins d'une case de la zone (`Site`,
 * degré 0 sans le numéro, que le rendu déplace). Meilleure salle selon `roomScore`, puis le plus loin du centre d'une
 * salle ronde, puis selon `tie`. À défaut (aucun coin, au choix du constructeur), la zone du sol plein d'une salle
 * accessible (degré 4) qui a le moins de portes et d'abords à moins d'une case, puis la plus éloignée de toute porte ;
 * sinon la recherche habituelle.
 */
function spiralCorner(site: Site, level: Level, roomScore: (c: Candidate) => number[], tie: (c: Candidate) => number): Rect {
  const doors = level.doors.map((d) => ({ x: d.at.x + 0.5, y: d.at.y + 0.5 }));
  const cornered = site.candidates(0, true).filter((c) => {
    if (c.room.shape.kind === 'round') return true;
    const own = new Set(shapeCells(c.room.shape).map(pointKey));
    const walled = (side: 'n' | 's' | 'e' | 'w') => beside(c.rect, side).every((p) => !own.has(pointKey(p)));
    return (walled('n') || walled('s')) && (walled('e') || walled('w'));
  });
  const fromCentre = (c: Candidate) => (c.room.shape.kind === 'round' ? distance(centre(c.rect), centre(shapeBounds(c.room.shape))) : 0);
  const best = pick(cornered, (c) => [...roomScore(c), fromCentre(c), tie(c)]);
  if (best) return best.rect;
  // repli : le moins de portes et d'abords à moins d'une case, puis le plus loin des portes
  const farFromDoors = (c: Candidate) => [-site.crowding(c), Math.min(Infinity, ...doors.map((d) => distance(centre(c.rect), d)))];
  return pick(site.candidates(4), farFromDoors)?.rect ?? site.choose(roomScore);
}

/** Cases juste dehors du côté `side` de `r`. */
function beside(r: Rect, side: 'n' | 's' | 'e' | 'w'): Point[] {
  switch (side) {
    case 'n': return span(r.x, r.y - 1, 1, 0, r.w);
    case 's': return span(r.x, r.y + r.h, 1, 0, r.w);
    case 'w': return span(r.x - 1, r.y, 0, 1, r.h);
    case 'e': return span(r.x + r.w, r.y, 0, 1, r.h);
  }
}

/**
 * Zone permise d'un nouveau niveau d'après le contour figé de son voisin (spec §6.3) : au-dessus d'un bâtiment
 * symétrique, ses bandes (l'étage y est tiré par `drawUpperBands`) ; au-dessus d'un autre niveau, son rectangle
 * englobant ; sous-sol, ce rectangle agrandi d'un tiers (arrondi) de chaque côté.
 */
export function allowedZone(neighbour: FrozenContour, direction: 'up' | 'down'): FrozenContour {
  if (direction === 'up' && neighbour.kind === 'bands') {
    return { kind: 'bands', bands: neighbour.bands.map((b) => ({ ...b })), side: neighbour.side, origin: { ...neighbour.origin } };
  }
  const box = contourRect(neighbour);
  if (direction === 'up') return { kind: 'zone', rect: box };
  const dx = Math.round(box.w / 3), dy = Math.round(box.h / 3);
  return { kind: 'zone', rect: { x: box.x - dx, y: box.y - dy, w: box.w + 2 * dx, h: box.h + 2 * dy } };
}

/**
 * Bandes d'un étage au-dessus du bâtiment `below` (spec §6.3, tirage au choix du constructeur, §13) : une suite
 * d'au moins deux bandes consécutives du dessous, la première rognée par le fond, la dernière par l'entrée, chaque
 * demi-largeur réduite ou gardée (U : largeurs et cour gardées), même côté, même axe. Chaque bande d'étage est
 * contenue dans une bande du dessous et chaque zone de `mustContain` dans une bande d'étage (précondition : les zones
 * sont dans le sol des bandes du dessous ; sinon, bandes du dessous telles quelles). Parmi les bandes du
 * dessous telles quelles et `UPPER_SAMPLES` tirages valides, l'aire la plus proche de celle visée pour `roomCount`
 * l'emporte.
 */
export function drawUpperBands(rng: Rng, below: FrozenContour & { kind: 'bands' }, roomCount: number, mustContain: readonly Rect[]): FrozenContour {
  const { axis, rects, bounds } = bandRects(below.bands);
  const toCanonical = canonicalRect(below.side, bounds.w, bounds.h);
  const zones = mustContain.map((r) => toCanonical({ ...r, x: r.x - below.origin.x, y: r.y - below.origin.y }));
  const target = sidePieces(roomCount) * HALF_AREA_PER_PIECE;
  const n = below.bands.length;
  /** Étage : bandes et ordonnée canonique (repère du dessous) du sol de la première. */
  type Upper = { bands: Band[]; top: number };
  const floorRects = (u: Upper): Rect[] => {
    let y = u.top;
    return u.bands.map((b) => {
      const r = { x: axis - b.hw, y, w: 2 * b.hw + 1, h: b.h };
      y += b.h + 1;
      return r;
    });
  };
  const holds = (u: Upper) => {
    const fr = floorRects(u);
    return zones.every((z) => fr.some((r) => inside(z, r)));
  };
  const area = (u: Upper) => u.bands.reduce((s, b) => s + b.h * b.hw, 0);
  // Tout tirage est contenu dans les bandes du dessous : si elles ne tiennent pas les zones, aucun ne les tient
  // (précondition non tenue, zones hors du sol du dessous) et les bandes du dessous sont renvoyées telles quelles.
  const whole: Upper = { bands: below.bands.map((b) => ({ ...b })), top: rects[0]!.y };
  if (!holds(whole)) return { kind: 'bands', bands: whole.bands, side: below.side, origin: { ...below.origin } };
  let best = whole;
  let gap = Math.abs(area(best) - target);
  for (let k = 0; k < UPPER_SAMPLES && n >= 2; k++) {
    const i = rng.int(0, n - 2);
    const j = rng.int(i + 1, n - 1);
    const first = below.bands[i]!, last = below.bands[j]!;
    const cutTop = rng.int(0, Math.max(0, first.h - MIN_HALL_H));
    const cutBottom = rng.int(0, Math.max(0, last.h - MIN_SIDE));
    const picked = below.bands.slice(i, j + 1);
    // U : ailes et bande du fond gardent leur largeur (des ailes plus étroites ne tiennent plus les cages)
    const keepWidth = picked.some((b) => b.court !== undefined);
    const bands: Band[] = picked.map((b, k2) => {
      const hw = keepWidth || b.hw <= MIN_HW ? b.hw : rng.int(MIN_HW, b.hw);
      const h = b.h - (k2 === 0 ? cutTop : 0) - (k2 === j - i ? cutBottom : 0);
      return b.court !== undefined ? { h, hw, court: b.court } : { h, hw };
    });
    const u: Upper = { bands, top: rects[i]!.y + cutTop };
    if (bands[0]!.h < MIN_HALL_H || bands.some((b) => b.h < MIN_SIDE) || !holds(u)) continue;
    const g = Math.abs(area(u) - target);
    if (g < gap) { best = u; gap = g; }
  }
  // repère canonique de l'étage : axe en colonne `max hw + 1`, sol de la première bande en y = 1
  const ub = bandRects(best.bands);
  const inBelow: Rect = { x: axis - ub.axis, y: best.top - 1, w: ub.bounds.w, h: ub.bounds.h };
  const o = orientRect(below.side, bounds.w, bounds.h)(inBelow);
  return { kind: 'bands', bands: best.bands, side: below.side, origin: { x: o.x + below.origin.x, y: o.y + below.origin.y } };
}

/**
 * Zone d'escalier tenue par un contour figé : à une case au moins du bord d'un contour de zone, dans le sol d'une bande
 * d'un contour de bâtiment.
 */
export function contourHolds(c: FrozenContour, r: Rect): boolean {
  if (c.kind === 'zone') return inside(r, { x: c.rect.x + 1, y: c.rect.y + 1, w: c.rect.w - 2, h: c.rect.h - 2 });
  return contourFloors(c).some((q) => inside(r, q));
}

/** Cases libres et zones candidates d'un niveau, par degré d'exigence. */
class Site {
  readonly entrance: Point;
  private readonly reachable: Room[];
  private readonly owners: Map<string, number>;
  private readonly partial: Set<string>;
  private readonly doors: Set<string>;
  private readonly cache = new Map<string, Candidate[]>();

  constructor(
    private readonly level: Level,
    private readonly existing: readonly Rect[],
    private readonly pillarRooms: readonly number[],
    private readonly within: (r: Rect) => boolean,
  ) {
    const ids = reachableRooms(level);
    this.reachable = level.rooms.filter((r) => ids.has(r.id));
    this.owners = floorOwners(level);
    this.partial = new Set(buildGeometry(level).partialCells.map(pointKey));
    this.doors = new Set(level.doors.map((d) => pointKey(d.at)));
    const door = level.doors.find((d) => d.outside);
    const entry = level.rooms.find((r) => r.role === 'entrance') ?? level.rooms[0];
    this.entrance = door ? { x: door.at.x + 0.5, y: door.at.y + 0.5 } : entry ? centre(shapeBounds(entry.shape)) : { x: 0, y: 0 };
  }

  area(room: Room): number {
    return shapeCells(room.shape).length;
  }

  /**
   * Zones 3×3 libres au degré `pass`, salle par salle (ordre des salles), ligne par ligne. `ringed` (colimaçon,
   * degré 0) : le numéro est accepté, mais ni porte, ni abord de porte, ni pilier à moins d'une case de la zone.
   */
  candidates(pass: number, ringed = false): Candidate[] {
    const key = `${pass}${ringed ? 'r' : ''}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const out: Candidate[] = [];
    const b = this.level.bounds;
    const avoid = pass < 3 ? this.existing.map((e) => grow(e, 1)) : this.existing;
    for (const room of this.reachable) {
      if (room.stairs || (pass < 3 && (room.gallery || room.court))) continue;
      const blocked = this.blockedCells(room, pass, !ringed);
      const free = this.freeCells(room, blocked);
      const r = shapeBounds(room.shape);
      for (let y = Math.max(r.y, b.y + 1); y + ZONE <= Math.min(r.y + r.h, b.y + b.h - 1); y++) {
        for (let x = Math.max(r.x, b.x + 1); x + ZONE <= Math.min(r.x + r.w, b.x + b.w - 1); x++) {
          const rect = { x, y, w: ZONE, h: ZONE };
          if (!rectCells(rect).every((c) => free.has(pointKey(c))) || avoid.some((e) => overlaps(rect, e)) || !this.within(rect)) continue;
          if (ringed && rectCells(grow(rect, 1)).some((c) => blocked.has(pointKey(c)) || this.doors.has(pointKey(c)))) continue;
          out.push({ rect, room });
        }
      }
    }
    this.cache.set(key, out);
    return out;
  }

  /**
   * Meilleure zone selon `score` (comparaison lexicographique, la plus grande l'emporte ; égalité : la première
   * trouvée) au premier degré d'exigence qui en offre une, parmi celles qui satisfont `fits` d'abord (à tous les
   * degrés), puis parmi toutes ; dernier recours : `lastResort`.
   */
  choose(score: (c: Candidate) => number[], fits?: (r: Rect) => boolean): Rect {
    for (const keep of fits ? [fits, null] : [null]) {
      for (let pass = 0; pass < PASSES; pass++) {
        const best = pick(keep ? this.candidates(pass).filter((c) => keep(c.rect)) : this.candidates(pass), score);
        if (best) return best.rect;
      }
    }
    return this.lastResort();
  }

  /** Portes et abords de porte de sa salle à moins d'une case de la zone d'un candidat. */
  crowding(c: Candidate): number {
    const near = this.blockedCells(c.room, 1, false);
    return rectCells(grow(c.rect, 1)).filter((p) => near.has(pointKey(p)) || this.doors.has(pointKey(p))).length;
  }

  /** Cases de `room` que le degré `pass` interdit (`label` : le numéro aussi, au degré 0). */
  private blockedCells(room: Room, pass: number, label: boolean): Set<string> {
    const blocked = new Set<string>();
    if (pass < 1) {
      if (label) for (const k of labelCells(room, 0)) blocked.add(k);
      if (this.pillarRooms.includes(room.id)) for (const k of pillarCells(room, this.level)) blocked.add(k);
    }
    if (pass < 2) for (const k of doorApproach(room, this.owners)) blocked.add(k);
    else if (pass < 4) for (const k of doorApproach(room, this.owners, false)) blocked.add(k);
    return blocked;
  }

  /** Sol plein de `room`, hors cases partielles et cases `blocked`. */
  private freeCells(room: Room, blocked: ReadonlySet<string>): Set<string> {
    const out = new Set<string>();
    for (const c of shapeCells(room.shape)) {
      const k = pointKey(c);
      if (!this.partial.has(k) && !blocked.has(k)) out.add(k);
    }
    return out;
  }

  /**
   * Aucun degré n'offre de zone. D'abord 3×3 cases de sol d'une salle ordinaire accessible (hors cages), cases
   * partielles comprises, dans le contour et sans chevaucher les zones `existing` ; puis en les chevauchant ; puis
   * hors du contour. À défaut (aucune salle ordinaire accessible n'a 3×3 cases de sol), la zone (dans les bornes, à
   * une case du bord) qui couvre le plus de sol de la plus grande d'entre elles.
   */
  private lastResort(): Rect {
    const rooms = this.reachable.filter((r) => !r.stairs);
    for (const [held, overlap] of [[true, false], [true, true], [false, false], [false, true]] as const) {
      for (const room of rooms) {
        const floor = new Set(shapeCells(room.shape).map(pointKey));
        const r = shapeBounds(room.shape);
        for (let y = r.y; y + ZONE <= r.y + r.h; y++) {
          for (let x = r.x; x + ZONE <= r.x + r.w; x++) {
            const rect = { x, y, w: ZONE, h: ZONE };
            if (!rectCells(rect).every((c) => floor.has(pointKey(c)))) continue;
            if ((overlap || !this.existing.some((e) => overlaps(rect, e))) && (!held || this.within(rect))) return rect;
          }
        }
      }
    }
    const pool = rooms.length > 0 ? rooms : this.reachable;
    const room = pool.reduce((a, r) => (this.area(r) > this.area(a) ? r : a), pool[0] ?? this.level.rooms[0]!);
    const floor = new Set(shapeCells(room.shape).map(pointKey));
    const b = this.level.bounds;
    const r = shapeBounds(room.shape);
    const clampX = (x: number) => Math.min(Math.max(x, b.x + 1), b.x + b.w - 1 - ZONE);
    const clampY = (y: number) => Math.min(Math.max(y, b.y + 1), b.y + b.h - 1 - ZONE);
    let best: Rect = { x: clampX(r.x), y: clampY(r.y), w: ZONE, h: ZONE };
    let most = -1;
    for (let y = r.y - ZONE + 1; y < r.y + r.h; y++) {
      for (let x = r.x - ZONE + 1; x < r.x + r.w; x++) {
        const rect = { x: clampX(x), y: clampY(y), w: ZONE, h: ZONE };
        const n = rectCells(rect).filter((c) => floor.has(pointKey(c))).length;
        if (n > most) { most = n; best = rect; }
      }
    }
    return best;
  }
}

/** Salles atteignables depuis la salle d'entrée par les connexions (toutes les portes comptent). */
export function reachableRooms(level: Level): Set<number> {
  const start = level.rooms.find((r) => r.role === 'entrance') ?? level.rooms[0];
  if (!start) return new Set();
  const seen = new Set([start.id]);
  const todo = [start.id];
  while (todo.length > 0) {
    const id = todo.pop()!;
    for (const k of level.connections) {
      const other = k.a === id ? k.b : k.b === id ? k.a : null;
      if (other !== null && !seen.has(other)) {
        seen.add(other);
        todo.push(other);
      }
    }
  }
  return seen;
}

/** Cases touchées par les piliers d'une salle, comme pour le décor. */
function pillarCells(room: Room, level: Level): Set<string> {
  const out = new Set<string>();
  for (const [cx, cy] of pillarCenters(room, level)) {
    for (const x of [Math.floor(cx - 0.25), Math.floor(cx + 0.25)]) {
      for (const y of [Math.floor(cy - 0.25), Math.floor(cy + 0.25)]) out.add(pointKey({ x, y }));
    }
  }
  return out;
}

/**
 * Repère canonique d'un bâtiment symétrique (axe nord-sud, entrée au sud) : reflet d'une zone, bande, salles d'aile
 * ou qui bordent l'axe, mur extérieur.
 */
function buildingFrame(level: Level, b: NonNullable<Level['building']>) {
  const { axis, rects, bounds } = bandRects(b.bands);
  const toCanonical = (r: Rect) => canonicalRect(b.side, bounds.w, bounds.h)({ ...r, x: r.x - b.origin.x, y: r.y - b.origin.y });
  const toCommon = (r: Rect) => {
    const o = orientRect(b.side, bounds.w, bounds.h)(r);
    return { ...o, x: o.x + b.origin.x, y: o.y + b.origin.y };
  };
  const inFootprint = (x: number, y: number) => rects.some((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
  const crossesAxis = (r: Rect) => r.x <= axis && r.x + r.w > axis;
  const onAxis = (room: Room) => crossesAxis(toCanonical(shapeBounds(room.shape)));
  /** Cases des salles d'axe (galeries, pièce d'axe, cour), grande salle exceptée. */
  const axisCells = new Set(level.rooms.filter((r) => !r.big && onAxis(r)).flatMap((r) => shapeCells(r.shape).map(pointKey)));
  const borders = new Map<number, boolean>();
  return {
    mirror(r: Rect): Rect {
      const c = toCanonical(r);
      return toCommon({ ...c, x: 2 * axis - c.x - c.w + 1 });
    },
    /** Bande qui contient le haut de la zone (0 : bande du fond, celle de la grande salle). */
    band(r: Rect): number {
      const c = toCanonical(r);
      return rects.findIndex((q) => c.y >= q.y && c.y < q.y + q.h);
    },
    /**
     * La zone pourra devenir une cage quand le niveau sera régénéré autour d'elle (`growBuilding`) : hors de la bande
     * de la grande salle, et à deux cases au moins de la colonne d'axe (une galerie d'une case et son mur).
     */
    cageFits(r: Rect): boolean {
      const c = toCanonical(r);
      const band = rects.findIndex((q) => c.y >= q.y && c.y < q.y + q.h);
      return band >= 1 && (c.x + c.w - 1 <= axis - 2 || c.x >= axis + 2);
    },
    /** Cases entre la zone et la colonne d'axe. */
    axisGap(r: Rect): number {
      const c = toCanonical(r);
      return crossesAxis(c) ? 0 : Math.min(Math.abs(c.x - axis), Math.abs(c.x + c.w - 1 - axis)) - 1;
    },
    /** Salle d'aile : ni sur l'axe, ni galerie, cour, cage ou grande salle. */
    inWing(room: Room): boolean {
      return !room.gallery && !room.court && !room.stairs && !room.big && !onAxis(room);
    },
    /** Salle hors de l'axe qui touche, au-delà d'un mur, une salle d'axe (galerie, pièce d'axe ou cour). */
    bordersAxis(room: Room): boolean {
      let hit = borders.get(room.id);
      if (hit === undefined) {
        hit = !onAxis(room) && shapeCells(room.shape).some((c) =>
          [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => axisCells.has(pointKey({ x: c.x + 2 * dx!, y: c.y + 2 * dy! }))));
        borders.set(room.id, hit);
      }
      return hit;
    },
    /** Un côté de la zone longe le mur extérieur : au-delà, deux rangées hors de l'emprise. */
    exterior(r: Rect): boolean {
      const c = toCanonical(r);
      const sides: { cells: Point[]; d: Point }[] = [
        { cells: span(c.x, c.y - 1, 1, 0, c.w), d: { x: 0, y: -1 } },
        { cells: span(c.x, c.y + c.h, 1, 0, c.w), d: { x: 0, y: 1 } },
        { cells: span(c.x - 1, c.y, 0, 1, c.h), d: { x: -1, y: 0 } },
        { cells: span(c.x + c.w, c.y, 0, 1, c.h), d: { x: 1, y: 0 } },
      ];
      return sides.some(({ cells, d }) => cells.every((p) => !inFootprint(p.x, p.y) && !inFootprint(p.x + d.x, p.y + d.y)));
    },
  };
}

function span(x: number, y: number, dx: number, dy: number, n: number): Point[] {
  return Array.from({ length: n }, (_, i) => ({ x: x + i * dx, y: y + i * dy }));
}

/** Meilleur candidat selon `score` (lexicographique, le plus grand ; égalité : le premier), ou undefined. */
function pick(cands: readonly Candidate[], score: (c: Candidate) => number[]): Candidate | undefined {
  let best: Candidate | undefined;
  let top: number[] = [];
  for (const c of cands) {
    const s = score(c);
    if (!best || greater(s, top)) { best = c; top = s; }
  }
  return best;
}

function greater(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
}

const centre = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const overlaps = rectsOverlap;
/** Zones qui se touchent ou se chevauchent (moins d'une case entre elles). */
const near = (a: Rect, b: Rect) => overlaps(grow(a, 1), b);
const inside = rectInside;
