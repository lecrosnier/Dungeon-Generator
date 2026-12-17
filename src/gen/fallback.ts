import { rectCells, type Point, type Rect, type Side } from '../core/geometry';
import type { GenerationParams, RoomShape } from '../core/model';
import type { Rng } from '../core/rng';
import type { FrozenContour } from '../core/stack';
import { bandRects } from './building/footprint';
import { orientRect } from './building/orient';
import { KindChooser } from './connectionKind';
import { FloorMap } from './floormap';
import { DIRS, clusterZones, growLayoutAround, workAreaSide, type Draft, type DraftDoor, type Plant } from './layout';
import type { LevelConstraints } from './level';

/** Essais de la croissance de secours avant le dernier recours (une seule salle). */
const FALLBACK_TRIES = 6;
/** Sans contour : cases de part et d'autre des zones dans la zone de travail. */
const AROUND = 4;

/**
 * Génération de secours d'un niveau (spec multi-niveaux §5.4) : une salle sur chaque zone imposée, d'autres salles
 * dans le contour, le tout relié par des couloirs ; réussit toujours. Plan dans le repère commun, en salles taillées
 * quel que soit le mode. Les bornes sont le rectangle du contour (celui des bandes pour un bâtiment) et le sol
 * reste dedans. Une zone collée au bord du contour garde son sol contre ce bord : sa salle n'a alors pas de mur
 * dans la zone (seul écart à la marge d'une case). Dernier recours, et toujours pour le rez-de-chaussée d'un
 * bâtiment symétrique (porte extérieure sur l'axe) : une seule salle couvrant toutes les zones, ou, dans un
 * bâtiment dont les zones sont dans des bandes différentes, une salle par bande (`singleRoom`).
 */
export function fallbackLevel(params: GenerationParams, c: LevelConstraints, rng: Rng): Draft {
  const plant = plantOf(c);
  const area = c.contour ? contourRect(c.contour) : around(plant.zones, workAreaSide(params.roomCount));
  const lp: GenerationParams = {
    ...params,
    symmetric: false,
    roomShapes: params.roomShapes === 'varied' ? 'varied' : 'rect',
    bigRooms: 0,
    roundRooms: 'auto',
  };
  const onEdge = plant.zones.some((z) => z.x <= area.x || z.y <= area.y || z.x + z.w >= area.x + area.w || z.y + z.h >= area.y + area.h);
  // Zone collée au bord : carte élargie d'une case (le sol peut toucher le bord du contour, jamais en sortir).
  // Au rez-de-chaussée, la porte extérieure tomberait hors du contour : salle unique.
  const grown = params.symmetric && !plant.arrival ? null : !onEdge ? area : plant.arrival ? dilate(area) : null;
  // Contour de bâtiment : le sol reste dans celui des bandes (un étage au-dessus reste dans l'emprise du dessous).
  const floorIn = c.contour?.kind === 'bands' ? contourFloors(c.contour) : undefined;
  for (let k = 0; grown && k < FALLBACK_TRIES; k++) {
    const r = rng.fork(k === 0 ? 'try' : `try#${k + 1}`);
    const kinds = new KindChooser(r.fork('kinds'), lp, lp.roomCount - 1, null);
    const draft = growLayoutAround(r, lp, grown, kinds, { ...plant, minSide: 3, ...(floorIn ? { floorIn } : {}) });
    if (draft) return { ...draft, bounds: area };
  }
  const inBands = c.contour?.kind === 'bands' ? { floors: floorIn!, walls: contourInnerWalls(c.contour), zones: anchorRects(c) } : undefined;
  return singleRoom(params, plant, area, inBands);
}

const dilate = (r: Rect): Rect => ({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 });

/**
 * Zones imposées de `c` décalées de (dx, dy) et regroupées : hors du rez-de-chaussée, la zone d'arrivée (première
 * zone de l'ancre `arrival`) en tête ; au rez-de-chaussée, toutes sont de simples zones à couvrir. Zones des
 * ancres en colimaçon dans `spirals` (absent sans colimaçon).
 */
export function plantOf(c: LevelConstraints, dx = 0, dy = 0): Plant {
  const arrival = c.floor !== 0 ? c.anchors.find((a) => a.arrival) : undefined;
  const shift = (r: Rect): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });
  const plant: Plant = { zones: clusterZones(anchorRects(c).map(shift)), arrival: arrival !== undefined };
  const spirals = c.anchors.filter((a) => a.kind === 'spiral').flatMap((a) => a.at.map(shift));
  if (spirals.length > 0) plant.spirals = spirals;
  return plant;
}

/** Zones imposées de `c`, non regroupées : hors du rez-de-chaussée, celles de l'arrivée en tête. */
function anchorRects(c: LevelConstraints): Rect[] {
  const arrival = c.floor !== 0 ? c.anchors.find((a) => a.arrival) : undefined;
  return [...(arrival?.at ?? []), ...c.anchors.filter((a) => a !== arrival).flatMap((a) => a.at)];
}

/** Sol des bandes d'un contour de bâtiment, dans le repère commun. */
export function contourFloors(contour: FrozenContour & { kind: 'bands' }): Rect[] {
  const { rects, bounds } = bandRects(contour.bands);
  return rects.map(toCommon(contour, bounds));
}

/**
 * Rangées de mur intérieures d'un contour de bâtiment, dans le repère commun : entre deux bandes contiguës, sur les
 * colonnes communes aux deux (la galerie d'axe du bâtiment les traverse). Ni le mur extérieur ni les coins d'un T
 * ou d'une croix. Le sol des bandes et ces rangées forment l'intérieur du bâtiment, où un étage peut poser son sol.
 */
export function contourInnerWalls(contour: FrozenContour & { kind: 'bands' }): Rect[] {
  const { rects, bounds } = bandRects(contour.bands);
  return rects.slice(1).map((b, i) => {
    const a = rects[i]!;
    const x = Math.max(a.x, b.x);
    return { x, y: a.y + a.h, w: Math.min(a.x + a.w, b.x + b.w) - x, h: 1 };
  }).map(toCommon(contour, bounds));
}

/** Passage du repère canonique d'un contour de bâtiment (emprise `bounds`) au repère commun. */
function toCommon(contour: FrozenContour & { kind: 'bands' }, bounds: Rect): (q: Rect) => Rect {
  const orient = orientRect(contour.side, bounds.w, bounds.h);
  return (q) => {
    const o = orient(q);
    return { ...o, x: o.x + contour.origin.x, y: o.y + contour.origin.y };
  };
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
 * Bâtiment du dernier recours : sol (`floors`, dans l'ordre des bandes), murs entre bandes contiguës (`walls[k]`
 * entre `k` et `k + 1`) et zones imposées non regroupées (deux zones de part et d'autre d'un mur entre bandes le
 * sont dans `Plant.zones`), l'arrivée en tête.
 */
type InBands = { floors: readonly Rect[]; walls: readonly Rect[]; zones: readonly Rect[] };

/**
 * Dernier recours : une salle rectangulaire couvrant toutes les zones, bornes = zone de travail. Dans un bâtiment
 * (`inBands`), si les zones tombent dans des bandes différentes, une salle par bande, de la première à la dernière
 * bande touchée, reliées par une porte au milieu du mur entre deux bandes : le sol reste dans celui des bandes. Au
 * rez-de-chaussée, la salle s'étend jusqu'à la ligne intérieure d'un côté libre (celui demandé d'abord ; au centre,
 * elle couvre aussi le centre) et la porte extérieure est sur le bord, au milieu de la salle, ou sur l'axe pour un
 * bâtiment symétrique (bornes réduites d'une case au besoin pour un axe entier). Si la salle touche les quatre bords,
 * la porte reste à une case hors des bornes : seul cas où le contour est dépassé.
 */
function singleRoom(params: GenerationParams, plant: Plant, area: Rect, inBands?: InBands): Draft {
  // sans zone imposée (rez-de-chaussée resté figé sans voisin) : salle de 3×3 au centre
  const box = plant.zones.length > 0 ? plant.zones.reduce(union)
    : { x: area.x + Math.floor(area.w / 2) - 1, y: area.y + Math.floor(area.h / 2) - 1, w: 3, h: 3 };
  // zones dans des bandes différentes : cases à couvrir par une salle de leur bande (zones, puis côté entrée)
  const split = inBands && bandOf(inBands, inBands.zones) ? inBands : undefined;
  const cover: Rect[] = [...(split?.zones ?? plant.zones)];
  const reaches = (p: Point) => !split || split.floors.some((q) => inside({ ...p, w: 1, h: 1 }, q));
  /** Case de la salle d'entrée (une salle par bande) : l'arrivée, ou contre la porte extérieure. */
  let entry: Rect | undefined = cover[0];
  let bounds = area;
  let room = box;
  let entranceDoor: DraftDoor = { at: { x: box.x, y: box.y }, orientation: 'h' };
  if (!plant.arrival) {
    const asked: Partial<Record<GenerationParams['entrance'], Side>> = { 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' };
    const order = [...new Set<Side>([asked[params.entrance] ?? 's', 's', 'n', 'e', 'w'])];
    let door: { at: { x: number; y: number }; side: Side } | null = null;
    for (const side of order) {
      const b = params.symmetric ? oddAcross(area, box, side) : area;
      if (!b) continue;
      const free = { n: box.y > b.y, s: box.y + box.h < b.y + b.h, w: box.x > b.x, e: box.x + box.w < b.x + b.w }[side];
      if (!free) continue;
      const along = side === 'n' || side === 's'
        ? (params.symmetric ? b.x + (b.w - 1) / 2 : Math.min(Math.max(box.x + Math.floor(box.w / 2), b.x + 1), b.x + b.w - 2))
        : (params.symmetric ? b.y + (b.h - 1) / 2 : Math.min(Math.max(box.y + Math.floor(box.h / 2), b.y + 1), b.y + b.h - 2));
      const at = { n: { x: along, y: b.y }, s: { x: along, y: b.y + b.h - 1 }, w: { x: b.x, y: along }, e: { x: b.x + b.w - 1, y: along } }[side];
      const inner = { x: at.x - DIRS[side].x, y: at.y - DIRS[side].y };
      if (!reaches(inner)) continue;
      room = union(room, { ...inner, w: 1, h: 1 });
      cover.push({ ...inner, w: 1, h: 1 });
      entry = { ...inner, w: 1, h: 1 };
      const center = { x: b.x + Math.floor(b.w / 2), y: b.y + Math.floor(b.h / 2) };
      if (params.entrance === 'center' && !params.symmetric && reaches(center)) {
        room = union(room, { ...center, w: 1, h: 1 });
        cover.push({ ...center, w: 1, h: 1 });
      }
      bounds = b;
      door = { at, side };
      break;
    }
    if (!door) {
      const side = order[0] as Side;
      // une salle par bande : porte contre la salle la plus avancée de ce côté
      const r = split ? edgeRoom(bandRooms(split, cover).rooms, side) : box;
      entry = r;
      const at = { n: { x: r.x + Math.floor(r.w / 2), y: r.y - 1 }, s: { x: r.x + Math.floor(r.w / 2), y: r.y + r.h },
        w: { x: r.x - 1, y: r.y + Math.floor(r.h / 2) }, e: { x: r.x + r.w, y: r.y + Math.floor(r.h / 2) } }[side];
      door = { at, side };
    }
    entranceDoor = { at: door.at, orientation: door.side === 'n' || door.side === 's' ? 'h' : 'v', outside: true };
  }
  const map = new FloorMap(dilate(bounds));
  if (split) {
    const { rooms, doors } = bandRooms(split, cover);
    // la salle d'entrée, puis les autres dans l'ordre des bandes
    const first = rooms.findIndex((r) => inside(entry!, r));
    const order = [first, ...rooms.keys()].filter((i, k, a) => a.indexOf(i) === k);
    const key = (i: number) => order.indexOf(i);
    rooms.forEach((r) => map.place(rectCells(r), []));
    map.place([], [...doors.map((d) => d.at), ...(entranceDoor.outside ? [entranceDoor.at] : [])]);
    return {
      bounds,
      map,
      rooms: order.map((i) => ({ key: key(i), shape: { kind: 'rect', rect: rooms[i]! }, isEntrance: key(i) === 0 })),
      connections: doors.map((d, i) => ({ a: key(i), b: key(i + 1), kind: 'direct', doors: [d], isLoop: false })),
      entranceDoor,
    };
  }
  const shape: RoomShape = { kind: 'rect', rect: room };
  map.place(rectCells(room), entranceDoor.outside ? [entranceDoor.at] : []);
  return { bounds, map, rooms: [{ key: 0, shape, isEntrance: true }], connections: [], entranceDoor };
}

/**
 * Indices des bandes de `inBands` tenant chaque rectangle de `rects` ; null si tous sont dans une même bande ou si
 * l'un n'est dans aucune (une seule salle, comme sans bâtiment).
 */
function bandOf(inBands: InBands, rects: readonly Rect[]): number[] | null {
  const idx = rects.map((r) => inBands.floors.findIndex((q) => inside(r, q)));
  return idx.some((i) => i < 0) || new Set(idx).size < 2 ? null : idx;
}

/**
 * Une salle par bande, de la première à la dernière bande tenant un rectangle de `cover` (tous dans une bande) :
 * l'englobant des rectangles de sa bande et des cases contre les portes ; une porte au milieu du mur entre deux
 * bandes consécutives (`doors[k]` entre `rooms[k]` et `rooms[k + 1]`).
 */
function bandRooms(inBands: InBands, cover: readonly Rect[]): { rooms: Rect[]; doors: DraftDoor[] } {
  const idx = cover.map((r) => inBands.floors.findIndex((q) => inside(r, q)));
  const lo = Math.min(...idx), hi = Math.max(...idx);
  const parts: Rect[][] = [];
  for (let k = lo; k <= hi; k++) parts.push(cover.filter((_, i) => idx[i] === k));
  const doors: DraftDoor[] = [];
  for (let k = lo; k < hi; k++) {
    const w = inBands.walls[k]!;
    const across = w.h === 1; // mur horizontal (bâtiment ouvert au nord ou au sud)
    const at = across ? { x: w.x + Math.floor(w.w / 2), y: w.y } : { x: w.x, y: w.y + Math.floor(w.h / 2) };
    const d = across ? { x: 0, y: 1 } : { x: 1, y: 0 };
    const sides = [{ x: at.x - d.x, y: at.y - d.y }, { x: at.x + d.x, y: at.y + d.y }];
    for (const p of sides) {
      const band = inside({ ...p, w: 1, h: 1 }, inBands.floors[k]!) ? k : k + 1;
      parts[band - lo]!.push({ ...p, w: 1, h: 1 });
    }
    doors.push({ at, orientation: across ? 'h' : 'v' });
  }
  return { rooms: parts.map((p) => p.reduce(union)), doors };
}

/** Salle de `rooms` qui avance le plus du côté `side`. */
function edgeRoom(rooms: readonly Rect[], side: Side): Rect {
  const reach = (r: Rect) => ({ n: -r.y, s: r.y + r.h, w: -r.x, e: r.x + r.w }[side]);
  return rooms.reduce((a, b) => (reach(b) > reach(a) ? b : a));
}

const inside = (r: Rect, q: Rect): boolean => r.x >= q.x && r.y >= q.y && r.x + r.w <= q.x + q.w && r.y + r.h <= q.y + q.h;

/**
 * Bornes d'un bâtiment symétrique dont l'axe (perpendiculaire au côté `side`) tombe sur une case : la zone, ou
 * réduite d'une case du côté que les zones laissent libre ; null si impossible.
 */
function oddAcross(area: Rect, box: Rect, side: Side): Rect | null {
  const across = side === 'n' || side === 's';
  if ((across ? area.w : area.h) % 2 === 1) return area;
  if (across) {
    if (box.x + box.w < area.x + area.w - 1) return { ...area, w: area.w - 1 };
    if (box.x > area.x + 1) return { ...area, x: area.x + 1, w: area.w - 1 };
  } else {
    if (box.y + box.h < area.y + area.h - 1) return { ...area, h: area.h - 1 };
    if (box.y > area.y + 1) return { ...area, y: area.y + 1, h: area.h - 1 };
  }
  return null;
}
