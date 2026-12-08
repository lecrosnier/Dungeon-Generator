import { expect, test } from 'vitest';
import { buildGeometry } from '../src/render/geometry';
import { generate } from '../src/gen/generate';
import { normalizeParams } from '../src/core/params';
import { levelOf } from './helpers';

test('une salle seule : un contour de 4 sommets, cadre = salle + 3', () => {
  const g = buildGeometry(levelOf([{ x: 5, y: 5, w: 4, h: 3 }], [], []));
  expect(g.contours).toHaveLength(1);
  expect(g.contours[0]).toHaveLength(4);
  expect(g.frame).toEqual({ x: 2, y: 2, w: 10, h: 9 });
  expect(g.floorCells).toHaveLength(12);
  expect(g.isRoomCell(5, 5)).toBe(true);
});

test('contour horaire à l’écran', () => {
  const g = buildGeometry(levelOf([{ x: 0, y: 0, w: 2, h: 2 }], [], []));
  expect(g.contours[0]).toEqual([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]);
});

test('deux salles reliées par une porte : un seul contour', () => {
  const g = buildGeometry(levelOf([{ x: 1, y: 1, w: 3, h: 3 }, { x: 5, y: 1, w: 3, h: 3 }], [], [{ x: 4, y: 2 }]));
  expect(g.contours).toHaveLength(1);
  expect(g.isFloor(4, 2)).toBe(true);
  expect(g.isRoomCell(4, 2)).toBe(false);
});

test('floorCells triés y puis x', () => {
  const g = buildGeometry(levelOf([{ x: 3, y: 3, w: 2, h: 1 }], [[{ x: 0, y: 5 }, { x: 1, y: 5 }]], []));
  expect(g.floorCells.map((p) => [p.x, p.y])).toEqual([[3, 3], [4, 3], [0, 5], [1, 5]]);
});

test('dist', () => {
  const g = buildGeometry(levelOf([{ x: 10, y: 10, w: 2, h: 2 }], [], []));
  expect(g.dist(10, 10)).toBe(0);
  expect(g.dist(9, 10)).toBe(1);
  expect(g.dist(9, 9)).toBe(1);
  expect(g.dist(8, 8)).toBe(2);
  expect(g.dist(7, 10)).toBe(3);
  expect(g.dist(-50, -50)).toBe(9);
});

const ring = levelOf(
  [{ x: 0, y: 0, w: 9, h: 1 }, { x: 0, y: 8, w: 9, h: 1 }, { x: 0, y: 1, w: 1, h: 7 }, { x: 8, y: 1, w: 1, h: 7 }],
  [],
  [],
);

test('poches : petite poche fermée mesurée, extérieur null', () => {
  const g = buildGeometry(ring);
  expect(g.dist(4, 4)).toBe(4);
  expect(g.closedPocketSize(4, 4)).toBe(9);
  expect(g.closedPocketSize(3, 3)).toBe(9);
  expect(g.closedPocketSize(2, 2)).toBeNull(); // dist 2
  expect(g.closedPocketSize(0, 0)).toBeNull(); // sol
  expect(g.closedPocketSize(-3, -3)).toBeNull(); // coin du frame
  expect(g.closedPocketSize(-100, 4)).toBeNull();
});

test('floorFilter : seules les cases filtrées sont du sol', () => {
  const lvl = levelOf([{ x: 0, y: 0, w: 2, h: 2 }], [[{ x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 }]], []);
  const keep = new Set(['0,0', '1,0', '0,1', '1,1', '2,0']);
  const g = buildGeometry(lvl, keep);
  expect(g.isFloor(3, 0)).toBe(false);
  expect(g.isFloor(2, 0)).toBe(true);
  expect(g.isRoomCell(2, 0)).toBe(false);
  expect(g.floorCells).toHaveLength(5);
  expect(g.contours).toHaveLength(1);
  expect(g.contours[0]).toHaveLength(6);
  expect(g.frame).toEqual({ x: -3, y: -3, w: 9, h: 8 });
  const f2 = buildGeometry(lvl, new Set(['0,0']));
  expect(f2.isRoomCell(1, 1)).toBe(false);
  expect(f2.isRoomCell(0, 0)).toBe(true);
});

test('déterministe : deux appels ⇒ contours identiques', () => {
  const level = generate(normalizeParams({ seed: 'g', roomCount: 20 })).levels[0]!;
  const a = buildGeometry(level);
  const b = buildGeometry(level);
  expect(a.contours).toEqual(b.contours);
  expect(a.floorCells).toEqual(b.floorCells);
  expect(a.contours.length).toBeGreaterThan(0);
});

test('60 salles : construction rapide', () => {
  const level = generate(normalizeParams({ seed: 'perf', roomCount: 60 })).levels[0]!;
  const t = performance.now();
  const g = buildGeometry(level);
  for (let y = g.frame.y; y < g.frame.y + g.frame.h; y++)
    for (let x = g.frame.x; x < g.frame.x + g.frame.w; x++) { g.dist(x, y); g.closedPocketSize(x, y); }
  const ms = performance.now() - t;
  console.log(`buildGeometry 60 salles : ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(500);
});

test('cases en diagonale : deux boucles de 4 sommets', () => {
  const g = buildGeometry(levelOf([{ x: 0, y: 0, w: 1, h: 1 }, { x: 1, y: 1, w: 1, h: 1 }], [], []));
  expect(g.contours.map((c) => c.length)).toEqual([4, 4]);
});
