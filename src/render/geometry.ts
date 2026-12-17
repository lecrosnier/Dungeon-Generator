import { pointKey, type Point, type Rect } from '../core/geometry';
import type { Level } from '../core/model';
import { shapeCells, shapeOutline } from '../core/shapes';
import { f } from './fmt';
import { organicGeometry, type OrganicPin } from './organic';
import { passageCells } from './parts/barricade';

export interface RenderGeometry {
  isFloor(x: number, y: number): boolean;
  isRoomCell(x: number, y: number): boolean;
  /** Cases de sol, triées (y puis x). */
  floorCells: readonly Point[];
  /**
   * Boucles fermées, sommets d'angle uniquement, sens horaire à l'écran, ordre déterministe. Les suites
   * d'arêtes qui bordent une salle ronde ou octogonale suivent son contour exact (arc échantillonné, pans).
   */
  contours: readonly Point[][];
  /** Cases de salle dont une partie est hors du contour exact (rondes, octogones), triées (y puis x). */
  partialCells: readonly Point[];
  /** Tracé du sol : cases pleines fusionnées + contours exacts des salles à forme. */
  floorD: string;
  /** Boîte englobante du sol + 3 cases (ou la marge demandée : sol extérieur d'un bâtiment). */
  frame: Rect;
  /**
   * Distance de Chebyshev au sol le plus proche, plafonnée à 9 : 0 sur les cases de sol pleines, 1 sur les
   * cases partielles (sol, mais dessinées en roche autour du contour exact) ; la distance des autres cases
   * est calculée depuis toutes les cases de sol, partielles comprises.
   */
  dist(x: number, y: number): number;
  /** Taille de la poche fermée (4-connexe, dist ≥ 3) contenant la case ; null sinon. */
  closedPocketSize(x: number, y: number): number | null;
  /** Cases de sol au contour lissé (grottes, zones, boyaux et leurs portes), clés `x,y` ; vide hors grottes. */
  organic: ReadonlySet<string>;
}

const MARGIN = 3;
const DIST_CAP = 9;
const POCKET_DIST = 3;
const BLEED = 0.03;
/** Pas d'échantillonnage des arcs (en cases). */
const ARC_STEP = 0.25;
const EPS = 1e-9;
/** Propriétaire des arêtes qui bordent une grotte, un boyau ou une zone (contour lissé). */
const ORGANIC = -2;
/** Recherche du raccord d'une paroi taillée sur le contour lissé : au plus 1,5 case du coin. */
const ATTACH_REACH = 1.5;

/** Contour exact d'une salle ronde ou octogonale : polyligne fermée, sens horaire à l'écran. */
interface Exact {
  pts: readonly (readonly [number, number])[];
  /** Position d'un point sur le contour, en abscisse curviligne [0, périmètre[ (projection orthogonale). */
  project(x: number, y: number): number;
  /** Abscisse curviligne de chaque sommet. */
  at: readonly number[];
  perimeter: number;
  /** Le point est-il strictement hors du contour ? */
  outside(x: number, y: number): boolean;
}

function exactOf(outline: ReturnType<typeof shapeOutline>): Exact {
  let pts: [number, number][];
  let outside: (x: number, y: number) => boolean;
  if (outline.kind === 'organic') throw new Error('exactOf : contour organique sans forme exacte');
  if (outline.kind === 'circle') {
    const { cx, cy, r } = outline;
    const n = Math.max(16, 4 * Math.round((2 * Math.PI * r) / ARC_STEP / 4));
    pts = [];
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      // arrondi à 2 décimales dès ici : murs, sol et grille partagent exactement les mêmes sommets
      pts.push([Number(f(cx + r * Math.cos(a))), Number(f(cy + r * Math.sin(a)))]);
    }
    outside = (x, y) => Math.hypot(x - cx, y - cy) > r + EPS;
  } else {
    pts = outline.points.map(([x, y]) => [x, y]);
    // polygone convexe horaire (y vers le bas) : dehors si à gauche d'une arête
    outside = (x, y) => pts.some((a, i) => {
      const b = pts[(i + 1) % pts.length]!;
      return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < -EPS;
    });
  }
  const at: number[] = [];
  let perimeter = 0;
  for (let i = 0; i < pts.length; i++) {
    at.push(perimeter);
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    perimeter += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const project = (x: number, y: number): number => {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2));
      const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
      if (d < bestD - EPS) { bestD = d; best = at[i]! + t * Math.sqrt(len2); }
    }
    return best;
  };
  return { pts, project, at, perimeter, outside };
}

/**
 * `margin` : cases autour du sol dans le cadre (3 par défaut ; plus pour le sol extérieur d'un bâtiment).
 * `frameOverride` : cadre imposé, qui contient celui du niveau (cadre commun des images d'un donjon à plusieurs
 * niveaux) : roche, distances et poches sont calculées sur lui.
 */
export function buildGeometry(level: Level, floorFilter?: ReadonlySet<string>, margin = MARGIN, frameOverride?: Rect): RenderGeometry {
  const allowed = (p: Point) => !floorFilter || floorFilter.has(pointKey(p));
  const floor = new Set<string>();
  const roomCells = new Set<string>();
  const add = (p: Point, room: boolean) => {
    if (!allowed(p)) return;
    const k = pointKey(p);
    floor.add(k);
    if (room) roomCells.add(k);
  };
  // Salles rondes et octogonales entièrement présentes : contour exact et cases partielles.
  const exacts: Exact[] = [];
  const owner = new Map<string, number>();
  const partial = new Set<string>();
  for (const r of level.rooms) {
    const cells = shapeCells(r.shape);
    for (const p of cells) add(p, true);
    if (r.shape.kind !== 'round' && r.shape.kind !== 'octagon') continue;
    if (!cells.every(allowed)) continue;
    const ex = exactOf(shapeOutline(r.shape));
    const id = exacts.push(ex) - 1;
    for (const p of cells) {
      const k = pointKey(p);
      owner.set(k, id);
      if (ex.outside(p.x, p.y) || ex.outside(p.x + 1, p.y) || ex.outside(p.x + 1, p.y + 1) || ex.outside(p.x, p.y + 1)) partial.add(k);
    }
  }
  for (const c of level.corridors) for (const p of c.cells) add(p, false);
  for (const d of level.doors) add(d.at, false);

  const floorCells: Point[] = [...floor].map((s) => {
    const [x, y] = s.split(',').map(Number);
    return { x: x!, y: y! };
  });
  floorCells.sort((a, b) => a.y - b.y || a.x - b.x);

  const isFloor = (x: number, y: number) => floor.has(`${x},${y}`);
  const isRoomCell = (x: number, y: number) => roomCells.has(`${x},${y}`);

  if (floorCells.length === 0) {
    return {
      isFloor, isRoomCell, floorCells, contours: [], partialCells: [], floorD: '',
      frame: frameOverride ?? { x: 0, y: 0, w: 0, h: 0 },
      dist: () => DIST_CAP,
      closedPocketSize: () => null,
      organic: new Set(),
    };
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of floorCells) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const frame: Rect = frameOverride
    ?? { x: minX - margin, y: minY - margin, w: maxX - minX + 1 + 2 * margin, h: maxY - minY + 1 + 2 * margin };

  // Grottes, boyaux et zones (3b §6) : contour lissé ; leurs cases de sol hors du contour sont partielles.
  const organic = organicCells(level, floor);
  const org = organic.size > 0
    ? organicGeometry((x, y) => organic.has(`${x},${y}`), frame, organicPins(level, organic))
    : null;
  if (org) for (const k of org.partial) partial.add(k);

  const partialCells = floorCells.filter((p) => partial.has(pointKey(p)));
  let floorD = floorPathD(floorCells.filter((p) => !partial.has(pointKey(p))))
    + exacts.map((ex) => `M${ex.pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`).join('');

  const { w, h } = frame;
  const idx = (x: number, y: number) => (y - frame.y) * w + (x - frame.x);
  const inFrame = (x: number, y: number) => x >= frame.x && y >= frame.y && x < frame.x + w && y < frame.y + h;
  // Distance de Chebyshev : deux passes (avant / arrière) avec voisinage 8-connexe.
  const distArr = new Uint8Array(w * h).fill(DIST_CAP);
  // Vides d'un bâtiment (massifs, vides sans explication) et leur mur d'une case (dans `bounds` : le
  // mur extérieur, jamais au-delà) : roche pleine, à distance 1 comme un mur, posée avant la propagation pour que
  // la roche hors du bâtiment s'estompe comme ailleurs. Rien pour les plans non symétriques (sans `features`).
  const b = level.bounds;
  for (const ft of level.features ?? []) {
    const { x: rx, y: ry, w: rw, h: rh } = ft.rect;
    for (let y = Math.max(ry - 1, b.y); y <= Math.min(ry + rh, b.y + b.h - 1); y++) {
      for (let x = Math.max(rx - 1, b.x); x <= Math.min(rx + rw, b.x + b.w - 1); x++) {
        if (inFrame(x, y) && !floor.has(`${x},${y}`)) distArr[idx(x, y)] = 1;
      }
    }
  }
  for (const p of floorCells) distArr[idx(p.x, p.y)] = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let d = distArr[y * w + x]!;
      for (const [dx, dy] of [[-1, 0], [-1, -1], [0, -1], [1, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w) continue;
        d = Math.min(d, distArr[ny * w + nx]! + 1);
      }
      distArr[y * w + x] = Math.min(d, DIST_CAP);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      let d = distArr[y * w + x]!;
      for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny >= h || nx >= w) continue;
        d = Math.min(d, distArr[ny * w + nx]! + 1);
      }
      distArr[y * w + x] = Math.min(d, DIST_CAP);
    }
  }
  // Une case partielle compte comme roche à distance 1 (après la propagation : les autres distances ne bougent pas).
  for (const p of partialCells) distArr[idx(p.x, p.y)] = 1;
  const dist = (x: number, y: number) => (inFrame(x, y) ? distArr[idx(x, y)]! : DIST_CAP);

  // Poches : composantes 4-connexes de cases à dist ≥ 3, « fermées » si elles ne touchent pas le bord du frame.
  const pocketArr = new Int32Array(w * h).fill(-1);
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || distArr[start]! < POCKET_DIST) continue;
    const comp: number[] = [start];
    seen[start] = 1;
    let touchesBorder = false;
    for (let i = 0; i < comp.length; i++) {
      const c = comp[i]!;
      const x = c % w, y = (c - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesBorder = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (seen[n] || distArr[n]! < POCKET_DIST) continue;
        seen[n] = 1;
        comp.push(n);
      }
    }
    if (!touchesBorder) for (const c of comp) pocketArr[c] = comp.length;
  }
  const closedPocketSize = (x: number, y: number) => {
    if (!inFrame(x, y)) return null;
    const v = pocketArr[idx(x, y)]!;
    return v < 0 ? null : v;
  };

  const ownerOf = (x: number, y: number) => (organic.has(`${x},${y}`) ? ORGANIC : owner.get(`${x},${y}`) ?? -1);
  const raws = buildContours(floorCells, isFloor, ownerOf);
  let contours: Point[][];
  if (!org) {
    contours = raws.map((r) => dropCollinear(r.owners.some((o) => o >= 0) ? withExact(r.pts, r.owners, exacts) : r.pts));
  } else {
    const res = organicContoursOf(raws, exacts, org.loops, floorCells, isFloor, organic);
    contours = res.contours;
    floorD += res.floorD;
  }
  return { isFloor, isRoomCell, floorCells, contours, partialCells, floorD, frame, dist, closedPocketSize, organic };
}

/** Sol : séquences horizontales de cases fusionnées, léger débord pour éviter les joints. */
function floorPathD(cells: readonly Point[]): string {
  let d = '';
  for (let i = 0; i < cells.length; ) {
    const { x, y } = cells[i]!;
    let j = i + 1;
    while (j < cells.length && cells[j]!.y === y && cells[j]!.x === x + (j - i)) j++;
    const len = j - i;
    d += `M${f(x - BLEED)} ${f(y - BLEED)}h${f(len + 2 * BLEED)}v${f(1 + 2 * BLEED)}h${f(-(len + 2 * BLEED))}z`;
    i = j;
  }
  return d;
}

type Edge = { to: Point; used: boolean; owner: number };

/** Boucle de cases : sommets d'angle, propriétaire de chaque arête (arête i : sommet i → i+1), case à droite de la première. */
interface RawLoop { pts: Point[]; owners: number[]; cell: Point }

/** Arêtes orientées autour de chaque case de sol (sol à droite, sens horaire à l'écran), chaînées en boucles. */
function buildContours(
  floorCells: readonly Point[], isFloor: (x: number, y: number) => boolean,
  ownerOf: (x: number, y: number) => number,
): RawLoop[] {
  const out = new Map<string, Edge[]>();
  let owner = -1;
  const addEdge = (ax: number, ay: number, bx: number, by: number) => {
    const k = `${ax},${ay}`;
    const list = out.get(k);
    const e = { to: { x: bx, y: by }, used: false, owner };
    if (list) list.push(e); else out.set(k, [e]);
  };
  for (const { x, y } of floorCells) {
    owner = ownerOf(x, y);
    if (!isFloor(x, y - 1)) addEdge(x, y, x + 1, y);
    if (!isFloor(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1);
    if (!isFloor(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1);
    if (!isFloor(x - 1, y)) addEdge(x, y + 1, x, y);
  }
  const starts = [...out.keys()].map((k) => {
    const [x, y] = k.split(',').map(Number);
    return { x: x!, y: y! };
  }).sort((a, b) => a.y - b.y || a.x - b.x);

  const contours: RawLoop[] = [];
  for (const s of starts) {
    for (const first of out.get(pointKey(s))!) {
      if (first.used) continue;
      const loop: Point[] = [s];
      const owners: number[] = [];
      let prev = s;
      let edge = first;
      for (;;) {
        edge.used = true;
        owners.push(edge.owner);
        const cur = edge.to;
        if (cur.x === s.x && cur.y === s.y) break;
        loop.push(cur);
        const cands = (out.get(pointKey(cur)) ?? []).filter((e) => !e.used);
        if (cands.length === 0) break;
        // Aux sommets de pincement (deux cases en diagonale), on tourne à droite : chaque case garde sa boucle.
        const dx = cur.x - prev.x, dy = cur.y - prev.y;
        const turn = (e: Edge) => dx * (e.to.y - cur.y) - dy * (e.to.x - cur.x); // >0 : droite à l'écran
        cands.sort((a, b) => turn(b) - turn(a));
        prev = cur;
        edge = cands[0]!;
      }
      // case à droite de la première arête
      const b0 = loop[1] ?? first.to;
      const dx = b0.x - s.x, dy = b0.y - s.y;
      const cell = { x: Math.floor((s.x + b0.x) / 2 - dy / 2), y: Math.floor((s.y + b0.y) / 2 + dx / 2) };
      contours.push({ pts: loop, owners, cell });
    }
  }
  return contours;
}

/** Retire les sommets alignés avec leurs deux voisins. */
function dropCollinear(pts: readonly Point[]): Point[] {
  return pts.filter((p, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length]!, b = pts[(i + 1) % pts.length]!;
    return Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > EPS;
  });
}

/**
 * Remplace, dans une boucle de cases, chaque suite d'arêtes bordant une même salle à forme par son
 * contour exact : les extrémités de la suite (coins de porte ou de couloir) sont gardées, et l'on suit
 * le contour (sens horaire) entre leurs projections.
 */
function withExact(loop: readonly Point[], owners: readonly number[], exacts: readonly Exact[]): Point[] {
  const n = loop.length;
  const first = owners[0]!;
  if (owners.every((o) => o === first)) {
    return exacts[first]!.pts.map(([x, y]) => ({ x, y }));
  }
  // départ : une arête dont le propriétaire diffère de la précédente
  let start = 0;
  while (owners[start] === owners[(start - 1 + n) % n]) start++;
  const res: Point[] = [];
  for (let k = 0; k < n; ) {
    const i = (start + k) % n;
    const o = owners[i]!;
    res.push(loop[i]!);
    let m = k + 1;
    while (m < n && owners[(start + m) % n] === o) m++;
    if (o >= 0) {
      res.push(...exactRun(exacts[o]!, loop[i]!, loop[(start + m) % n]!).slice(1, -1));
    } else {
      for (let q = k + 1; q < m; q++) res.push(loop[(start + q) % n]!);
    }
    k = m;
  }
  return res;
}

/**
 * Cases au contour lissé (3b §6) : grottes et zones, boyaux, et portes dont tous les voisins de sol en sont
 * (porte extérieure d'un mode de grotte, emplacements de passage) ; filtre appliqué (sous-ensemble de `floor`).
 */
function organicCells(level: Level, floor: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const add = (p: Point) => { const k = pointKey(p); if (floor.has(k)) out.add(k); };
  for (const r of level.rooms) if (r.shape.kind === 'cave') for (const p of r.shape.cells) add(p);
  for (const c of level.corridors) if (c.style === 'cave') for (const p of c.cells) add(p);
  if (out.size === 0) return out;
  for (const d of level.doors) {
    if (!floor.has(pointKey(d.at))) continue;
    let some = false, other = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const k = `${d.at.x + dx},${d.at.y + dy}`;
      if (out.has(k)) some = true;
      else if (floor.has(k)) other = true;
    }
    if (some && !other) out.add(pointKey(d.at));
  }
  return out;
}

/**
 * Jambages droits (3b §6) : seulement les emplacements de passage occupés (porte ou barricade, porte extérieure
 * d'un mode de grotte comprise) au contour lissé. Un emplacement vide garde le contour organique (ruling R6 : des
 * jambages sur chaque emplacement rendraient les grottes anguleuses) ; le contour change donc localement quand
 * le MJ pose une porte au clic. Un emplacement dont une case est hors du contour lissé (taillé, ou filtré hors
 * de la page) n'en a pas.
 */
function organicPins(level: Level, organic: ReadonlySet<string>): OrganicPin[] {
  const pins: OrganicPin[] = [];
  for (const d of level.doors) {
    if (!d.passage || d.kind === 'none') continue;
    // même règle que portes et barricades (`onPage`) : toutes les cases, ici au contour lissé (⊂ page filtrée)
    if (passageCells(d).every((c) => organic.has(pointKey(c)))) pins.push({ at: d.at, orientation: d.orientation, width: d.passage.width });
  }
  return pins;
}

interface Track { pts: readonly Point[]; at: number[]; perimeter: number }

function trackOf(pts: readonly Point[]): Track {
  const at: number[] = [];
  let perimeter = 0;
  for (let i = 0; i < pts.length; i++) {
    at.push(perimeter);
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return { pts, at, perimeter };
}

/**
 * Raccord sur une boucle lissée d'un coin de paroi taillée `a`, dans le prolongement de la paroi (direction
 * unitaire `d`) : intersection la plus proche du coin à moins d'ATTACH_REACH, sinon projection orthogonale.
 */
function attach(tr: Track, a: Point, d: Point): { p: Point; s: number } {
  let best: { p: Point; s: number } | null = null, bestT = ATTACH_REACH + EPS;
  const n = tr.pts.length;
  for (let i = 0; i < n; i++) {
    const p = tr.pts[i]!, q = tr.pts[(i + 1) % n]!;
    // droite a + t·d (d axial) ; coordonnée transverse
    const pa = d.x !== 0 ? p.y - a.y : p.x - a.x, qa = d.x !== 0 ? q.y - a.y : q.x - a.x;
    if (pa * qa > 0 || pa === qa) continue;
    const u = pa / (pa - qa);
    const x = p.x + (q.x - p.x) * u, y = p.y + (q.y - p.y) * u;
    const t = Math.abs((x - a.x) * d.x + (y - a.y) * d.y);
    if (t < bestT) {
      bestT = t;
      best = { p: { x: Number(f(x)), y: Number(f(y)) }, s: tr.at[i]! + u * Math.hypot(q.x - p.x, q.y - p.y) };
    }
  }
  if (best) return best;
  let bestD = Infinity;
  let res = { p: tr.pts[0]!, s: 0 };
  for (let i = 0; i < n; i++) {
    const p = tr.pts[i]!, q = tr.pts[(i + 1) % n]!;
    const dx = q.x - p.x, dy = q.y - p.y;
    const len2 = dx * dx + dy * dy;
    const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((a.x - p.x) * dx + (a.y - p.y) * dy) / len2));
    const x = p.x + dx * u, y = p.y + dy * u;
    const dd = Math.hypot(x - a.x, y - a.y);
    if (dd < bestD - EPS) { bestD = dd; res = { p: { x: Number(f(x)), y: Number(f(y)) }, s: tr.at[i]! + u * Math.sqrt(len2) }; }
  }
  return res;
}

/**
 * Contours d'un niveau avec grottes : les boucles de cases entièrement lissées sont remplacées par les boucles
 * lissées ; dans une boucle mixte (galerie, salle taillée), chaque suite d'arêtes de grotte est remplacée par
 * la portion de boucle lissée entre les raccords des parois taillées (prolongées jusqu'au contour : pas de
 * marche). Sol : en plus des cases pleines, les boucles des composantes qui contiennent une grotte.
 */
function organicContoursOf(
  raws: readonly RawLoop[], exacts: readonly Exact[], organicLoops: readonly Point[][],
  floorCells: readonly Point[], isFloor: (x: number, y: number) => boolean, organic: ReadonlySet<string>,
): { contours: Point[][]; floorD: string } {
  const tracks = organicLoops.map(trackOf);
  // index : case → boucles lissées qui la traversent (échantillonnage des segments au quart de case)
  const byCell = new Map<string, Set<number>>();
  tracks.forEach((tr, id) => {
    const n = tr.pts.length;
    for (let i = 0; i < n; i++) {
      const p = tr.pts[i]!, q = tr.pts[(i + 1) % n]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.25));
      for (let k = 0; k < steps; k++) {
        const x = p.x + ((q.x - p.x) * k) / steps, y = p.y + ((q.y - p.y) * k) / steps;
        const key = `${Math.floor(x)},${Math.floor(y)}`;
        let set = byCell.get(key);
        if (!set) byCell.set(key, (set = new Set()));
        set.add(id);
      }
    }
  });
  // boucle lissée d'une suite d'arêtes : la plus présente dans les cases de part et d'autre de ses arêtes
  const vote = (pts: readonly Point[]): number => {
    const count = new Map<number, number>();
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = -(b.y - a.y) / 2, ny = (b.x - a.x) / 2;
      for (const side of [1, -1]) {
        for (const id of byCell.get(`${Math.floor(mx + side * nx)},${Math.floor(my + side * ny)}`) ?? []) count.set(id, (count.get(id) ?? 0) + 1);
      }
    }
    let best = -1, bestN = 0;
    for (const [id, c] of [...count].sort((a, b) => a[0] - b[0])) if (c > bestN) { bestN = c; best = id; }
    return best;
  };

  const consumed = new Set<number>();
  const out: { pts: Point[]; cell: Point | null }[] = [];
  for (const raw of raws) {
    if (!raw.owners.includes(ORGANIC)) {
      out.push({ pts: dropCollinear(raw.owners.some((o) => o >= 0) ? withExact(raw.pts, raw.owners, exacts) : raw.pts), cell: raw.cell });
      continue;
    }
    if (raw.owners.every((o) => o === ORGANIC)) continue; // remplacée par sa boucle lissée (ajoutée plus bas)
    // boucle mixte : les suites d'arêtes de grotte deviennent des portions de boucle lissée
    const { pts: loop, owners } = raw;
    const n = loop.length;
    let start = 0;
    while (owners[start] === owners[(start - 1 + n) % n]) start++;
    const pieces: { from: number; to: number; organic: boolean }[] = [];
    for (let k = 0; k < n; ) {
      const o = owners[(start + k) % n]!;
      let m = k + 1;
      while (m < n && owners[(start + m) % n] === o) m++;
      pieces.push({ from: k, to: m, organic: o === ORGANIC });
      k = m;
    }
    const res: Point[] = [];
    const at = (q: number) => loop[(((start + q) % n) + n) % n]!;
    const unit = (p: Point, q: Point) => {
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
    };
    pieces.forEach((pc, pi) => {
      // le premier sommet d'une portion est déjà posé (raccord) quand la précédente est une grotte
      const prevOrganic = pieces[(pi - 1 + pieces.length) % pieces.length]!.organic;
      const a = at(pc.from), b = at(pc.to);
      if (!pc.organic) {
        const o = owners[(start + pc.from) % n]!;
        const pts = o >= 0 ? exactRun(exacts[o]!, a, b) : Array.from({ length: pc.to - pc.from + 1 }, (_, q) => at(pc.from + q));
        res.push(...pts.slice(prevOrganic ? 1 : 0, -1));
        return;
      }
      const runPts = Array.from({ length: pc.to - pc.from + 1 }, (_, q) => at(pc.from + q));
      const id = vote(runPts);
      if (id < 0) { res.push(...runPts); return; }
      const tr = tracks[id]!;
      const A = attach(tr, a, unit(at(pc.from - 1), a));
      const B = attach(tr, b, unit(b, at(pc.to + 1)));
      let sb = B.s;
      if (sb <= A.s + EPS) sb += tr.perimeter;
      consumed.add(id); // jamais dessinée aussi à part : pas de mur en double
      // raccord douteux (portion lissée bien plus longue que la suite de cases) : on garde les cases
      if (sb - A.s > 1.5 * (pc.to - pc.from) + 3) { res.push(...runPts); return; }
      res.push(A.p);
      for (let lap = 0; lap < 2; lap++) {
        for (let v = 0; v < tr.pts.length; v++) {
          const s = tr.at[v]! + lap * tr.perimeter;
          if (s > A.s + 0.05 && s < sb - 0.05) res.push(tr.pts[v]!);
        }
      }
      res.push(B.p);
    });
    out.push({ pts: dropCollinear(dedupe(res)), cell: raw.cell });
  }
  tracks.forEach((tr, id) => { if (!consumed.has(id)) out.push({ pts: [...tr.pts], cell: null }); });

  // composantes 4-connexes des cases de sol : celles qui contiennent une grotte remplissent leurs boucles
  const comp = new Map<string, number>();
  let nComp = 0;
  for (const c of floorCells) {
    const k0 = pointKey(c);
    if (comp.has(k0)) continue;
    const queue = [c];
    comp.set(k0, nComp);
    for (let h = 0; h < queue.length; h++) {
      const p = queue[h]!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const x = p.x + dx, y = p.y + dy, k = `${x},${y}`;
        if (isFloor(x, y) && !comp.has(k)) { comp.set(k, nComp); queue.push({ x, y }); }
      }
    }
    nComp++;
  }
  const withCave = new Set<number>();
  for (const k of organic) { const c = comp.get(k); if (c !== undefined) withCave.add(c); }
  let floorD = '';
  for (const o of out) {
    if (o.pts.length < 3) continue;
    if (o.cell && !withCave.has(comp.get(pointKey(o.cell)) ?? -1)) continue;
    floorD += `M${o.pts.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}Z`;
  }
  return { contours: out.map((o) => o.pts).filter((p) => p.length >= 3), floorD };
}

function dedupe(pts: readonly Point[]): Point[] {
  const res: Point[] = [];
  for (const p of pts) {
    const last = res[res.length - 1];
    if (!last || Math.abs(last.x - p.x) > EPS || Math.abs(last.y - p.y) > EPS) res.push(p);
  }
  while (res.length > 1 && Math.abs(res[0]!.x - res[res.length - 1]!.x) < EPS && Math.abs(res[0]!.y - res[res.length - 1]!.y) < EPS) res.pop();
  return res;
}

/** Suite d'arêtes d'une salle à forme, de `a` à `b` : a, sommets du contour exact entre leurs projections, b. */
function exactRun(ex: Exact, a: Point, b: Point): Point[] {
  const res: Point[] = [a];
  const sa = ex.project(a.x, a.y);
  let sb = ex.project(b.x, b.y);
  if (sb <= sa + EPS) sb += ex.perimeter;
  // sommets du contour strictement entre les deux projections (marge : pas de pli contre un coin de porte)
  const margin = Math.min(ARC_STEP * 0.4, (sb - sa) / 4);
  for (let lap = 0; lap < 2; lap++) {
    for (let v = 0; v < ex.pts.length; v++) {
      const s = ex.at[v]! + lap * ex.perimeter;
      if (s > sa + margin && s < sb - margin) {
        const [x, y] = ex.pts[v]!;
        res.push({ x, y });
      }
    }
  }
  res.push(b);
  return res;
}
