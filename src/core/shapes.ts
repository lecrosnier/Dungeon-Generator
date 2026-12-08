import { rectCells, type Point, type Rect, type Side } from './geometry';
import type { RoomShape } from './model';

/** Emplacement de porte : case de mur 4-adjacente à la salle, et côté sortant. */
export interface DoorSlot {
  at: Point;
  side: Side;
}

/** Contour exact d'une forme, en cases : polygone (sens horaire à l'écran) ou cercle. */
export type ShapeOutline =
  | { kind: 'poly'; points: readonly (readonly [number, number])[] }
  | { kind: 'circle'; cx: number; cy: number; r: number };

function notImplemented(): never {
  throw new Error('forme non implémentée');
}

/** Cases de la salle, triées (y puis x). */
export function shapeCells(s: RoomShape): Point[] {
  switch (s.kind) {
    case 'rect': return rectCells(s.rect);
    default: return notImplemented();
  }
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
    default: return notImplemented();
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
    default: return notImplemented();
  }
}

export function shapeOutline(s: RoomShape): ShapeOutline {
  switch (s.kind) {
    case 'rect': {
      const { x, y, w, h } = s.rect;
      return { kind: 'poly', points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] };
    }
    default: return notImplemented();
  }
}

/** Rectangle englobant de la forme. */
export function shapeBounds(s: RoomShape): Rect {
  return s.rect;
}
