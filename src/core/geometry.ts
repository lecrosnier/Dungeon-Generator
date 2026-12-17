export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Side = 'n' | 's' | 'e' | 'w';

/** Côté opposé. */
export const OPPOSITE_SIDE: Readonly<Record<Side, Side>> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** Cases d'un rectangle, ligne par ligne (y puis x). */
export function rectCells(r: Rect): Point[] {
  const cells: Point[] = [];
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) cells.push({ x, y });
  }
  return cells;
}

export function pointKey(p: Point): string {
  return `${p.x},${p.y}`;
}

/** Deux rectangles ont au moins une case commune. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** `a` est entièrement dans `b`. */
export function rectInside(a: Rect, b: Rect): boolean {
  return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
}

export function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}
