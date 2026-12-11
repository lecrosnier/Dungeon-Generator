import { pointKey, type Point, type Rect } from '../core/geometry';
import type { Level } from '../core/model';
import { shapeCells, shapeOutline } from '../core/shapes';
import { f } from './fmt';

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
  /** Boîte englobante du sol + 3 cases. */
  frame: Rect;
  /**
   * Distance de Chebyshev au sol le plus proche, plafonnée à 9 : 0 sur les cases de sol pleines, 1 sur les
   * cases partielles (sol, mais dessinées en roche autour du contour exact) ; la distance des autres cases
   * est calculée depuis toutes les cases de sol, partielles comprises.
   */
  dist(x: number, y: number): number;
  /** Taille de la poche fermée (4-connexe, dist ≥ 3) contenant la case ; null sinon. */
  closedPocketSize(x: number, y: number): number | null;
}

const MARGIN = 3;
const DIST_CAP = 9;
const POCKET_DIST = 3;
const BLEED = 0.03;
/** Pas d'échantillonnage des arcs (en cases). */
const ARC_STEP = 0.25;
const EPS = 1e-9;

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

export function buildGeometry(level: Level, floorFilter?: ReadonlySet<string>): RenderGeometry {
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

  const partialCells = floorCells.filter((p) => partial.has(pointKey(p)));
  const floorD = floorPathD(floorCells.filter((p) => !partial.has(pointKey(p))))
    + exacts.map((ex) => `M${ex.pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`).join('');

  if (floorCells.length === 0) {
    return {
      isFloor, isRoomCell, floorCells, contours: [], partialCells, floorD,
      frame: { x: 0, y: 0, w: 0, h: 0 },
      dist: () => DIST_CAP,
      closedPocketSize: () => null,
    };
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of floorCells) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const frame: Rect = { x: minX - MARGIN, y: minY - MARGIN, w: maxX - minX + 1 + 2 * MARGIN, h: maxY - minY + 1 + 2 * MARGIN };
  const { w, h } = frame;
  const idx = (x: number, y: number) => (y - frame.y) * w + (x - frame.x);
  const inFrame = (x: number, y: number) => x >= frame.x && y >= frame.y && x < frame.x + w && y < frame.y + h;

  // Distance de Chebyshev : deux passes (avant / arrière) avec voisinage 8-connexe.
  const distArr = new Uint8Array(w * h).fill(DIST_CAP);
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

  const ownerOf = (x: number, y: number) => owner.get(`${x},${y}`) ?? -1;
  const contours = buildContours(floorCells, isFloor, ownerOf, exacts);
  return { isFloor, isRoomCell, floorCells, contours, partialCells, floorD, frame, dist, closedPocketSize };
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

/** Arêtes orientées autour de chaque case de sol (sol à droite, sens horaire à l'écran), chaînées en boucles. */
function buildContours(
  floorCells: readonly Point[], isFloor: (x: number, y: number) => boolean,
  ownerOf: (x: number, y: number) => number, exacts: readonly Exact[],
): Point[][] {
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

  const contours: Point[][] = [];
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
      const pts = owners.some((o) => o >= 0) ? withExact(loop, owners, exacts) : loop;
      contours.push(pts.filter((p, i) => {
        const a = pts[(i - 1 + pts.length) % pts.length]!, b = pts[(i + 1) % pts.length]!;
        return Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > EPS;
      }));
    }
  }
  return contours;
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
      const ex = exacts[o]!;
      const a = loop[i]!, b = loop[(start + m) % n]!;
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
    } else {
      for (let q = k + 1; q < m; q++) res.push(loop[(start + q) % n]!);
    }
    k = m;
  }
  return res;
}
