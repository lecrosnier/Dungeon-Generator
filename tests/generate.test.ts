import { expect, test } from 'vitest';
import type { GenerationParams } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { GENERATOR_VERSION } from '../src/core/version';
import { generate, hashDungeon } from '../src/gen/generate';
import { checkInvariants } from './invariants';
import { draftFor } from './helpers';

test('déterminisme : deux appels ⇒ résultats identiques', () => {
  const p = normalizeParams({ seed: 'det', roomCount: 30, loopRate: 0.3 });
  expect(generate(p)).toEqual(generate(p));
});
test('seed vide ⇒ erreur', () => { expect(() => generate(normalizeParams({}))).toThrow(); });
test('changer un paramètre de boucles ne change pas la croissance (sous-flux)', () => {
  const a = generate(normalizeParams({ seed: 'sf', loopRate: 0 })), b = generate(normalizeParams({ seed: 'sf', loopRate: 0.3 }));
  expect(b.levels[0]!.rooms.map(r => r.shape)).toEqual(expect.arrayContaining(a.levels[0]!.rooms.map(r => r.shape)));
});
// 3b (tâche 1) : empreintes mises à jour pour les seuls nouveaux paramètres (passageDoors, bigRooms, bigRoomSize)
// présents dans `Dungeon.params` ; niveaux inchangés (sans ces trois champs, on retrouve ac50e4ba…, 1a331dfd…, 3ec342fb…).
// 3b (tâche 7) : mises à jour pour les seuls emplacements de passage vides ajoutés aux couloirs (Door
// `kind: 'none'`, `passage`, ids après toutes les portes) ; sans eux, on retrouve 32d44bb0…, 8d699fdc…, 66cf6fdf….
test('empreintes de référence (à mettre à jour avec GENERATOR_VERSION)', () => {
  expect(['alpha', 'beta', 'gamma'].map(seed => hashDungeon(generate(normalizeParams({ seed }))))).toMatchInlineSnapshot(`
    [
      "b19f75d2aa3b2d43af24e5b96a0a1abc",
      "46674aeaac3b2ba962878405b1e3e7ec",
      "eba034fd43abf847f60f6ec40f3ca643",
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

// ——— Formes variées et salles rondes imposées (étape 3a) ———

const levelsOf = (o: Partial<GenerationParams>) => JSON.stringify(generate(normalizeParams(o)).levels);
const kindsOf = (d: ReturnType<typeof generate>) => d.levels[0]!.rooms.map((r) => r.shape.kind);

test('mode rect, round auto ou 0 : plans identiques au défaut (aucun tirage de forme)', () => {
  for (const seed of ['a', 'b', 'grand']) {
    for (const roomCount of [12, 40]) {
      const ref = levelsOf({ seed, roomCount });
      expect(levelsOf({ seed, roomCount, roomShapes: 'rect', roundRooms: 'auto' })).toBe(ref);
      expect(levelsOf({ seed, roomCount, roomShapes: 'rect', roundRooms: 0 })).toBe(ref);
    }
  }
});
test('mode rect : aucune salle non rectangulaire sans salles rondes imposées', () => {
  for (let i = 0; i < 20; i++) expect(new Set(kindsOf(generate(normalizeParams({ seed: 'r' + i, roomCount: 30 }))))).toEqual(new Set(['rect']));
});
test('varied : les 5 formes apparaissent sur 20 seeds de 30 salles, invariants valides', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const p = normalizeParams({ seed: 'v' + i, roomCount: 30, roomShapes: 'varied' });
    const d = generate(p);
    expect(checkInvariants(d, p), `seed v${i}`).toEqual([]);
    expect(d.levels[0]!.rooms).toHaveLength(30);
    for (const k of kindsOf(d)) seen.add(k);
  }
  expect([...seen].sort()).toEqual(['cross', 'ell', 'octagon', 'rect', 'round']);
});
test('varied : proportions proches de 50/15/15/10/10', () => {
  const count: Record<string, number> = {};
  let n = 0;
  for (let i = 0; i < 30; i++) {
    for (const k of kindsOf(generate(normalizeParams({ seed: 'prop' + i, roomCount: 30, roomShapes: 'varied' })))) {
      count[k] = (count[k] ?? 0) + 1;
      n++;
    }
  }
  // Les grandes formes échouent plus souvent : tolérance large.
  expect((count.rect ?? 0) / n).toBeGreaterThan(0.4);
  for (const k of ['round', 'octagon', 'ell', 'cross']) expect((count[k] ?? 0) / n).toBeGreaterThan(0.04);
});
test.each(['rect', 'varied'] as const)('round=N : exactement N rondes quand c\'est possible (mode %s)', (roomShapes) => {
  for (let i = 0; i < 20; i++) {
    const p = normalizeParams({ seed: 'rn' + i, roomCount: 20, roundRooms: 4, roomShapes });
    const d = generate(p);
    expect(checkInvariants(d, p), `seed rn${i}`).toEqual([]);
    expect(d.levels[0]!.rooms).toHaveLength(20);
    expect(kindsOf(d).filter((k) => k === 'round'), `seed rn${i}`).toHaveLength(4);
    expect(d.warnings.some((w) => w.code === 'round-short')).toBe(false);
  }
});
test('round=N : rondes réparties dans l\'ordre de croissance, pas toutes au début', () => {
  for (const seed of ['rep0', 'rep1', 'rep2']) {
    const d = draftFor(seed, { roomCount: 30, roundRooms: 3 });
    // Clé = ordre de croissance (entrée = 0).
    const keys = d.rooms.filter((r) => r.shape.kind === 'round').map((r) => r.key);
    expect(keys).toHaveLength(3);
    expect(Math.max(...keys)).toBeGreaterThan(10);
  }
});
test('round=0 en mode varied : aucune ronde', () => {
  for (let i = 0; i < 10; i++) {
    expect(kindsOf(generate(normalizeParams({ seed: 'z' + i, roomCount: 30, roomShapes: 'varied', roundRooms: 0 })))).not.toContain('round');
  }
});
test('round impossible : nombre de salles respecté, avertissement round-short', () => {
  const d = generate(normalizeParams({ seed: 'r', roomCount: 4, roundRooms: 10 }));
  expect(d.levels[0]!.rooms).toHaveLength(4);
  expect(d.warnings).toContainEqual({ code: 'round-short', placed: expect.any(Number), requested: 10 });
});
test('boucles directes entre salles de formes variées : posées et conformes', () => {
  let shapedDirectLoops = 0;
  for (let i = 0; i < 40; i++) {
    const p = normalizeParams({ seed: 'lp' + i, roomCount: 30, roomShapes: 'varied', connectionPreference: 'direct', loopRate: 0.5 });
    const d = generate(p);
    expect(checkInvariants(d, p), `seed lp${i}`).toEqual([]);
    const lv = d.levels[0]!;
    const kind = new Map(lv.rooms.map((r) => [r.id, r.shape.kind]));
    shapedDirectLoops += lv.connections.filter(
      (c) => c.isLoop && c.via.kind === 'direct' && (kind.get(c.a) !== 'rect' || kind.get(c.b) !== 'rect'),
    ).length;
  }
  expect(shapedDirectLoops).toBeGreaterThan(0);
});
const variedCombos: Partial<GenerationParams>[] = [
  { roomShapes: 'varied' }, { roomShapes: 'varied', roomCount: 60, connectionPreference: 'direct', entrance: 'center', loopRate: 0.5 },
  { roomShapes: 'varied', entrance: 'edge-any', roomCount: 30 }, { roomShapes: 'varied', roundRooms: 6, roomCount: 20 },
  { roundRooms: 5, roomCount: 20, entrance: 'center' }, { roomShapes: 'varied', roomCount: 2 },
];
test.each(variedCombos)('formes : invariants sur 100 seeds : %o', (o) => {
  for (let i = 0; i < 100; i++) {
    const p = normalizeParams({ seed: 'fv' + i, ...o }); const d = generate(p);
    expect(checkInvariants(d, p), `seed fv${i}`).toEqual([]);
  }
});
test('varied : nombre de salles atteint (rooms-short sur < 2 % des cas)', () => {
  let short = 0, n = 0;
  for (const roomCount of [10, 30, 60]) for (const entrance of ['edge-s', 'center'] as const) for (let i = 0; i < 20; i++) {
    n++; if (generate(normalizeParams({ seed: `vs${roomCount}${entrance}${i}`, roomCount, entrance, roomShapes: 'varied' })).warnings.some(w => w.code === 'rooms-short')) short++;
  }
  expect(short / n).toBeLessThan(0.02);
});
test('performance : 60 salles variées en moins de 100 ms', () => {
  const p = normalizeParams({ seed: 'perf', roomCount: 60, loopRate: 0.5, roomShapes: 'varied' }); generate(p);
  const t0 = performance.now(); generate(p); expect(performance.now() - t0).toBeLessThan(100);
});
