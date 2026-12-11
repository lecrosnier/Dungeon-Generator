import { pointKey, type Point } from '../../core/geometry';
import type { Rng } from '../../core/rng';
import { N4 } from '../constants';

/** Écart latéral maximal ajouté à chaque point de la ligne brisée (en cases), et pas entre deux points. */
const WIGGLE = 1.3;
const STEP = 1.6;

/**
 * Boyau sinueux (3b §5.1) de `from` à `to` (cases comprises) : ligne brisée dont les points intermédiaires
 * s'écartent au hasard de la droite (écart lissé), parcourue en cases 4-connexes. Largeur 2 : les cases du
 * chemin sont doublées d'un même côté de l'axe principal, sauf là où le doublement rendrait une case
 * « intérieure » (ses quatre côtés dans le boyau) : un boyau en biais reste un escalier simple.
 * Null si une case du chemin est bloquée (les cases de doublement bloquées sont seulement omises).
 */
export function tunnelCells(rng: Rng, from: Point, to: Point, width: 1 | 2, blocked: (p: Point) => boolean): Point[] | null {
  const ax = from.x + 0.5, ay = from.y + 0.5, bx = to.x + 0.5, by = to.y + 0.5;
  const len = Math.hypot(bx - ax, by - ay);
  const n = Math.max(2, Math.round(len / STEP));
  const nx = len > 0 ? -(by - ay) / len : 0, ny = len > 0 ? (bx - ax) / len : 0;
  const wiggle = Math.min(WIGGLE, len / 4);
  const marks: Point[] = [];
  let off = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    off = i === 0 || i === n ? 0 : off * 0.5 + (2 * rng.next() - 1) * wiggle;
    marks.push({ x: ax + (bx - ax) * t + nx * off, y: ay + (by - ay) * t + ny * off });
  }
  const path: Point[] = [{ ...from }];
  for (let i = 1; i < marks.length; i++) {
    const a = marks[i - 1] as Point, b = marks[i] as Point;
    const target = i === marks.length - 1 ? to : { x: Math.floor(b.x), y: Math.floor(b.y) };
    walk(path, a, b, target);
  }
  const cells = withoutLoops(path);
  if (cells.some(blocked)) return null;
  const set = new Set(cells.map(pointKey));
  const added = new Map<string, Point>();
  const all = new Map(cells.map((c) => [pointKey(c), c]));
  if (width === 2) {
    const side = rng.chance(0.5) ? 1 : -1;
    const o = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? { x: 0, y: side } : { x: side, y: 0 };
    for (const c of cells) {
      const q = { x: c.x + o.x, y: c.y + o.y };
      const k = pointKey(q);
      if (set.has(k) || added.has(k) || blocked(q)) continue;
      added.set(k, q);
      all.set(k, q);
      set.add(k);
    }
    // Retire les doublements qui rendent une case intérieure (jusqu'à ce qu'il n'y en ait plus).
    for (let changed = true; changed; ) {
      changed = false;
      for (const k of [...set]) {
        const c = all.get(k) as Point;
        if (!N4.every((d) => set.has(pointKey({ x: c.x + d.x, y: c.y + d.y })))) continue;
        const victim = [c, ...N4.map((d) => ({ x: c.x + d.x, y: c.y + d.y }))].find((p) => added.has(pointKey(p)));
        if (!victim) return null;
        added.delete(pointKey(victim));
        set.delete(pointKey(victim));
        changed = true;
      }
    }
  } else if (cells.some((c) => N4.every((d) => set.has(pointKey({ x: c.x + d.x, y: c.y + d.y }))))) {
    return null;
  }
  // Ordre du chemin, chaque case de doublement juste après sa case.
  const out: Point[] = [];
  for (const c of cells) {
    out.push(c);
    for (const d of N4) {
      const q = added.get(pointKey({ x: c.x + d.x, y: c.y + d.y }));
      if (q && !out.some((p) => p.x === q.x && p.y === q.y)) out.push(q);
    }
  }
  return out;
}

/** Distance du centre de la case `c` à la droite (a, b). */
function lineDistance(c: Point, a: Point, b: Point): number {
  const vx = b.x - a.x, vy = b.y - a.y;
  const l = Math.hypot(vx, vy) || 1;
  return Math.abs((c.x + 0.5 - a.x) * vy - (c.y + 0.5 - a.y) * vx) / l;
}

/** Prolonge `path` en cases 4-connexes jusqu'à `target`, au plus près du segment (a, b) (égalité : pas en x). */
function walk(path: Point[], a: Point, b: Point, target: Point): void {
  let c = path[path.length - 1] as Point;
  while (c.x !== target.x || c.y !== target.y) {
    const sx = Math.sign(target.x - c.x), sy = Math.sign(target.y - c.y);
    const hx = { x: c.x + sx, y: c.y }, hy = { x: c.x, y: c.y + sy };
    c = sy === 0 || (sx !== 0 && lineDistance(hx, a, b) <= lineDistance(hy, a, b)) ? hx : hy;
    path.push(c);
  }
}

/** Retire les boucles d'un chemin : une case revisitée ramène le chemin à sa première visite. */
function withoutLoops(path: readonly Point[]): Point[] {
  const out: Point[] = [];
  const index = new Map<string, number>();
  for (const p of path) {
    const k = pointKey(p);
    const i = index.get(k);
    if (i !== undefined) {
      for (const q of out.splice(i + 1)) index.delete(pointKey(q));
      continue;
    }
    index.set(k, out.length);
    out.push(p);
  }
  return out;
}
