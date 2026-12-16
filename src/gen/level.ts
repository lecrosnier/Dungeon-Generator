import type { Point, Rect, Side } from '../core/geometry';
import type { Dungeon, GenerationParams, Level } from '../core/model';
import { normalizeParams } from '../core/params';
import { Rng } from '../core/rng';
import { translateShape } from '../core/shapes';
import type { FrozenContour } from '../core/stack';
import { countRooms, growBuilding } from './building/build';
import { ImposedError } from './building/cut';
import { bandRects, pickFootprint, type Band } from './building/footprint';
import { canonicalRect, entranceSide } from './building/orient';
import { fallbackLevel } from './fallback';
import { finish, generate } from './generate';
import type { Draft } from './layout';

/**
 * Contraintes d'un niveau d'une pile (spec multi-niveaux §5.4). `anchors` : zones d'escalier imposées, dans le
 * repère commun (deux zones en miroir pour l'escalier d'honneur) ; `arrival` marque l'escalier vers le
 * rez-de-chaussée, qui sert d'entrée si `floor !== 0` : pour une ancre à deux zones, la première est la cage
 * d'arrivée (salle d'entrée), l'autre une cage ordinaire ; les portes des cages d'arrivée ne sont jamais secrètes.
 * `multi` : le donjon a plusieurs niveaux (aucune cage
 * d'escalier tirée au hasard). `orientation` : bord d'entrée du rez-de-chaussée symétrique, gardé par les autres
 * niveaux symétriques.
 */
export interface LevelConstraints {
  floor: number;
  contour?: FrozenContour;
  anchors: { at: Rect[]; arrival: boolean }[];
  multi: boolean;
  orientation?: Side;
}

/** Tentatives sur sous-seeds `level`, `level#2`… ; sans contour, l'emprise tirée grandit de 25 % à chacune. */
const ATTEMPTS = 4;
const GROWTH_FACTOR = 1.25;

/** Emprise d'un bâtiment dans le repère commun : bandes canoniques, bord d'entrée, coin (0,0) du plan orienté. */
interface Frame {
  bands: Band[];
  side: Side;
  origin: Point;
}

/**
 * Génère un niveau d'une pile. Sans contraintes : exactement `generate(params)`. Sinon, plan dans le repère commun
 * (`bounds`, salles, portes… translatés), `level.index = c.floor` ; chaque zone imposée est une cage d'escalier
 * accessible, ou le niveau vient de la génération de secours (avertissement `stair-fallback`).
 */
export function generateLevel(params: GenerationParams, c?: LevelConstraints): Dungeon {
  if (!c) return generate(params);
  if (params.seed === '') throw new Error('generateLevel: seed vide');
  const p = normalizeParams(params);
  if (!p.symmetric) throw new Error('generateLevel: plan non symétrique sous contraintes non pris en charge');
  const root = new Rng(p.seed);
  const built = buildingAttempts(p, c, root);
  const draft = built?.draft ?? fallbackLevel(p, c, root.fork('fallback'));
  const dungeon = finish(p, root, draft, null);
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
function buildingAttempts(p: GenerationParams, c: LevelConstraints, root: Rng): { draft: Draft; origin: Point } | null {
  const stairwells = c.anchors.flatMap((a) => a.at);
  const arrival = c.anchors.find((a) => a.arrival)?.at[0];
  let best: { draft: Draft; origin: Point; n: number } | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const rng = root.fork(k === 0 ? 'level' : `level#${k + 1}`);
    const frame = frameOf(rng, p, c, arrival, k);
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
  return best && { draft: best.draft, origin: best.origin };
}

/**
 * Emprise de l'essai `k` : celle du contour de bandes ; sinon tirée comme aujourd'hui, tournée vers
 * `c.orientation`, ou (hors du rez-de-chaussée, dans une zone) vers le bord de la zone le plus proche de l'arrivée,
 * ou d'après `params.entrance`. Dans une zone, le plan est centré ; null s'il n'y tient pas.
 */
function frameOf(rng: Rng, p: GenerationParams, c: LevelConstraints, arrival: Rect | undefined, k: number): Frame | null {
  const contour = c.contour;
  if (contour?.kind === 'bands') return { bands: contour.bands, side: contour.side, origin: contour.origin };
  const zone = contour?.kind === 'zone' ? contour.rect : undefined;
  const bands = pickFootprint(rng.fork('footprint'), p.footprint, p.roomCount, zone ? 1 : GROWTH_FACTOR ** k);
  const side = c.orientation
    ?? (c.floor !== 0 && zone && arrival ? nearestSide(zone, arrival) : entranceSide(rng.fork('orientation'), p.entrance));
  if (!zone) return { bands, side, origin: { x: 0, y: 0 } };
  const { bounds } = bandRects(bands);
  const [w, h] = side === 'e' || side === 'w' ? [bounds.h, bounds.w] : [bounds.w, bounds.h];
  if (w > zone.w || h > zone.h) return null;
  return { bands, side, origin: { x: zone.x + Math.floor((zone.w - w) / 2), y: zone.y + Math.floor((zone.h - h) / 2) } };
}

/** Bord de `zone` le plus proche de `r` (sud, nord, est, ouest à égalité). */
function nearestSide(zone: Rect, r: Rect): Side {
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
 * une zone d'arrivée devient normale (les verrouillées restent). En pratique jamais le cas (une cage n'a qu'une porte,
 * d'arbre, et les secrètes sont tirées parmi les portes de boucle) : garde-fou.
 */
function openArrival(lv: Level, arrivals: readonly Rect[]): Level {
  if (arrivals.length === 0) return lv;
  const covers = (r: Rect, z: Rect) => z.x >= r.x && z.y >= r.y && z.x + z.w <= r.x + r.w && z.y + z.h <= r.y + r.h;
  const rooms = new Set(lv.rooms.filter((r) => arrivals.some((z) => covers(r.shape.rect, z))).map((r) => r.id));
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
