import type { Point, Rect, Side } from '../core/geometry';
import { CAVE_MODES, type Dungeon, type GenerationParams, type Level } from '../core/model';
import { normalizeParams } from '../core/params';
import { Rng } from '../core/rng';
import { translateShape } from '../core/shapes';
import type { FrozenContour } from '../core/stack';
import { countRooms, growBuilding } from './building/build';
import { ImposedError } from './building/cut';
import { bandRects, pickFootprint, type Band } from './building/footprint';
import { canonicalRect, entranceSide } from './building/orient';
import { growCavernAround } from './caves/cavern';
import { caveWorkAreaSide, growCavesAround } from './caves/chain';
import { KindChooser } from './connectionKind';
import { around, contourFloors, contourRect, fallbackLevel, plantOf } from './fallback';
import { finish, generate, MIXED_CARVED_RATIO } from './generate';
import { coversRect, growLayoutAround, workAreaSide, type Draft } from './layout';
import { addLoops } from './loops';

/**
 * Contraintes d'un niveau d'une pile (spec multi-niveaux §5.4). `anchors` : zones d'escalier imposées, dans le
 * repère commun (deux zones en miroir pour l'escalier d'honneur) ; `arrival` marque l'escalier vers le
 * rez-de-chaussée, qui sert d'entrée si `floor !== 0` : pour une ancre à deux zones, la première est la cage
 * d'arrivée (salle d'entrée), l'autre une cage ordinaire ; les portes des cages d'arrivée ne sont jamais secrètes.
 * `kind: 'spiral'` : colimaçon d'une Tour de sorcier, dans une pièce ronde dédiée hors d'un bâtiment symétrique
 * (§6.1 bis). `multi` : le donjon a plusieurs niveaux (aucune cage
 * d'escalier tirée au hasard). `orientation` : bord d'entrée du rez-de-chaussée symétrique, gardé par les autres
 * niveaux symétriques.
 */
export interface LevelConstraints {
  floor: number;
  contour?: FrozenContour;
  anchors: { at: Rect[]; arrival: boolean; kind?: 'spiral' }[];
  multi: boolean;
  orientation?: Side;
}

/**
 * Tentatives sur sous-seeds `level`, `level#2`… ; sans contour, l'emprise tirée (ou la zone de travail) grandit de
 * 25 % à chacune.
 */
const ATTEMPTS = 4;
const GROWTH_FACTOR = 1.25;
/** Caverne sans contour : zone de travail plus large que celle des grottes (les cercles débordent des zones). */
const CAVERN_AREA = 1.5;

/** Plan réussi d'un niveau : coin de son repère dans le repère commun, nombre de couloirs visé (classique). */
interface Built {
  draft: Draft;
  origin: Point;
  target: number | null;
}

/** Emprise d'un bâtiment dans le repère commun : bandes canoniques, bord d'entrée, coin (0,0) du plan orienté. */
interface Frame {
  bands: Band[];
  side: Side;
  origin: Point;
}

/**
 * Génère un niveau d'une pile. Sans contraintes : exactement `generate(params)`. Sinon, plan dans le repère commun
 * (`bounds`, salles, portes… translatés), `level.index = c.floor` ; chaque zone imposée est une cage d'escalier
 * accessible (bâtiment symétrique) ou est couverte par une salle (ou une grotte) ordinaire accessible (autres
 * modes ; un colimaçon, par sa pièce ronde dédiée si elle se pose, hors Caverne), ou le niveau vient de la
 * génération de secours (avertissement `stair-fallback`).
 */
export function generateLevel(params: GenerationParams, c?: LevelConstraints): Dungeon {
  if (!c) return generate(params);
  if (params.seed === '') throw new Error('generateLevel: seed vide');
  const p = normalizeParams(params);
  const root = new Rng(p.seed);
  const built = p.symmetric ? buildingAttempts(p, c, root) : CAVE_MODES.has(p.roomShapes) ? caveAttempts(p, c, root) : classicAttempts(p, c, root);
  const draft = built?.draft ?? fallbackLevel(p, c, root.fork('fallback'));
  const dungeon = finish(p, root, draft, built?.target ?? null);
  const origin = built?.origin ?? { x: 0, y: 0 };
  const arrivals = c.floor === 0 ? [] : c.anchors.filter((a) => a.arrival).flatMap((a) => a.at);
  dungeon.levels = dungeon.levels.map((lv) => openArrival({ ...translateLevel(lv, origin), index: c.floor }, arrivals));
  if (!built) dungeon.warnings.push({ code: 'stair-fallback' });
  return dungeon;
}

/**
 * Contour figé d'un niveau généré : bandes, bord et origine d'un plan symétrique ; sinon la zone de ses bornes.
 */
export function contourOf(d: Dungeon): FrozenContour {
  const lv = d.levels[0];
  if (!lv) throw new Error('contourOf: donjon sans niveau');
  if (lv.building) {
    const { bands, side, origin } = lv.building;
    return { kind: 'bands', bands: bands.map((b) => ({ ...b })), side, origin: { ...origin } };
  }
  return { kind: 'zone', rect: { ...lv.bounds } };
}

/**
 * Bâtiment symétrique sous contraintes : les zones imposées, ramenées dans le repère canonique, sont des cages
 * (`stairwells`, sans reflet imposé) ; hors du rez-de-chaussée, pas de porte extérieure et la cage d'arrivée est
 * l'entrée. Le meilleur essai (le plus de salles) est gardé ; null si aucun ne tient les cages.
 */
function buildingAttempts(p: GenerationParams, c: LevelConstraints, root: Rng): Built | null {
  const stairwells = c.anchors.flatMap((a) => a.at);
  const arrival = c.anchors.find((a) => a.arrival)?.at[0];
  let best: { draft: Draft; origin: Point; n: number } | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const rng = root.fork(k === 0 ? 'level' : `level#${k + 1}`);
    const frame = frameOf(rng, p, c, k);
    if (!frame) continue;
    const { bounds } = bandRects(frame.bands);
    const back = canonicalRect(frame.side, bounds.w, bounds.h);
    const canonical = (r: Rect): Rect => back({ ...r, x: r.x - frame.origin.x, y: r.y - frame.origin.y });
    let draft: Draft;
    try {
      draft = growBuilding(rng, p, {
        bands: frame.bands,
        stairwells: stairwells.map(canonical),
        mirrorStairwell: false,
        arrival: c.floor !== 0 && arrival ? canonical(arrival) : undefined,
        outsideDoor: c.floor === 0,
        multi: c.multi,
        side: frame.side,
      });
    } catch (e) {
      if (e instanceof ImposedError) continue;
      throw e;
    }
    const n = countRooms(draft);
    if (!best || n > best.n) best = { draft, origin: frame.origin, n };
    if (n >= p.roomCount) break;
  }
  return best && { draft: best.draft, origin: best.origin, target: null };
}

/**
 * Donjon classique sous contraintes : croissance autour des zones imposées (`growLayoutAround`) dans la zone de
 * travail, dans le repère commun ; le meilleur essai (le plus de salles) reçoit les boucles. Null si aucun essai
 * ne couvre et ne relie les zones.
 */
function classicAttempts(p: GenerationParams, c: LevelConstraints, root: Rng): Built | null {
  const planned = Math.round(p.loopRate * p.roomCount);
  const target = p.corridorCount === 'auto' ? null : p.corridorCount;
  // contour de bandes (étage classique au-dessus d'un bâtiment) : sol dans celui des bandes, carte élargie d'une case
  // pour qu'il puisse toucher leur bord
  const floorIn = c.contour?.kind === 'bands' ? contourFloors(c.contour) : undefined;
  let best: { draft: Draft; kinds: KindChooser } | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const rng = root.fork(k === 0 ? 'level' : `level#${k + 1}`);
    const kinds = new KindChooser(rng.fork('kinds'), p, p.roomCount - 1 + planned, target, planned);
    const area = workArea(p, c, k);
    const grown = floorIn ? growLayoutAround(rng, p, dilate(area), kinds, { ...plantOf(c), floorIn }) : growLayoutAround(rng, p, area, kinds, plantOf(c));
    const draft = grown && floorIn ? { ...grown, bounds: area } : grown;
    if (!draft) continue;
    if (!best || countRooms(draft) > countRooms(best.draft)) best = { draft, kinds };
    if (countRooms(draft) >= p.roomCount) break;
  }
  if (!best) return null;
  addLoops(root.fork('loops'), best.draft, planned, best.kinds);
  return { draft: best.draft, origin: { x: 0, y: 0 }, target };
}

/** Grottes, Mixte et Caverne sous contraintes : grottes amorces dans la zone de travail, plan translaté ensuite. */
function caveAttempts(p: GenerationParams, c: LevelConstraints, root: Rng): Built | null {
  let best: { draft: Draft; origin: Point } | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const rng = root.fork(k === 0 ? 'level' : `level#${k + 1}`);
    const area = workArea(p, c, k);
    const plant = plantOf(c, -area.x, -area.y);
    const draft = p.roomShapes === 'cavern'
      ? growCavernAround(rng, p, area.w, area.h, plant)
      : growCavesAround(rng, p, area.w, area.h, { carvedRatio: p.roomShapes === 'mixed' ? MIXED_CARVED_RATIO : 0 }, plant);
    if (!draft) continue;
    if (!best || countRooms(draft) > countRooms(best.draft)) best = { draft, origin: { x: area.x, y: area.y } };
    if (countRooms(draft) >= p.roomCount) break;
  }
  return best && { ...best, target: null };
}

/**
 * Zone de travail d'un niveau non symétrique, dans le repère commun : le rectangle du contour ; sans contour, la
 * zone habituelle du mode (agrandie de 25 % à chaque essai), centrée sur les zones imposées.
 */
function workArea(p: GenerationParams, c: LevelConstraints, k: number): Rect {
  if (c.contour) return contourRect(c.contour);
  return around(c.anchors.flatMap((a) => a.at), Math.round(workSide(p) * GROWTH_FACTOR ** k));
}

const dilate = (r: Rect): Rect => ({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 });

/** Côté de la zone de travail habituelle d'un niveau non symétrique, selon son mode. */
export function workSide(p: GenerationParams): number {
  return p.roomShapes === 'cavern' ? caveWorkAreaSide(p.roomCount, p.bigRooms, p.bigRoomSize) * CAVERN_AREA
    : CAVE_MODES.has(p.roomShapes) ? caveWorkAreaSide(p.roomCount, p.bigRooms, p.bigRoomSize)
    : workAreaSide(p.roomCount, p.bigRooms, p.bigRoomSize);
}

/**
 * Emprise de l'essai `k` : celle du contour de bandes ; sinon tirée comme aujourd'hui, tournée vers
 * `c.orientation`, ou (hors du rez-de-chaussée, dans une zone) vers le bord de la zone le plus proche de l'arrivée,
 * ou d'après `params.entrance`. Dans une zone, le plan est centré ; null s'il n'y tient pas.
 */
function frameOf(rng: Rng, p: GenerationParams, c: LevelConstraints, k: number): Frame | null {
  const contour = c.contour;
  if (contour?.kind === 'bands') return { bands: contour.bands, side: contour.side, origin: contour.origin };
  const zone = contour?.kind === 'zone' ? contour.rect : undefined;
  const bands = pickFootprint(rng.fork('footprint'), p.footprint, p.roomCount, zone ? 1 : GROWTH_FACTOR ** k);
  const side = generationOrientation(p, c) ?? entranceSide(rng.fork('orientation'), p.entrance);
  if (!zone) return { bands, side, origin: { x: 0, y: 0 } };
  const { bounds } = bandRects(bands);
  const [w, h] = side === 'e' || side === 'w' ? [bounds.h, bounds.w] : [bounds.w, bounds.h];
  if (w > zone.w || h > zone.h) return null;
  return { bands, side, origin: { x: zone.x + Math.floor((zone.w - w) / 2), y: zone.y + Math.floor((zone.h - h) / 2) } };
}

/**
 * Orientation que la génération lit vraiment : seul `frameOf` la lit, pour un plan symétrique (`buildingAttempts`)
 * qui n'a pas de contour de bandes (elles portent leur propre bord). C'est alors `c.orientation`, sinon (hors du
 * rez-de-chaussée, dans une zone) le bord de la zone le plus proche de l'arrivée ; undefined si elle n'est pas lue
 * ou si le bord est tiré au hasard.
 */
export function generationOrientation(params: GenerationParams, c: LevelConstraints): Side | undefined {
  if (!normalizeParams(params).symmetric || c.contour?.kind === 'bands') return undefined;
  if (c.orientation) return c.orientation;
  const zone = c.contour?.kind === 'zone' ? c.contour.rect : undefined;
  const arrival = c.anchors.find((a) => a.arrival)?.at[0];
  return c.floor !== 0 && zone && arrival ? nearestSide(zone, arrival) : undefined;
}

/** Bord de `zone` le plus proche de `r` (sud, nord, est, ouest à égalité). */
export function nearestSide(zone: Rect, r: Rect): Side {
  const gaps: [Side, number][] = [
    ['s', zone.y + zone.h - (r.y + r.h)],
    ['n', r.y - zone.y],
    ['e', zone.x + zone.w - (r.x + r.w)],
    ['w', r.x - zone.x],
  ];
  return gaps.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
}

/**
 * Hors du rez-de-chaussée, on entre par l'escalier d'arrivée sans fouiller : une porte secrète d'une salle qui couvre
 * une zone d'arrivée devient normale (les verrouillées restent). Dans un bâtiment symétrique, garde-fou (une cage n'a
 * qu'une porte, d'arbre, et les secrètes sont tirées parmi les portes de boucle) ; ailleurs, la salle d'arrivée peut
 * avoir des portes de boucle.
 */
function openArrival(lv: Level, arrivals: readonly Rect[]): Level {
  if (arrivals.length === 0) return lv;
  const rooms = new Set(lv.rooms.filter((r) => arrivals.some((z) => coversRect(r.shape, z))).map((r) => r.id));
  const doors = new Set(lv.connections.filter((k) => rooms.has(k.a) || rooms.has(k.b)).flatMap((k) =>
    k.via.kind === 'direct' || k.via.kind === 'gallery' ? [k.via.door] : k.via.kind === 'corridor' ? [...k.via.doors] : []));
  if (!lv.doors.some((d) => doors.has(d.id) && d.kind === 'secret')) return lv;
  return { ...lv, doors: lv.doors.map((d) => (doors.has(d.id) && d.kind === 'secret' ? { ...d, kind: 'normal' as const } : d)) };
}

/** Niveau translaté de `o` : bornes, salles, couloirs, portes, vides et origine du bâtiment. */
function translateLevel(lv: Level, o: Point): Level {
  const move = (q: Point): Point => ({ x: q.x + o.x, y: q.y + o.y });
  const out: Level = {
    ...lv,
    bounds: { ...lv.bounds, x: lv.bounds.x + o.x, y: lv.bounds.y + o.y },
    rooms: lv.rooms.map((r) => ({ ...r, shape: translateShape(r.shape, o.x, o.y) })),
    corridors: lv.corridors.map((co) => ({ ...co, cells: co.cells.map(move) })),
    doors: lv.doors.map((d) => ({ ...d, at: move(d.at) })),
  };
  if (lv.features) out.features = lv.features.map((f) => ({ ...f, rect: { ...f.rect, x: f.rect.x + o.x, y: f.rect.y + o.y } }));
  if (lv.building) out.building = { ...lv.building, origin: move(lv.building.origin) };
  return out;
}
