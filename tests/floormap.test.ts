import { expect, test } from 'vitest';
import { rectCells } from '../src/core/geometry';
import { FloorMap } from '../src/gen/floormap';

const B = { x: 0, y: 0, w: 30, h: 30 };
test('refuse le sol hors de la zone utile (marge d\'une case)', () => {
  expect(new FloorMap(B).canPlace(rectCells({ x: 0, y: 5, w: 3, h: 3 }), [])).toBe(false);
  expect(new FloorMap(B).canPlace(rectCells({ x: 1, y: 1, w: 3, h: 3 }), [])).toBe(true);
  expect(new FloorMap(B).canPlace(rectCells({ x: 27, y: 1, w: 3, h: 3 }), [])).toBe(false);
});
test('exige une case de mur entre deux salles, diagonale comprise', () => {
  const m = new FloorMap(B); m.place(rectCells({ x: 5, y: 5, w: 4, h: 4 }), []);
  expect(m.canPlace(rectCells({ x: 9, y: 5, w: 3, h: 3 }), [])).toBe(false);   // collée
  expect(m.canPlace(rectCells({ x: 9, y: 9, w: 3, h: 3 }), [])).toBe(false);   // diagonale
  expect(m.canPlace(rectCells({ x: 10, y: 5, w: 3, h: 3 }), [])).toBe(true);   // 1 case d'écart
});
test('une porte existante bloque le sol voisin, sauf si elle appartient au placement', () => {
  const m = new FloorMap(B); m.place(rectCells({ x: 5, y: 5, w: 4, h: 4 }), [{ x: 9, y: 6 }]);
  const room = rectCells({ x: 10, y: 5, w: 3, h: 3 });
  expect(m.canPlace(room, [])).toBe(false);
  expect(m.canPlace(room, [{ x: 9, y: 6 }])).toBe(true);
});
test('clone est indépendant', () => {
  const m = new FloorMap(B); const c = m.clone(); c.place([{ x: 3, y: 3 }], []);
  expect(m.isFloor({ x: 3, y: 3 })).toBe(false);
});
test('canPlaceDoor : refuse une porte, du sol ou une case voisine d\'une porte, hors cases reliées', () => {
  const m = new FloorMap(B); m.place(rectCells({ x: 5, y: 5, w: 4, h: 4 }), [{ x: 9, y: 6 }]);
  const linked = (at: { x: number; y: number }) => [{ x: at.x - 1, y: at.y }, { x: at.x + 1, y: at.y }];
  expect(m.canPlaceDoor({ x: 9, y: 6 }, [])).toBe(false);                  // déjà une porte
  expect(m.canPlaceDoor({ x: 8, y: 6 }, [])).toBe(false);                  // du sol
  expect(m.canPlaceDoor({ x: 9, y: 7 }, linked({ x: 9, y: 7 }))).toBe(false); // collée à une porte
  expect(m.canPlaceDoor({ x: 9, y: 5 }, linked({ x: 9, y: 5 }))).toBe(false);
  expect(m.canPlaceDoor({ x: 9, y: 8 }, linked({ x: 9, y: 8 }))).toBe(true);  // une case d'écart
  expect(m.canPlaceDoor({ x: 9, y: 8 }, [])).toBe(false);                  // voisine de sol non reliée
});
