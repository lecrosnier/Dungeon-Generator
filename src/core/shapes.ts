import { rectCells, type Point, type Rect, type Side } from './geometry';
import type { RoomShape } from './model';
import type { Rng } from './rng';

/** Emplacement de porte : case de mur 4-adjacente à la salle, et côté sortant. */
export interface DoorSlot {
  at: Point;
  side: Side;
}

/** Contour exact d'une forme, en cases : polygone (sens horaire à l'écran) ou cercle. */
export type ShapeOutline =
  | { kind: 'poly'; points: readonly (readonly [number, number])[] }
  | { kind: 'circle'; cx: number; cy: number; r: number };

/** Cases de la salle, triées (y puis x). */
export function shapeCells(s: RoomShape): Point[] {
  switch (s.kind) {
    case 'rect': return rectCells(s.rect);
    default: return rectCells(s.rect).filter((c) => inShape(s, c.x, c.y));
  }
}

/** Appartenance d'une case à la forme (la case doit être dans le rectangle englobant, sinon faux). */
function inShape(s: RoomShape, cx: number, cy: number): boolean {
  const { x, y, w, h } = s.rect;
  if (cx < x || cy < y || cx >= x + w || cy >= y + h) return false;
  switch (s.kind) {
    case 'rect': return true;
    case 'round': {
      const r = w / 2;
      const dx = cx + 0.5 - (x + r);
      const dy = cy + 0.5 - (y + r);
      return dx * dx + dy * dy <= r * r;
    }
    case 'octagon': {
      const i = cx - x, j = cy - y, k = s.cut;
      return i + j >= k && (w - 1 - i) + j >= k && i + (h - 1 - j) >= k && (w - 1 - i) + (h - 1 - j) >= k;
    }
    case 'ell': {
      const n = s.notch;
      return !(cx >= n.x && cx < n.x + n.w && cy >= n.y && cy < n.y + n.h);
    }
    case 'cross': {
      const i = cx - x, j = cy - y, n = s.notch;
      return !((i < n.w || i >= w - n.w) && (j < n.h || j >= h - n.h));
    }
  }
}

/** Côtés droits des bras d'une forme à angles droits : toute case de mur voisine de la salle dont les voisines le long du mur sont vides. */
function orthogonalSlots(s: RoomShape): DoorSlot[] {
  const vec = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] } as const;
  const seen = new Set<string>();
  const slots: DoorSlot[] = [];
  for (const c of shapeCells(s)) {
    for (const side of ['n', 'e', 's', 'w'] as const) {
      const [dx, dy] = vec[side];
      const ax = c.x + dx, ay = c.y + dy;
      if (inShape(s, ax, ay)) continue;
      // voisins le long du mur (perpendiculaires à la sortie) : jamais dans la salle
      const [lx, ly] = dx === 0 ? [1, 0] : [0, 1];
      if (inShape(s, ax + lx, ay + ly) || inShape(s, ax - lx, ay - ly)) continue;
      const key = `${side}:${ax},${ay}`;
      if (seen.has(key)) continue;
      seen.add(key);
      slots.push({ at: { x: ax, y: ay }, side });
    }
  }
  const order = { n: 0, e: 1, s: 2, w: 3 } as const;
  const pos = (d: DoorSlot): number => (d.side === 'n' || d.side === 's' ? d.at.x : d.at.y);
  return slots.sort((p, q) => order[p.side] - order[q.side] || pos(p) - pos(q));
}

/** Emplacements de porte, côtés dans l'ordre n, e, s, w, puis position croissante le long du côté. */
export function shapeDoorSlots(s: RoomShape): DoorSlot[] {
  switch (s.kind) {
    case 'rect': {
      const { x, y, w, h } = s.rect;
      const slots: DoorSlot[] = [];
      for (let i = x; i < x + w; i++) slots.push({ at: { x: i, y: y - 1 }, side: 'n' });
      for (let j = y; j < y + h; j++) slots.push({ at: { x: x + w, y: j }, side: 'e' });
      for (let i = x; i < x + w; i++) slots.push({ at: { x: i, y: y + h }, side: 's' });
      for (let j = y; j < y + h; j++) slots.push({ at: { x: x - 1, y: j }, side: 'w' });
      return slots;
    }
    case 'round': {
      const { x, y, w, h } = s.rect;
      const mx = x + (w - 1) / 2, my = y + (h - 1) / 2;
      return [
        { at: { x: mx, y: y - 1 }, side: 'n' },
        { at: { x: x + w, y: my }, side: 'e' },
        { at: { x: mx, y: y + h }, side: 's' },
        { at: { x: x - 1, y: my }, side: 'w' },
      ];
    }
    case 'octagon': {
      // Côtés droits : de `cut` à `côté - cut - 1` ; les cases contre les pans sont exclues.
      const { x, y, w, h } = s.rect;
      const k = s.cut;
      const slots: DoorSlot[] = [];
      for (let i = x + k; i < x + w - k; i++) slots.push({ at: { x: i, y: y - 1 }, side: 'n' });
      for (let j = y + k; j < y + h - k; j++) slots.push({ at: { x: x + w, y: j }, side: 'e' });
      for (let i = x + k; i < x + w - k; i++) slots.push({ at: { x: i, y: y + h }, side: 's' });
      for (let j = y + k; j < y + h - k; j++) slots.push({ at: { x: x - 1, y: j }, side: 'w' });
      return slots;
    }
    case 'ell':
    case 'cross': return orthogonalSlots(s);
  }
}

/**
 * Case du cartouche : case du centre du rectangle englobant (x + ⌊w/2⌋, y + ⌊h/2⌋), celle qui contient
 * le centre géométrique, si elle est dans la forme ; sinon la case de la salle la plus proche
 * (égalité : plus petit y puis x).
 */
export function shapeLabelCell(s: RoomShape): Point {
  const { x, y, w, h } = s.rect;
  const center = { x: x + Math.floor(w / 2), y: y + Math.floor(h / 2) };
  switch (s.kind) {
    case 'rect': return center;
    default: {
      if (inShape(s, center.x, center.y)) return center;
      let best = center, bestD = Infinity;
      for (const c of shapeCells(s)) {
        const d = (c.x - center.x) ** 2 + (c.y - center.y) ** 2;
        if (d < bestD) { bestD = d; best = c; } // cases triées (y puis x) : égalité → plus petit y puis x
      }
      return best;
    }
  }
}

export function shapeOutline(s: RoomShape): ShapeOutline {
  switch (s.kind) {
    case 'rect': {
      const { x, y, w, h } = s.rect;
      return { kind: 'poly', points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] };
    }
    case 'round': return { kind: 'circle', cx: s.rect.x + s.rect.w / 2, cy: s.rect.y + s.rect.h / 2, r: s.rect.w / 2 };
    case 'octagon': {
      // Diagonale x+y = cut+1 : par les coins extérieurs des marches retirées ; la moitié des cases
      // de la salle en i+j = cut est dessinée comme de la roche. Si les diagonales se croisent
      // (carré de 5), le pan se réduit à un sommet.
      const { x, y, w, h } = s.rect;
      const a = s.cut + 1, b = w - a, t = a - w / 2;
      const top: [number, number][] = a < b ? [[x + a, y], [x + b, y]] : [[x + w / 2, y + t]];
      const right: [number, number][] = a < b ? [[x + w, y + a], [x + w, y + b]] : [[x + w - t, y + h / 2]];
      const bottom: [number, number][] = a < b ? [[x + b, y + h], [x + a, y + h]] : [[x + w / 2, y + h - t]];
      const left: [number, number][] = a < b ? [[x, y + b], [x, y + a]] : [[x + t, y + h / 2]];
      return { kind: 'poly', points: [...top, ...right, ...bottom, ...left] };
    }
    case 'ell': {
      const { x, y, w, h } = s.rect;
      const n = s.notch;
      const ex = n.x + n.w, ey = n.y + n.h;
      const left = n.x === x, top = n.y === y;
      if (top && left) return { kind: 'poly', points: [[ex, y], [x + w, y], [x + w, y + h], [x, y + h], [x, ey], [ex, ey]] };
      if (top) return { kind: 'poly', points: [[x, y], [n.x, y], [n.x, ey], [x + w, ey], [x + w, y + h], [x, y + h]] };
      if (left) return { kind: 'poly', points: [[x, y], [x + w, y], [x + w, y + h], [ex, y + h], [ex, n.y], [x, n.y]] };
      return { kind: 'poly', points: [[x, y], [x + w, y], [x + w, n.y], [n.x, n.y], [n.x, y + h], [x, y + h]] };
    }
    case 'cross': {
      const { x, y, w, h } = s.rect;
      const a = s.notch.w, b = s.notch.h;
      return { kind: 'poly', points: [
        [x + a, y], [x + w - a, y], [x + w - a, y + b], [x + w, y + b], [x + w, y + h - b], [x + w - a, y + h - b],
        [x + w - a, y + h], [x + a, y + h], [x + a, y + h - b], [x, y + h - b], [x, y + b], [x + a, y + b],
      ] };
    }
  }
}

/** Rectangle englobant de la forme. */
export function shapeBounds(s: RoomShape): Rect {
  return s.rect;
}

/** Décale une forme (englobant et encoche). */
export function translateShape(s: RoomShape, dx: number, dy: number): RoomShape {
  const rect = { ...s.rect, x: s.rect.x + dx, y: s.rect.y + dy };
  switch (s.kind) {
    case 'ell': return { ...s, rect, notch: { ...s.notch, x: s.notch.x + dx, y: s.notch.y + dy } };
    case 'cross': return { ...s, rect, notch: { ...s.notch } };
    default: return { ...s, rect };
  }
}

/**
 * Forme tirée au hasard, positionnée en (0,0), côtés bornés par `maxSize` quand c'est possible
 * (sinon la plus petite taille valide du genre : ronde 5, octogone 5, L 5, croix 5, rectangle 3).
 * Nombre de tirages fixe par genre : rect 2, round 1, octagon 1, ell 5, cross 4.
 * `rect` n'est pas utilisé par le placement des rectangles (qui garde son propre code).
 */
export function makeShape(kind: RoomShape['kind'], rng: Rng, maxSize: number): RoomShape {
  const side = (lo: number, hi: number): number => rng.int(lo, Math.max(lo, Math.min(hi, maxSize)));
  switch (kind) {
    case 'rect': return { kind, rect: { x: 0, y: 0, w: side(3, 8), h: side(3, 8) } };
    case 'round': {
      const sizes = [5, 7, 9].filter((d) => d <= maxSize);
      if (sizes.length === 0) sizes.push(5);
      const d = sizes[rng.int(0, sizes.length - 1)] ?? 5;
      return { kind, rect: { x: 0, y: 0, w: d, h: d } };
    }
    case 'octagon': {
      const n = side(5, 9);
      return { kind, rect: { x: 0, y: 0, w: n, h: n }, cut: Math.round(n / 3) };
    }
    case 'ell': {
      const w = side(5, 8), h = side(5, 8);
      const nw = rng.int(2, w - 2), nh = rng.int(2, h - 2); // bras ≥ 2
      const corner = rng.int(0, 3);
      const nx = corner % 2 === 0 ? 0 : w - nw;
      const ny = corner < 2 ? 0 : h - nh;
      return { kind, rect: { x: 0, y: 0, w, h }, notch: { x: nx, y: ny, w: nw, h: nh } };
    }
    case 'cross': {
      const w = side(5, 9), h = side(5, 9);
      const nw = rng.int(1, Math.floor((w - 3) / 2)), nh = rng.int(1, Math.floor((h - 3) / 2)); // bras ≥ 3
      return { kind, rect: { x: 0, y: 0, w, h }, notch: { w: nw, h: nh } };
    }
  }
}
