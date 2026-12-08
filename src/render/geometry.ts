import { pointKey, type Point, type Rect } from '../core/geometry';
import type { Level } from '../core/model';
import { shapeCells } from '../core/shapes';

export interface RenderGeometry {
  isFloor(x: number, y: number): boolean;
  isRoomCell(x: number, y: number): boolean;
  /** Cases de sol, triées (y puis x). */
  floorCells: readonly Point[];
  /** Boucles fermées, sommets d'angle uniquement, sens horaire à l'écran, ordre déterministe. */
  contours: readonly Point[][];
  /** Boîte englobante du sol + 3 cases. */
  frame: Rect;
  /** Distance de Chebyshev au sol le plus proche (0 sur le sol), plafonnée à 9. */
  dist(x: number, y: number): number;
  /** Taille de la poche fermée (4-connexe, dist ≥ 3) contenant la case ; null sinon. */
  closedPocketSize(x: number, y: number): number | null;
}

const MARGIN = 3;
const DIST_CAP = 9;
const POCKET_DIST = 3;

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
  for (const r of level.rooms) for (const p of shapeCells(r.shape)) add(p, true);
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
      isFloor, isRoomCell, floorCells, contours: [],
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

  return { isFloor, isRoomCell, floorCells, contours: buildContours(floorCells, isFloor), frame, dist, closedPocketSize };
}

type Edge = { to: Point; used: boolean };

/** Arêtes orientées autour de chaque case de sol (sol à droite, sens horaire à l'écran), chaînées en boucles. */
function buildContours(floorCells: readonly Point[], isFloor: (x: number, y: number) => boolean): Point[][] {
  const out = new Map<string, Edge[]>();
  const addEdge = (ax: number, ay: number, bx: number, by: number) => {
    const k = `${ax},${ay}`;
    const list = out.get(k);
    const e = { to: { x: bx, y: by }, used: false };
    if (list) list.push(e); else out.set(k, [e]);
  };
  for (const { x, y } of floorCells) {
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
      let prev = s;
      let edge = first;
      for (;;) {
        edge.used = true;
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
      contours.push(loop.filter((p, i) => {
        const a = loop[(i - 1 + loop.length) % loop.length]!, b = loop[(i + 1) % loop.length]!;
        return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) !== 0;
      }));
    }
  }
  return contours;
}
