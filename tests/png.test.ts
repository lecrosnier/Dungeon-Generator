import { expect, test } from 'vitest';
import { normalizeParams } from '../src/core/params';
import { CanvasTooLargeError, checkPngSize, pngSize } from '../src/export/png';
import { generate } from '../src/gen/generate';
import { buildGeometry } from '../src/render/geometry';

test('pngSize', () => {
  expect(pngSize({ x: 0, y: 0, w: 30, h: 20 }, 100)).toEqual({ width: 3000, height: 2000 });
});
test('60 salles à 300 px/case : trop grand', () => {
  const lvl = generate(normalizeParams({ seed: 'big', roomCount: 60 })).levels[0]!;
  expect(() => checkPngSize(pngSize(buildGeometry(lvl).frame, 300))).toThrow(CanvasTooLargeError);
});
test('taille raisonnable acceptée', () => {
  expect(() => checkPngSize({ width: 4000, height: 4000 })).not.toThrow();
});
test('côté trop long ou image vide : refusé', () => {
  expect(() => checkPngSize({ width: 16385, height: 10 })).toThrow(CanvasTooLargeError);
  expect(() => checkPngSize({ width: 0, height: 10 })).toThrow(CanvasTooLargeError);
});
