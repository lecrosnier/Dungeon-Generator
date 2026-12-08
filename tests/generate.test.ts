import { expect, test } from 'vitest';
import type { GenerationParams } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { GENERATOR_VERSION } from '../src/core/version';
import { generate, hashDungeon } from '../src/gen/generate';
import { checkInvariants } from './invariants';

test('déterminisme : deux appels ⇒ résultats identiques', () => {
  const p = normalizeParams({ seed: 'det', roomCount: 30, loopRate: 0.3 });
  expect(generate(p)).toEqual(generate(p));
});
test('seed vide ⇒ erreur', () => { expect(() => generate(normalizeParams({}))).toThrow(); });
test('changer un paramètre de boucles ne change pas la croissance (sous-flux)', () => {
  const a = generate(normalizeParams({ seed: 'sf', loopRate: 0 })), b = generate(normalizeParams({ seed: 'sf', loopRate: 0.3 }));
  expect(b.levels[0]!.rooms.map(r => r.shape)).toEqual(expect.arrayContaining(a.levels[0]!.rooms.map(r => r.shape)));
});
test('empreintes de référence (à mettre à jour avec GENERATOR_VERSION)', () => {
  expect(['alpha', 'beta', 'gamma'].map(seed => hashDungeon(generate(normalizeParams({ seed }))))).toMatchInlineSnapshot(`
    [
      "aa9dca24c349e630f52aae582d3c2c0d",
      "5a2c1d13d03462b8dcb27161cf182c96",
      "548bd8f8727ee1a4c9160d62847b1723",
    ]
  `);
});
const combos: Partial<GenerationParams>[] = [
  {}, { roomCount: 2 }, { roomCount: 60 }, { roomCount: 60, connectionPreference: 'direct', entrance: 'center', loopRate: 0.5 },
  { entrance: 'edge-any' }, { corridorCount: 0 }, { corridorCount: 0, connectionPreference: 'corridor' }, { corridorCount: 500 },
  { connectionPreference: 'direct' }, { loopRate: 0 },
];
test.each(combos)('invariants sur 100 seeds : %o', (o) => {
  for (let i = 0; i < 100; i++) {
    const p = normalizeParams({ seed: 'inv' + i, ...o }); const d = generate(p);
    expect(checkInvariants(d, p)).toEqual([]);
    expect(d.generatorVersion).toBe(GENERATOR_VERSION);
  }
});
test('nombre de salles atteint sur toute la plage (rooms-short sur < 2 % des cas)', () => {
  let short = 0, n = 0;
  for (const roomCount of [2, 10, 30, 45, 60]) for (const entrance of ['edge-s', 'center'] as const) for (let i = 0; i < 20; i++) {
    n++; if (generate(normalizeParams({ seed: `rc${roomCount}${entrance}${i}`, roomCount, entrance })).warnings.some(w => w.code === 'rooms-short')) short++;
  }
  expect(short / n).toBeLessThan(0.02);
});
test('cible de couloirs : à ±1 ou avertissement', () => {
  for (let i = 0; i < 50; i++) {
    const p = normalizeParams({ seed: 'cc' + i, roomCount: 15, corridorCount: 6 }); const d = generate(p);
    const n = d.levels[0]!.corridors.length;
    expect(Math.abs(n - 6) <= 1 || d.warnings.some(w => w.code === 'corridors-off')).toBe(true);
  }
});
test('performance : 60 salles en moins de 100 ms', () => {
  const p = normalizeParams({ seed: 'perf', roomCount: 60, loopRate: 0.5 }); generate(p);
  const t0 = performance.now(); generate(p); expect(performance.now() - t0).toBeLessThan(100);
});
test.each([2, 6, 12])('cible de couloirs N = %i : |couloirs − N| ≤ 1 sur au moins 90 % des seeds', (target) => {
  let hits = 0;
  for (let i = 0; i < 50; i++) {
    const n = generate(normalizeParams({ seed: 'ct' + i, roomCount: 15, corridorCount: target })).levels[0]!.corridors.length;
    if (Math.abs(n - target) <= 1) hits++;
  }
  expect(hits / 50).toBeGreaterThanOrEqual(0.9);
});
test('garde : generate normalise les paramètres (roomCount démesuré)', () => {
  const d = generate({ ...normalizeParams({ seed: 'g' }), roomCount: 500 });
  expect(d.levels[0]!.rooms.length).toBeLessThanOrEqual(60);
  expect(d.params.roomCount).toBe(60);
});

test('200 seeds : aucune porte 4-voisine d\'une autre', () => {
  for (let i = 0; i < 200; i++) {
    const p = normalizeParams({ seed: `portes-${i}`, roomCount: 20, loopRate: 0.5 });
    expect(checkInvariants(generate(p), p), `seed portes-${i}`).toEqual([]);
  }
});
