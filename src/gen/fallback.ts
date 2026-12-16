import { rectCells, type Rect, type Side } from '../core/geometry';
import type { GenerationParams, RoomShape } from '../core/model';
import type { Rng } from '../core/rng';
import type { FrozenContour } from '../core/stack';
import { bandRects } from './building/footprint';
import { KindChooser } from './connectionKind';
import { FloorMap } from './floormap';
import { clusterZones, growLayoutAround, workAreaSide, type Draft, type DraftDoor, type Plant } from './layout';
import type { LevelConstraints } from './level';

/** Essais de la croissance de secours avant le dernier recours (une seule salle). */
const FALLBACK_TRIES = 6;
/** Autour de chaque zone : de quoi loger le mur de sa salle et la marge de la zone de travail. */
const ZONE_ROOM = 2;
/** Sans contour : cases de part et d'autre des zones dans la zone de travail. */
const AROUND = 4;

/**
 * Génération de secours d'un niveau (spec multi-niveaux §5.4) : une salle sur chaque zone imposée, d'autres salles
 * dans le contour, le tout relié par des couloirs ; réussit toujours. Plan dans le repère commun, en salles taillées
 * quel que soit le mode. La zone de travail est le rectangle du contour (celui des bandes pour un bâtiment),
 * agrandie seulement si une zone en touche le bord ; elle ne reçoit alors que les salles des zones et ce qui les
 * relie. Dernier recours : une seule salle couvrant toutes les zones.
 */
export function fallbackLevel(params: GenerationParams, c: LevelConstraints, rng: Rng): Draft {
  const plant = plantOf(c);
  const base = c.contour ? contourRect(c.contour) : around(plant.zones, workAreaSide(params.roomCount));
  const area = plant.zones.reduce((r, z) => union(r, { x: z.x - ZONE_ROOM, y: z.y - ZONE_ROOM, w: z.w + 2 * ZONE_ROOM, h: z.h + 2 * ZONE_ROOM }), base);
  const expanded = area.w !== base.w || area.h !== base.h;
  const lp: GenerationParams = {
    ...params,
    symmetric: false,
    roomShapes: params.roomShapes === 'varied' ? 'varied' : 'rect',
    roomCount: expanded ? 1 : params.roomCount,
    bigRooms: 0,
    roundRooms: 'auto',
    entrance: params.symmetric && params.entrance === 'center' ? 'edge-s' : params.entrance,
  };
  for (let k = 0; k < FALLBACK_TRIES; k++) {
    const r = rng.fork(k === 0 ? 'try' : `try#${k + 1}`);
    const kinds = new KindChooser(r.fork('kinds'), lp, lp.roomCount - 1, null);
    const draft = growLayoutAround(r, lp, area, kinds, { ...plant, minSide: 3 });
    if (draft) return draft;
  }
  return singleRoom(lp, plant);
}

/**
 * Zones imposées de `c` décalées de (dx, dy) et regroupées : hors du rez-de-chaussée, la zone d'arrivée (première
 * zone de l'ancre `arrival`) en tête ; au rez-de-chaussée, toutes sont de simples zones à couvrir.
 */
export function plantOf(c: LevelConstraints, dx = 0, dy = 0): Plant {
  const arrival = c.floor !== 0 ? c.anchors.find((a) => a.arrival) : undefined;
  const rects = [...(arrival?.at ?? []), ...c.anchors.filter((a) => a !== arrival).flatMap((a) => a.at)];
  return { zones: clusterZones(rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy }))), arrival: arrival !== undefined };
}

/** Rectangle d'un contour figé dans le repère commun (englobant des bandes pour un bâtiment). */
export function contourRect(contour: FrozenContour): Rect {
  if (contour.kind === 'zone') return { ...contour.rect };
  const { bounds } = bandRects(contour.bands);
  const across = contour.side === 'e' || contour.side === 'w';
  return { x: contour.origin.x, y: contour.origin.y, w: across ? bounds.h : bounds.w, h: across ? bounds.w : bounds.h };
}

/** Carré de côté au moins `side`, centré sur les zones, qui les contient avec `AROUND` cases de chaque côté. */
export function around(zones: readonly Rect[], side: number): Rect {
  if (zones.length === 0) return { x: 0, y: 0, w: side, h: side };
  const box = zones.reduce(union);
  const s = Math.max(side, box.w + 2 * AROUND, box.h + 2 * AROUND);
  return { x: box.x + Math.floor(box.w / 2) - Math.floor(s / 2), y: box.y + Math.floor(box.h / 2) - Math.floor(s / 2), w: s, h: s };
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/**
 * Dernier recours : une salle rectangulaire couvrant toutes les zones, dans une zone de travail d'une case de plus
 * de chaque côté ; au rez-de-chaussée, porte extérieure au milieu du côté demandé (sud à défaut).
 */
function singleRoom(params: GenerationParams, plant: Plant): Draft {
  const box = plant.zones.reduce(union);
  const shape: RoomShape = { kind: 'rect', rect: box };
  const bounds: Rect = { x: box.x - 1, y: box.y - 1, w: box.w + 2, h: box.h + 2 };
  const map = new FloorMap(bounds);
  map.place(rectCells(box), []);
  let entranceDoor: DraftDoor = { at: { x: box.x, y: box.y }, orientation: 'h' };
  if (!plant.arrival) {
    const sides: Partial<Record<GenerationParams['entrance'], Side>> = { 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' };
    const side = sides[params.entrance] ?? 's';
    const mx = box.x + Math.floor(box.w / 2), my = box.y + Math.floor(box.h / 2);
    const at = { n: { x: mx, y: bounds.y }, s: { x: mx, y: box.y + box.h }, w: { x: bounds.x, y: my }, e: { x: box.x + box.w, y: my } }[side];
    entranceDoor = { at, orientation: side === 'n' || side === 's' ? 'h' : 'v', outside: true };
    map.place([], [at]);
  }
  return { bounds, map, rooms: [{ key: 0, shape, isEntrance: true }], connections: [], entranceDoor };
}
