export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Side = 'n' | 's' | 'e' | 'w';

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
