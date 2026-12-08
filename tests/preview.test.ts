import { expect, test } from 'vitest';
import { generate } from '../src/gen/generate';
import { normalizeParams } from '../src/core/params';
import { renderPreview } from '../src/render/svg/preview';

const d = generate(normalizeParams({ seed: 'svg', roomCount: 9 }));
const svg = renderPreview(d.levels[0]!);

test('SVG bien formé', () => {
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg.endsWith('</svg>')).toBe(true);
  const b = d.levels[0]!.bounds;
  expect(svg).toContain(`viewBox="${b.x} ${b.y} ${b.w} ${b.h}"`);
});

test('un numéro par salle, de 1 à 9', () => {
  const nums = [...svg.matchAll(/class="room-number"[^>]*>(\d+)</g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('autant de portes dessinées que de portes dans le modèle, dont une extérieure', () => {
  expect(svg.match(/class="door( door-outside)?"/g)).toHaveLength(d.levels[0]!.doors.length);
  expect(svg.match(/door-outside/g)).toHaveLength(1);
});

test('arêtes de mur fusionnées et nombres à précision fixe', () => {
  expect(svg.match(/class="wall-edge"/g)!.length).toBeLessThanOrEqual(2);
  expect(svg).not.toMatch(/\d\.\d{4,}/);
});
