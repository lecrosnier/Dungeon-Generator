import { expect, test } from 'vitest';
import { shapeBounds, shapeCells, shapeDoorSlots, shapeLabelCell, shapeOutline } from '../src/core/shapes';

test('rect : cases, emplacements hors coins, cartouche au centre', () => {
  const s = { kind: 'rect', rect: { x: 2, y: 3, w: 4, h: 3 } } as const;
  expect(shapeCells(s)).toHaveLength(12);
  expect(shapeDoorSlots(s)).toHaveLength(2 * 4 + 2 * 3);
  expect(shapeDoorSlots(s).every((d) => !shapeCells(s).some((c) => c.x === d.at.x && c.y === d.at.y))).toBe(true);
  expect(shapeLabelCell(s)).toEqual({ x: 4, y: 4 });
  expect(shapeOutline(s)).toEqual({ kind: 'poly', points: [[2, 3], [6, 3], [6, 6], [2, 6]] });
});

test('rect : cases triées (y puis x), englobant = rectangle', () => {
  const s = { kind: 'rect', rect: { x: 2, y: 3, w: 2, h: 2 } } as const;
  expect(shapeCells(s)).toEqual([{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }]);
  expect(shapeBounds(s)).toEqual({ x: 2, y: 3, w: 2, h: 2 });
});

test('rect : emplacements dans l’ordre n, e, s, w puis position, cases de mur adjacentes', () => {
  const s = { kind: 'rect', rect: { x: 2, y: 3, w: 2, h: 2 } } as const;
  expect(shapeDoorSlots(s)).toEqual([
    { at: { x: 2, y: 2 }, side: 'n' },
    { at: { x: 3, y: 2 }, side: 'n' },
    { at: { x: 4, y: 3 }, side: 'e' },
    { at: { x: 4, y: 4 }, side: 'e' },
    { at: { x: 2, y: 5 }, side: 's' },
    { at: { x: 3, y: 5 }, side: 's' },
    { at: { x: 1, y: 3 }, side: 'w' },
    { at: { x: 1, y: 4 }, side: 'w' },
  ]);
});

test('rect : cartouche sur la case du centre (côtés pairs et impairs)', () => {
  expect(shapeLabelCell({ kind: 'rect', rect: { x: 0, y: 0, w: 3, h: 3 } })).toEqual({ x: 1, y: 1 });
  expect(shapeLabelCell({ kind: 'rect', rect: { x: 10, y: 5, w: 8, h: 5 } })).toEqual({ x: 14, y: 7 });
});

test('formes non encore implémentées : erreur explicite', () => {
  expect(() => shapeCells({ kind: 'round', rect: { x: 0, y: 0, w: 5, h: 5 } })).toThrow('forme non implémentée');
});
