import type { Point } from '../../core/geometry';
import type { RoomShape } from '../../core/model';
import type { Rng } from '../../core/rng';
import { caveShape } from '../../core/shapes';
import { N4 } from '../constants';

/** Rayon d'une grotte ordinaire, en cases (3b §5.1). */
export const CAVE_RADIUS = [2.5, 5.5] as const;
/** Allongement de l'ellipse de base (rapport des axes). */
const ELLIPSE = [0.8, 1.25] as const;
/** Harmoniques du bord : (ordre, amplitude relative au rayon). */
const HARMONICS: readonly (readonly [number, number])[] = [[2, 0.14], [3, 0.11], [5, 0.06], [9, 0.035]];

const between = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * rng.next();

/**
 * Grotte (3b §5.1) : ellipse déformée centrée en (cx, cy) (coordonnées continues, en cases), de rayon moyen
 * `radius`, d'allongement 0,8–1,25 et d'orientation tirés, bord bruité par quelques harmoniques. Rasterisée
 * en cases (case gardée si son centre est dans la forme) ; seule la plus grande composante 4-connexe est
 * gardée et ses trous sont comblés. Six tirages sur `rng`.
 */
export function caveBlob(rng: Rng, cx: number, cy: number, radius: number): RoomShape {
  const phases = HARMONICS.map(() => between(rng, 0, 2 * Math.PI));
  const stretch = between(rng, ELLIPSE[0], ELLIPSE[1]);
  const rot = between(rng, 0, Math.PI);
  const cos = Math.cos(rot), sin = Math.sin(rot);
  // Les axes valent radius·√e et radius/√e : l'aire reste celle du disque de rayon `radius`.
  const sx = Math.sqrt(stretch);
  const inside = (x: number, y: number): boolean => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / sx, v = (-dx * sin + dy * cos) * sx;
    const th = Math.atan2(v, u);
    let k = 1;
    HARMONICS.forEach(([order, amp], i) => (k += amp * Math.sin(order * th + (phases[i] as number))));
    return Math.hypot(u, v) <= radius * k;
  };
  const reach = Math.ceil(radius * 1.5 * Math.max(sx, 1 / sx)) + 1;
  const cells: Point[] = [];
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) {
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      if (inside(x + 0.5, y + 0.5)) cells.push({ x, y });
    }
  }
  return caveShape(fillHoles(largestComponent(cells)));
}

/** Englobant des cases élargi d'une case, et index d'une case dans un tableau couvrant cet englobant. */
function frame(cells: readonly Point[]): { x0: number; y0: number; w: number; h: number; at: (x: number, y: number) => number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of cells) {
    if (c.x < x0) x0 = c.x;
    if (c.y < y0) y0 = c.y;
    if (c.x > x1) x1 = c.x;
    if (c.y > y1) y1 = c.y;
  }
  x0--; y0--;
  const w = x1 - x0 + 2, h = y1 - y0 + 2;
  return { x0, y0, w, h, at: (x, y) => (y - y0) * w + (x - x0) };
}

/** Plus grande composante 4-connexe (égalité : la première trouvée dans l'ordre des cases). */
export function largestComponent(cells: readonly Point[]): Point[] {
  if (cells.length === 0) return [];
  const f = frame(cells);
  // 0 : hors ensemble ; 1 : dans l'ensemble, non visitée ; 2 : visitée.
  const mark = new Uint8Array(f.w * f.h);
  for (const c of cells) mark[f.at(c.x, c.y)] = 1;
  let best: Point[] = [];
  for (const c of cells) {
    if (mark[f.at(c.x, c.y)] !== 1) continue;
    const part = [c];
    mark[f.at(c.x, c.y)] = 2;
    for (let h = 0; h < part.length; h++) {
      const p = part[h] as Point;
      for (const n of N4) {
        const i = f.at(p.x + n.x, p.y + n.y);
        if (mark[i] === 1) {
          mark[i] = 2;
          part.push({ x: p.x + n.x, y: p.y + n.y });
        }
      }
    }
    if (part.length > best.length) best = part;
  }
  return best;
}

/** Ajoute aux cases les cases vides de leur englobant qui ne rejoignent pas le bord (trous). */
export function fillHoles(cells: readonly Point[]): Point[] {
  if (cells.length === 0) return [];
  const f = frame(cells);
  // 0 : vide non atteinte ; 1 : case de l'ensemble ; 2 : vide reliée au bord.
  const mark = new Uint8Array(f.w * f.h);
  for (const c of cells) mark[f.at(c.x, c.y)] = 1;
  const queue: number[] = [0];
  mark[0] = 2;
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h] as number;
    const x = i % f.w, y = (i - x) / f.w;
    for (const n of N4) {
      const nx = x + n.x, ny = y + n.y;
      if (nx < 0 || ny < 0 || nx >= f.w || ny >= f.h) continue;
      const j = ny * f.w + nx;
      if (mark[j] !== 0) continue;
      mark[j] = 2;
      queue.push(j);
    }
  }
  const out = [...cells];
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) if (mark[y * f.w + x] === 0) out.push({ x: x + f.x0, y: y + f.y0 });
  }
  return out;
}
