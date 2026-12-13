import { pointKey, rectCells, type Point, type Rect } from '../../core/geometry';
import type { GenerationParams } from '../../core/model';
import type { Rng } from '../../core/rng';
import { FloorMap } from '../floormap';
import type { Draft, DraftConnection, DraftDoor, DraftRoom } from '../layout';
import { cutHalf, MIN_SIDE, type Piece, type Region } from './cut';
import { bandRects, MIN_HW, pickFootprint, resolveFootprint, sidePieces, type Band } from './footprint';

/** Tentatives de construction : l'aire visée est agrandie de 25 % à chaque nouvelle tentative. */
const ATTEMPTS = 4;
const GROWTH_FACTOR = 1.25;
/** Galerie d'axe de 3 cases (demi-largeur 1) : probabilité, si toutes les bandes du corps sont assez larges. */
const WIDE_GALLERY_PROBABILITY = 0.4;
/** Demi-largeur de la grande salle, en part de la demi-largeur de la bande du fond. */
const HALL_SHARE = [0.3, 0.55] as const;
/** En deçà, la grande salle occupe toute la bande du fond. */
const HALL_FULL_BELOW = 6;
/** Écart minimal (Tchebychev, exclu) entre deux portes, préféré lors du choix (règles fines : tâche 3). */
const DOOR_GAP = 2;

/** Emprise imposée (spec §5.1), dans le repère canonique de `bandRects` ; argument de fonction seulement. */
export interface ImposedFootprint {
  bands: Band[];
  /** Cages d'escalier imposées, conservées comme vides (contenues dans une aile). */
  stairwells?: Rect[];
}

/**
 * Bâtiment symétrique (spec §5.1–5.3) : quelques tentatives, emprise agrandie si les pièces manquent, la
 * meilleure (le plus de salles, galeries exclues) est gardée. Flux `building` du générateur racine seulement.
 */
export function growBuildingAttempts(params: GenerationParams, root: Rng): Draft {
  const building = root.fork('building');
  const kind = resolveFootprint(building.fork('footprint'), params.footprint);
  let best: { draft: Draft; n: number } | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const rng = building.fork(k === 0 ? 'attempt' : `attempt#${k + 1}`);
    const bands = pickFootprint(rng.fork('footprint'), kind, params.roomCount, GROWTH_FACTOR ** k);
    const draft = buildOn(rng, params, bands, []);
    const n = countRooms(draft);
    if (!best || n > best.n) best = { draft, n };
    if (n >= params.roomCount) break;
  }
  if (!best) throw new Error('unreachable');
  return best.draft;
}

/** Salles comptées dans `roomCount` : galeries exclues. */
export function countRooms(draft: Draft): number {
  return draft.rooms.filter((r) => !r.gallery).length;
}

/**
 * Plan intermédiaire d'un bâtiment, repère canonique (axe nord-sud, entrée au sud) : galerie d'axe (clé 0,
 * entrée), grande salle du fond (`big`), pièces latérales et galeries transversales en miroir, murs d'une case.
 */
export function growBuilding(rng: Rng, params: GenerationParams, imposed?: ImposedFootprint): Draft {
  const bands = imposed?.bands ?? pickFootprint(rng.fork('footprint'), params.footprint, params.roomCount);
  return buildOn(rng, params, bands, imposed?.stairwells ?? []);
}

/** Morceau du plan complet : pièce, galerie ou vide, avec sa position par rapport à l'axe. */
interface Part {
  rect: Rect;
  kind: 'room' | 'gallery' | 'void';
  big?: true;
  /** Indice du reflet (lui-même pour une pièce sur l'axe). */
  twin: number;
}

function buildOn(rng: Rng, params: GenerationParams, bands: readonly Band[], stairwells: readonly Rect[]): Draft {
  if (bands.length < 2) throw new Error('growBuilding: il faut au moins deux bandes');
  if (bands.some((b) => b.h < MIN_SIDE) || bands.slice(1).some((b) => b.hw < MIN_HW) || bands[0]!.hw < 1) {
    throw new Error('growBuilding: bande trop petite');
  }
  const { axis: X, rects, bounds } = bandRects(bands);
  const cut = rng.fork('cut');
  const target = sidePieces(params.roomCount);

  // Galerie d'axe : 1 ou 3 cases, continue de la bande sous la grande salle jusqu'au mur d'entrée.
  const body = bands.slice(1);
  const g = body.every((b) => b.hw >= MIN_HW + 1) && cut.chance(WIDE_GALLERY_PROBABILITY) ? 1 : 0;
  // Grande salle : toute la bande du fond si elle est étroite ou si les ailes du corps suffisent déjà.
  const hw0 = bands[0]!.hw;
  const hallHw = hw0 < HALL_FULL_BELOW || body.length >= target
    ? hw0
    : cut.int(Math.max(2, Math.round(hw0 * HALL_SHARE[0])), Math.max(2, Math.min(hw0 - MIN_SIDE - 1, Math.round(hw0 * HALL_SHARE[1]))));

  const regions: Region[] = [];
  const top = rects[0]!;
  if (hallHw < hw0) regions.push({ rect: { x: top.x, y: top.y, w: hw0 - hallHw - 1, h: top.h }, crossable: false });
  rects.slice(1).forEach((r, i) => regions.push({ rect: { x: r.x, y: r.y, w: body[i]!.hw - g - 1, h: r.h }, crossable: true }));

  // Cages imposées : ramenées sur la moitié gauche ; leur reflet est un vide aussi.
  const mirror = (r: Rect): Rect => ({ x: 2 * X - (r.x + r.w - 1), y: r.y, w: r.w, h: r.h });
  const holes = new Map<string, Rect>();
  for (const s of stairwells) {
    if (s.x <= X && s.x + s.w - 1 >= X) throw new Error('growBuilding: cage d\'escalier imposée sur l\'axe (non prise en charge)');
    const h = s.x > X ? mirror(s) : s; // une cage et son reflet imposés tous deux : un seul vide à isoler
    holes.set(`${h.x},${h.y},${h.w},${h.h}`, h);
  }
  for (const h of holes.values()) {
    if (!regions.some((reg) => h.x >= reg.rect.x && h.y >= reg.rect.y && h.x + h.w <= reg.rect.x + reg.rect.w && h.y + h.h <= reg.rect.y + reg.rect.h)) {
      throw new Error('growBuilding: cage d\'escalier imposée hors des ailes');
    }
  }
  const half: Piece[] = cutHalf(cut, regions, target, [...holes.values()]);

  // Plan complet : galerie d'axe, grande salle, puis chaque morceau gauche suivi de son reflet.
  const last = rects[rects.length - 1]!;
  const parts: Part[] = [
    { rect: { x: X - g, y: rects[1]!.y, w: 2 * g + 1, h: last.y + last.h - rects[1]!.y }, kind: 'gallery', twin: 0 },
    { rect: { x: X - hallHw, y: top.y, w: 2 * hallHw + 1, h: top.h }, kind: 'room', big: true, twin: 1 },
  ];
  for (const p of half) {
    const i = parts.length;
    parts.push({ rect: p.rect, kind: p.kind, twin: i + 1 }, { rect: mirror(p.rect), kind: p.kind, twin: i });
  }

  const doors = placeDoors(rng.fork('doors'), parts, X);

  // Salles du plan : morceaux atteints (un morceau isolé par un vide imposé devient un vide).
  const keyOf = new Map<number, number>();
  const rooms: DraftRoom[] = [];
  parts.forEach((p, i) => {
    if (p.kind === 'void' || !doors.reached.has(i)) return;
    keyOf.set(i, rooms.length);
    const room: DraftRoom = { key: rooms.length, shape: { kind: 'rect', rect: p.rect }, isEntrance: i === 0 };
    if (p.kind === 'gallery') room.gallery = true;
    rooms.push(room);
  });
  const connections: DraftConnection[] = doors.links.map((l) => ({
    a: keyOf.get(l.a)!, b: keyOf.get(l.b)!, kind: 'direct', doors: [l.door], isLoop: l.isLoop,
  }));
  const entranceDoor: DraftDoor = { at: { x: X, y: bounds.y + bounds.h - 1 }, orientation: 'h', outside: true };

  const map = new FloorMap(bounds);
  for (const r of rooms) map.place(rectCells(r.shape.rect), []);
  map.place([], [entranceDoor.at, ...connections.map((c) => c.doors[0]!.at)]);

  const features = stairwells.map((rect) => ({ kind: 'stairwell' as const, rect }));
  const draft: Draft = {
    bounds, map, rooms, connections, entranceDoor,
    bigRooms: parts.flatMap((p, i) => (p.big && keyOf.has(i) ? [keyOf.get(i)!] : [])),
    building: {
      axis: X,
      footprint: rects,
      voids: parts.filter((p, i) => p.kind === 'void' || !doors.reached.has(i)).map((p) => p.rect),
    },
  };
  if (features.length) draft.features = features;
  return draft;
}

interface Candidate { a: number; b: number; door: DraftDoor }
interface Link extends Candidate { isLoop: boolean }

/**
 * Arbre d'accès (spec §5.3, règle simple) : parcours en largeur depuis la galerie d'entrée sur la moitié
 * gauche et l'axe, galeries d'abord ; une porte par nouvelle pièce sur le mur commun, puis son reflet.
 * Préférence : loin des autres portes et hors des croisements de murs (règles fines : tâche 3).
 */
function placeDoors(rng: Rng, parts: readonly Part[], X: number): { links: Link[]; reached: Set<number> } {
  const owner = new Map<string, number>();
  parts.forEach((p, i) => { if (p.kind !== 'void') for (const c of rectCells(p.rect)) owner.set(pointKey(c), i); });
  const own = (x: number, y: number) => owner.get(`${x},${y}`);

  // Portes possibles : case de mur entre deux morceaux, de part et d'autre, les deux autres voisines en mur.
  const candidates = new Map<number, Candidate[]>();
  const push = (c: Candidate) => {
    for (const i of [c.a, c.b]) (candidates.get(i) ?? candidates.set(i, []).get(i)!).push(c);
  };
  const xs = parts.flatMap((p) => [p.rect.x, p.rect.x + p.rect.w - 1]);
  const ys = parts.flatMap((p) => [p.rect.y, p.rect.y + p.rect.h - 1]);
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
      if (own(x, y) !== undefined) continue;
      const [w, e, n, s] = [own(x - 1, y), own(x + 1, y), own(x, y - 1), own(x, y + 1)];
      if (w !== undefined && e !== undefined && w !== e && n === undefined && s === undefined) {
        push({ a: w, b: e, door: { at: { x, y }, orientation: 'v' } });
      }
      if (n !== undefined && s !== undefined && n !== s && w === undefined && e === undefined) {
        push({ a: n, b: s, door: { at: { x, y }, orientation: 'h' } });
      }
    }
  }

  const onAxis = (i: number) => parts[i]!.twin === i;
  const placed: Point[] = [];
  const tooClose = (at: Point) => placed.some((q) => Math.max(Math.abs(q.x - at.x), Math.abs(q.y - at.y)) <= DOOR_GAP);
  /** Contre un croisement de murs : une case voisine le long du mur n'a pas de sol des deux côtés. */
  const nearJunction = (d: DraftDoor) => {
    const along = d.orientation === 'h' ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
    const across = d.orientation === 'h' ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
    return along.some(([dx, dy]) => across.some(([sx, sy]) => own(d.at.x + dx! + sx!, d.at.y + dy! + sy!) === undefined));
  };

  const links: Link[] = [];
  const add = (a: number, b: number, door: DraftDoor, isLoop = false) => {
    links.push({ a, b, door, isLoop });
    placed.push(door.at);
  };
  const reached = new Set<number>([0]);
  const queue = [0];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const next = [...new Set((candidates.get(i) ?? []).map((c) => (c.a === i ? c.b : c.a)))]
      .filter((j) => parts[j]!.rect.x <= X)
      .sort((u, v) => Number(parts[v]!.kind === 'gallery') - Number(parts[u]!.kind === 'gallery') || u - v);
    for (const j of next) {
      if (reached.has(j)) continue;
      let cands = (candidates.get(i) ?? []).filter((c) => (c.a === j || c.b === j) && c.door.at.x <= X);
      // Entre deux pièces de l'axe, la porte est sur l'axe : elle est son propre reflet.
      if (onAxis(i) && onAxis(j)) cands = cands.filter((c) => c.door.at.x === X);
      const good = cands.filter((c) => !tooClose(c.door.at) && !nearJunction(c.door));
      const fair = cands.filter((c) => !tooClose(c.door.at));
      const pool = good.length ? good : fair.length ? fair : cands;
      if (pool.length === 0) continue;
      const c = rng.pick(pool);
      add(i, j, c.door);
      reached.add(j);
      queue.push(j);
      if (c.door.at.x !== X) {
        // Reflet : la pièce jumelle est atteinte par la porte reflétée (boucle si la pièce atteinte est sur l'axe).
        const t = parts[j]!.twin;
        add(parts[i]!.twin, t, { ...c.door, at: { x: 2 * X - c.door.at.x, y: c.door.at.y } }, onAxis(j));
        reached.add(t);
      }
    }
  }
  return { links, reached };
}
