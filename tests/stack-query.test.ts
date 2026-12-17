import { expect, test } from 'vitest';
import { DEFAULT_PARAMS, normalizeParams, paramsToQuery } from '../src/core/params';
import { retouchesToQuery } from '../src/core/retouches';
import { floorKey, levelName, stairLetters, type DungeonStack, type LevelSpec } from '../src/core/stack';
import { stackFromQuery, stackToQuery } from '../src/core/stackQuery';
import { normalizeRender, renderToQuery } from '../src/render/options';

const singleLinks = (): string[] => {
  const out: string[] = [];
  const shapes = ['rect', 'varied', 'caves', 'cavern', 'mixed'] as const;
  const themes = ['none', 'crypt', 'goblin', 'wizard'] as const;
  for (let i = 0; i < 20; i++) {
    const params = normalizeParams({
      seed: i % 3 === 0 ? `graine é ${i}` : `s${i}`,
      roomCount: 4 + i,
      roomShapes: shapes[i % 5],
      symmetric: i % 4 === 0,
      passageDoors: i % 2 ? 30 : 0,
      doorMix: { locked: i, secret: 5, portcullis: 0, arch: 0 },
    });
    const render = normalizeRender({ theme: themes[i % 4], state: i % 2 ? 'ruined' : 'active', decor: i % 5 !== 0, zoneBounds: i % 2 ? 'marked' : 'discreet', environment: i % 4 === 0 ? 'grass' : 'underground' });
    const rq = i % 2 ? `pil=3,7&dk=12:s,15:l&fn=4.hall` : '';
    out.push(`${paramsToQuery(params)}&${renderToQuery(render)}${rq ? `&${rq}` : ''}`);
  }
  return out;
};

test('un niveau : lien identique à paramsToQuery + renderToQuery + retouches', () => {
  for (const q of singleLinks()) {
    const { stack, common } = stackFromQuery(q);
    expect(stack.levels).toHaveLength(1);
    expect(stackToQuery(stack, common)).toBe(q);
  }
  expect(retouchesToQuery({ pillars: [3], doors: new Map(), functions: new Map() })).toBe('pil=3');
});

const level = (floor: number, over: Partial<Omit<LevelSpec, 'params'>> & { params?: Partial<LevelSpec['params']> } = {}): LevelSpec => ({
  floor,
  params: normalizeParams({ seed: floor === 0 ? 'root' : `x${floor}`, ...over.params }),
  ambiance: { theme: 'none', state: 'active', decor: true, environment: 'underground', ...over.ambiance },
  retouchesQuery: over.retouchesQuery ?? '',
  ...(over.contour ? { contour: over.contour } : {}),
});

test('trois niveaux : aller-retour', () => {
  const stack: DungeonStack = {
    levels: [
      level(1, { params: { roomCount: 7, symmetric: true, footprint: 'u' }, ambiance: { theme: 'castle', state: 'ruined', decor: false, environment: 'grass' }, retouchesQuery: 'pil=2&dk=5:s', contour: { kind: 'bands', bands: [{ h: 5, hw: 4 }, { h: 6, hw: 6, court: 4 }], side: 's', origin: { x: 0, y: -2 } } }),
      level(0, { params: { roomCount: 14 }, ambiance: { theme: 'crypt', state: 'active', decor: true, environment: 'underground' }, retouchesQuery: 'fn=3.hall' }),
      level(-1, { params: { roomShapes: 'caves', passageDoors: 40 }, contour: { kind: 'zone', rect: { x: -4, y: -3, w: 30, h: 28 } } }),
    ],
    stairways: [
      { id: 'A', upper: 1, lower: 0, at: [{ x: 12, y: 7, w: 3, h: 3 }] },
      { id: 'B', upper: 0, lower: -1, at: [{ x: 4, y: 7, w: 3, h: 3 }, { x: 20, y: 7, w: 3, h: 3 }] },
    ],
  };
  const common = normalizeRender({ style: 'plain', grid: 'hex', zoneBounds: 'marked', rockTone: true });
  const q = stackToQuery(stack, common);
  expect(q).toContain('nv=1,0,-1');
  const back = stackFromQuery(q);
  expect(back.stack).toEqual(stack);
  expect(back.common.style).toBe('plain');
  expect(stackToQuery(back.stack, back.common)).toBe(q);
});

test('lien incomplet : clés préfixées absentes → valeurs par défaut', () => {
  const { stack } = stackFromQuery('seed=abc&nv=0,-1');
  expect(stack.levels.map((l) => l.floor)).toEqual([0, -1]);
  expect(stack.levels[1]!.params.roomCount).toBe(DEFAULT_PARAMS.roomCount);
  expect(stack.levels[1]!.params.seed).toBe('abc-s1');
});

test('lien abîmé : normalisé sans erreur', () => {
  expect(stackFromQuery('seed=a&nv=2,1,0,-1,-2,-3').stack.levels).toHaveLength(5);
  expect(stackFromQuery('seed=a&nv=-1').stack.levels.map((l) => l.floor)).toEqual([0, -1]);
  expect(stackFromQuery('seed=a&nv=2,0').stack.levels.map((l) => l.floor)).toEqual([0]);
  const bad = stackFromQuery('seed=a&nv=0,-1&st=A:0:-1:x;B:0:-1:1,2,3,4;C:0:-2:1,2,3,4&s1.ct=b:q:1&e9.rooms=3');
  expect(bad.stack.stairways.map((s) => s.id)).toEqual(['B']);
  expect(bad.stack.levels[1]!.contour).toBeUndefined();
});

test('noms et marques', () => {
  expect(levelName(0)).toBe('Rez-de-chaussée');
  expect(levelName(2)).toBe('Étage 2');
  expect(levelName(-1)).toBe('Sous-sol 1');
  expect(floorKey(-2)).toBe('s2');
  expect(floorKey(1)).toBe('e1');
  expect(floorKey(0)).toBe('');
});

test('lettres des escaliers de haut en bas', () => {
  const stack: DungeonStack = { levels: [], stairways: [
    { id: 'z', upper: 0, lower: -1, at: [] },
    { id: 'y', upper: 1, lower: 0, at: [] },
  ] };
  stairLetters(stack);
  expect(stack.stairways.map((s) => [s.upper, s.id])).toEqual([[0, 'B'], [1, 'A']]);
});

test('contour de zone : bord figé d\'un niveau symétrique, lien d\'avant sans bord, bord abîmé', () => {
  const q = stackToQuery({ levels: [level(0), level(-1, { params: { symmetric: true }, contour: { kind: 'zone', rect: { x: -4, y: -3, w: 30, h: 28 }, side: 'e' } })], stairways: [] }, normalizeRender({}));
  expect(q).toContain('s1.ct=z:-4,-3,30,28:e');
  expect(stackFromQuery(q).stack.levels[1]!.contour).toEqual({ kind: 'zone', rect: { x: -4, y: -3, w: 30, h: 28 }, side: 'e' });
  expect(stackFromQuery('seed=a&nv=0,-1&s1.ct=z:1,2,30,28').stack.levels[1]!.contour).toEqual({ kind: 'zone', rect: { x: 1, y: 2, w: 30, h: 28 } });
  expect(stackFromQuery('seed=a&nv=0,-1&s1.ct=z:1,2,30,28:q').stack.levels[1]!.contour).toBeUndefined();
});

test('seed de niveau vide ou absente : dérivée de la seed du rez-de-chaussée, seed explicite gardée', () => {
  const seedOf = (q: string) => stackFromQuery(q).stack.levels.find((l) => l.floor === 1)!.params.seed;
  expect(seedOf('seed=test&nv=1,0&e1.seed=')).toBe('test-e1');
  expect(seedOf('seed=test&nv=1,0')).toBe('test-e1');
  expect(seedOf('seed=test&nv=1,0&e1.seed=autre')).toBe('autre');
  expect(stackToQuery(stackFromQuery('seed=test&nv=1,0&e1.seed=').stack, stackFromQuery('seed=test&nv=1,0').common)).not.toContain('seed=&');
  expect(stackToQuery(stackFromQuery('seed=test&nv=1,0&e1.seed=').stack, stackFromQuery('seed=test&nv=1,0').common)).not.toMatch(/e1\.seed=(&|$)/);
});
