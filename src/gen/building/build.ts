import { rectCells, type Point, type Rect } from '../../core/geometry';
import type { GenerationParams } from '../../core/model';
import type { Rng } from '../../core/rng';
import { FloorMap } from '../floormap';
import type { Draft, DraftConnection, DraftDoor, DraftRoom } from '../layout';
import { cutHalf, cutOnce, MIN_SIDE, type Region, type VoidFill, type Work } from './cut';
import { doorGraph, isSmall, placeDoors, reach, type Part } from './doors';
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
/** Vides tirés (spec §5.4) : au plus 3 (une paire symétrique compte pour un), un par 3 pièces latérales visées. */
const MAX_VOIDS = 3;
const PIECES_PER_VOID = 3;
const VOID_KINDS = ['secret', 'stairwell', 'solid', 'empty'] as const;
/** Découpes essayées (flux distincts) avant de relâcher les règles de portes. */
const CUT_TRIES = 6;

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

function buildOn(rng: Rng, params: GenerationParams, bands: readonly Band[], stairwells: readonly Rect[]): Draft {
  if (bands.length < 2) throw new Error('growBuilding: il faut au moins deux bandes');
  if (bands.some((b) => b.h < MIN_SIDE) || bands.slice(1).some((b) => b.hw < MIN_HW) || bands[0]!.hw < 1) {
    throw new Error('growBuilding: bande trop petite');
  }
  const { axis: X, rects, bounds } = bandRects(bands);
  const target = sidePieces(params.roomCount);
  const body = bands.slice(1);
  const hw0 = bands[0]!.hw;
  const top = rects[0]!;
  const last = rects[rects.length - 1]!;
  const mirror = (r: Rect): Rect => ({ x: 2 * X - (r.x + r.w - 1), y: r.y, w: r.w, h: r.h });

  // Cages imposées : ramenées sur la moitié gauche ; leur reflet est un vide aussi.
  const holes = new Map<string, Rect>();
  for (const s of stairwells) {
    if (s.x <= X && s.x + s.w - 1 >= X) throw new Error('growBuilding: cage d\'escalier imposée sur l\'axe (non prise en charge)');
    const h = s.x > X ? mirror(s) : s; // une cage et son reflet imposés tous deux : un seul vide à isoler
    holes.set(`${h.x},${h.y},${h.w},${h.h}`, h);
  }
  const entranceDoor: DraftDoor = { at: { x: X, y: bounds.y + bounds.h - 1 }, orientation: 'h', outside: true };
  const loops = Math.round(params.loopRate * params.roomCount);

  /**
   * Une découpe complète (essai `k`) : galerie d'axe, grande salle, coupes, vides tirés, portes. Null si les
   * portes ne passent pas aux règles strictes (sauf au dernier essai, où elles sont relâchées).
   */
  const plan = (k: number): { parts: Part[]; doors: NonNullable<ReturnType<typeof placeDoors>> } | null => {
    const label = (name: string) => (k === 0 ? name : `${name}#${k + 1}`);
    const cut = rng.fork(label('cut'));
    // Galerie d'axe : 1 ou 3 cases, continue de la bande sous la grande salle jusqu'au mur d'entrée.
    const g = body.every((b) => b.hw >= MIN_HW + 1) && cut.chance(WIDE_GALLERY_PROBABILITY) ? 1 : 0;
    // Grande salle : toute la bande du fond si elle est étroite ou si les ailes du corps suffisent déjà.
    const hallHw = hw0 < HALL_FULL_BELOW || body.length >= target
      ? hw0
      : cut.int(Math.max(2, Math.round(hw0 * HALL_SHARE[0])), Math.max(2, Math.min(hw0 - MIN_SIDE - 1, Math.round(hw0 * HALL_SHARE[1]))));

    const regions: Region[] = [];
    if (hallHw < hw0) regions.push({ rect: { x: top.x, y: top.y, w: hw0 - hallHw - 1, h: top.h }, crossable: false });
    rects.slice(1).forEach((r, i) => regions.push({ rect: { x: r.x, y: r.y, w: body[i]!.hw - g - 1, h: r.h }, crossable: true }));
    for (const h of holes.values()) {
      if (!regions.some((reg) => h.x >= reg.rect.x && h.y >= reg.rect.y && h.x + h.w <= reg.rect.x + reg.rect.w && h.y + h.h <= reg.rect.y + reg.rect.h)) {
        throw new Error('growBuilding: cage d\'escalier imposée hors des ailes');
      }
    }
    const half = cutHalf(cut, regions, target, [...holes.values()]);

    // Plan complet : galerie d'axe, grande salle, puis chaque morceau gauche suivi de son reflet.
    const assemble = (): Part[] => {
      const parts: Part[] = [
        { rect: { x: X - g, y: rects[1]!.y, w: 2 * g + 1, h: last.y + last.h - rects[1]!.y }, kind: 'gallery', twin: 0 },
        { rect: { x: X - hallHw, y: top.y, w: 2 * hallHw + 1, h: top.h }, kind: 'room', big: true, twin: 1 },
      ];
      for (const p of half) {
        const i = parts.length;
        const part: Part = { rect: p.rect, kind: p.kind, twin: i + 1 };
        if (p.secret) part.secret = true;
        if (p.fill) part.fill = p.fill;
        if (p.stairwell) part.stairwell = p.stairwell;
        const twin: Part = { ...part, rect: mirror(p.rect), twin: i };
        if (p.stairwell) twin.stairwell = mirror(p.stairwell);
        parts.push(part, twin);
      }
      return parts;
    };
    drawVoids(rng.fork(label('voids')), cut, half, assemble, X, entranceDoor.at, target);
    const parts = assemble();
    const doors = placeDoors(rng.fork(label('doors')), parts, X, entranceDoor.at, loops, k === CUT_TRIES - 1);
    return doors && { parts, doors };
  };
  let made: ReturnType<typeof plan> = null;
  for (let k = 0; k < CUT_TRIES && !made; k++) made = plan(k);
  const { parts, doors } = made!;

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

  const map = new FloorMap(bounds);
  for (const r of rooms) map.place(rectCells(r.shape.rect), []);
  map.place([], [entranceDoor.at, ...connections.map((c) => c.doors[0]!.at)]);

  // Vides : cages et massifs dessinés ; vides sans explication seulement notés. Autour d'une cage imposée, les
  // restes trop minces pour une pièce sont des massifs ; le reflet d'une cage non imposée est un vide.
  const imposed = new Set(stairwells.map(rectKey));
  const features: NonNullable<Draft['features']> = [];
  const empty: Rect[] = [];
  for (const p of parts) {
    if (p.kind !== 'void') continue;
    if (p.fill === 'empty') empty.push(p.rect);
    else if (p.fill) features.push({ kind: p.fill, rect: p.rect });
    else if (p.stairwell) {
      if (imposed.has(rectKey(p.stairwell))) features.push({ kind: 'stairwell', rect: p.stairwell });
      else empty.push(p.stairwell);
      for (const rect of rectMinus(p.rect, p.stairwell)) features.push({ kind: 'solid', rect });
    }
  }
  const draft: Draft = {
    bounds, map, rooms, connections, entranceDoor,
    bigRooms: parts.flatMap((p, i) => (p.big && keyOf.has(i) ? [keyOf.get(i)!] : [])),
    building: {
      axis: X,
      footprint: rects,
      voids: parts.filter((p, i) => p.kind === 'void' || !doors.reached.has(i)).map((p) => p.rect),
      empty,
    },
  };
  if (features.length) draft.features = features;
  return draft;
}

const rectKey = (r: Rect) => `${r.x},${r.y},${r.w},${r.h}`;

/** `outer` privé de `inner` (contenu) : bandes gauche et droite sur toute la hauteur, puis haut et bas. */
function rectMinus(outer: Rect, inner: Rect): Rect[] {
  const out: Rect[] = [];
  const ox1 = outer.x + outer.w, oy1 = outer.y + outer.h, ix1 = inner.x + inner.w, iy1 = inner.y + inner.h;
  if (inner.x > outer.x) out.push({ x: outer.x, y: outer.y, w: inner.x - outer.x, h: outer.h });
  if (ix1 < ox1) out.push({ x: ix1, y: outer.y, w: ox1 - ix1, h: outer.h });
  if (inner.y > outer.y) out.push({ x: inner.x, y: outer.y, w: inner.w, h: inner.y - outer.y });
  if (iy1 < oy1) out.push({ x: inner.x, y: iy1, w: inner.w, h: oy1 - iy1 });
  return out;
}

/**
 * Vides tirés (spec §5.4) : de 0 à 3 selon la taille, chacun d'une nature tirée, pris parmi les petites pièces
 * latérales gauches non traversantes (leur retrait ne coupe aucune autre salle de l'entrée) ; le reflet suit. Un
 * vide sans sol retire une salle : une coupe de plus la rend (la pièce secrète, elle, compte comme salle).
 */
function drawVoids(rng: Rng, cut: Rng, half: Work[], assemble: () => Part[], X: number, entrance: Point, target: number): void {
  const n = rng.int(0, Math.min(MAX_VOIDS, Math.round(target / PIECES_PER_VOID)));
  const kinds = Array.from({ length: n }, () => rng.pick(VOID_KINDS));
  for (const kind of kinds) {
    const parts = assemble();
    const g = doorGraph(parts, X, entrance);
    const blocked = new Set<number>();
    const leaves = new Set<number>();
    parts.forEach((p, i) => {
      if (p.kind === 'void') blocked.add(i);
      if (p.secret) leaves.add(i);
    });
    const all = reach(g, blocked, leaves);
    const pool = parts.flatMap((p, i) => {
      if (p.rect.x > X || !isSmall(p) || p.secret || !all.has(i)) return [];
      const b = new Set(blocked), l = new Set(leaves);
      (kind === 'secret' ? l : b).add(i);
      const r = reach(g, b, l);
      return [...all].every((j) => j === i ? kind === 'secret' ? r.has(j) : true : r.has(j)) ? [i] : [];
    });
    if (pool.length === 0) continue;
    const piece = half[(rng.pick(pool) - 2) / 2]!;
    if (kind === 'secret') {
      piece.secret = true;
    } else {
      piece.kind = 'void';
      piece.fill = kind satisfies VoidFill;
      cutOnce(cut, half);
    }
  }
}
