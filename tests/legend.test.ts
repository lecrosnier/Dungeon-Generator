import { expect, test } from 'vitest';
import { normalizeParams } from '../src/core/params';
import { NO_RETOUCHES } from '../src/core/retouches';
import { functionName } from '../src/decor/themes';
import { roomNames } from '../src/decor/names';
import { legendLines, legendPage, stairLegendLines } from '../src/export/legend';
import { exportSvg } from '../src/export/svgFile';
import type { ExportContext } from '../src/export/pdf';
import { roomPages } from '../src/export/pages';
import { generate } from '../src/gen/generate';
import { DEFAULT_RENDER } from '../src/render/options';
import { levelOf, singleExport } from './helpers';

const params = normalizeParams({ seed: 'legende', roomCount: 8 });
const level = generate(params).levels[0]!;
const ctx = (theme: 'none' | 'crypt'): ExportContext => singleExport(level, params, { ...DEFAULT_RENDER, theme }, NO_RETOUCHES);
test('functionName passe par le dictionnaire', () => {
  expect(functionName('crypt', 'ossuary')).toBe('Ossuaire');
});

test('titres de pages nommés, inchangés sans noms', () => {
  const lvl = levelOf([{ x: 0, y: 0, w: 3, h: 3 }, { x: 10, y: 10, w: 8, h: 8 }], [], []);
  const named = roomPages(lvl, 'a4', 25.4, false, new Map([[0, 'Armurerie'], [1, 'Forge']]));
  expect(named[0]!.label).toBe('Salle 0 — Armurerie');
  expect(named[1]!.label).toBe('Salle 1 — Forge — 1/4');
  const plain = roomPages(lvl, 'a4', 25.4, false);
  expect(plain[0]!.label).toBe('Salle 0');
  expect(plain[1]!.label).toBe('Salle 1 — 1/4');
});

test('titres de pages d\'un niveau : « Sous-sol 1 — 3. Caserne »', () => {
  const lvl = levelOf([{ x: 0, y: 0, w: 3, h: 3 }, { x: 5, y: 0, w: 3, h: 3 }, { x: 10, y: 0, w: 3, h: 3 }, { x: 15, y: 0, w: 3, h: 3 }, { x: 10, y: 10, w: 8, h: 8 }], [], []);
  const named = roomPages(lvl, 'a4', 25.4, false, new Map([[3, 'Caserne'], [4, 'Forge']]), 'Sous-sol 1');
  expect(named[3]!.label).toBe('Sous-sol 1 — 3. Caserne');
  expect(named[4]!.label).toBe('Sous-sol 1 — 4. Forge — 1/4');
  expect(named[0]!.label).toBe('Sous-sol 1 — Salle 0');
});

test('lignes des escaliers : par lettre, flèche et niveau d\'arrivée', () => {
  const at = [{ x: 0, y: 0, w: 3, h: 3 }];
  const lines = stairLegendLines([
    { at, label: 'B', kind: 'stairs', end: 'top', target: -1 },
    { at, label: 'A', kind: 'stairs', end: 'bottom', target: 1 },
  ]);
  expect(lines).toEqual(['A▲ vers Étage 1', 'B▼ vers Sous-sol 1']);
  const p = legendPage(level, 'a4', new Map(), 'Rez-de-chaussée', [{ at, label: 'A', kind: 'ladder', end: 'top', target: -1 }]);
  expect(p.legend.lines).toEqual(['A▼ vers Sous-sol 1']);
});

test('legendLines triée et complète', () => {
  const names = roomNames(level, params.seed, 'crypt', NO_RETOUCHES);
  const lines = legendLines(level, names);
  expect(lines).toHaveLength(level.rooms.length);
  const ids = [...level.rooms].map((r) => r.id).sort((a, b) => a - b);
  expect(lines.map((l) => Number(l.split('.')[0]))).toEqual(ids);
  expect(lines[0]).toMatch(/^\d+\. \S/);
  expect(legendLines(level, new Map())).toEqual([]);
});

test('page Légende : titre du thème, une ligne par salle, portrait', () => {
  const names = roomNames(level, params.seed, 'crypt', NO_RETOUCHES);
  const p = legendPage(level, 'a4', names, 'Crypte');
  expect(p.legend.title).toBe('Crypte');
  expect(p.legend.lines).toHaveLength(level.rooms.length);
  expect(p.spec.label).toBe('Légende');
  expect(p.spec.widthMm).toBe(210);
});

test('sans thème, aucun nom', () => {
  expect(roomNames(level, params.seed, 'none', NO_RETOUCHES).size).toBe(0);
});

test('le SVG exporté avec un thème ne contient aucun nom de fonction', async () => {
  const svg = await exportSvg(ctx('crypt'))[0]!.blob.text();
  for (const n of roomNames(level, params.seed, 'crypt', NO_RETOUCHES).values()) expect(svg).not.toContain(n);
});
