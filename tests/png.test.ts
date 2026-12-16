import { expect, test } from 'vitest';
import { normalizeParams } from '../src/core/params';
import { CanvasTooLargeError, checkPngSize, commonFrame, pngSize } from '../src/export/png';
import { NO_RETOUCHES } from '../src/core/retouches';
import { DEFAULT_RENDER } from '../src/render/options';
import { levelOf } from './helpers';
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

test('cadre commun : rectangle qui englobe les cadres de tous les niveaux', () => {
  const e = (floor: number, x: number, y: number) => ({
    floor, level: levelOf([{ x, y, w: 4, h: 4 }], [], []), params: normalizeParams({ seed: 'c' }), render: DEFAULT_RENDER,
    retouches: NO_RETOUCHES, stairs: [],
  });
  const one = commonFrame({ levels: [e(0, 10, 10)], common: DEFAULT_RENDER });
  expect(one).toEqual(buildGeometry(e(0, 10, 10).level).frame);
  const all = commonFrame({ levels: [e(1, 10, 10), e(0, 20, 5), e(-1, 12, 30)], common: DEFAULT_RENDER });
  expect(all).toEqual({ x: one.x, y: one.y - 5, w: one.w + 10, h: one.h + 25 });
});
