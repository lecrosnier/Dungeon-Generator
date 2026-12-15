import { expect, test } from 'vitest';
import { GENERATOR_VERSION } from '../src/core/version';
import { computeView, resolveSeed, tryComputeView } from '../src/ui/app';

test('seed absente ⇒ seed de secours écrite dans la query', () => {
  const v = computeView('rooms=5', () => 'tiree');
  expect(v.params.seed).toBe('tiree');
  expect(v.query).toContain('seed=tiree');
});
test('version différente ⇒ avertissement en premier ; query remise à la version courante', () => {
  const v = computeView('seed=a&v=1', () => 'x');
  expect(v.messages[0]).toContain('version 1');
  expect(v.query).toContain(`v=${GENERATOR_VERSION}`);
});
test('sans v ⇒ aucun avertissement de version', () => {
  expect(computeView('seed=a', () => 'x').messages.some((m) => m.includes('version'))).toBe(false);
});
test('même query ⇒ même SVG', () => {
  expect(computeView('seed=z&rooms=20', () => 'x').svg).toBe(computeView('seed=z&rooms=20', () => 'x').svg);
});
test('couloirs explicites hors max conservés dans la query', () => {
  const v = computeView('seed=abc&corr=500', () => 'x');
  expect(v.params.corridorCount).toBe(500);
  expect(v.query).toContain('corr=500');
});
test('resolveSeed : vide ou blanc ⇒ seed aléatoire, sinon inchangée', () => {
  expect(resolveSeed('', () => 'rnd')).toBe('rnd');
  expect(resolveSeed('  ', () => 'rnd')).toBe('rnd');
  expect(resolveSeed('abc', () => 'rnd')).toBe('abc');
});
test('tryComputeView : succès ⇒ vue ; échec ⇒ message d’erreur français', () => {
  expect('svg' in tryComputeView('seed=a', () => 'x')).toBe(true);
  // seed absente : le repli est appelé et lève, ce qui simule un échec de génération
  const e = tryComputeView('rooms=5', () => {
    throw new Error('boom');
  });
  expect(e).toEqual({ error: 'La génération a échoué : boom' });
});

test('les options de rendu ne changent pas le plan et restent dans la query', () => {
  const a = computeView('seed=z&rooms=9', () => 'x'), b = computeView('seed=z&rooms=9&style=plain&grid=hex', () => 'x');
  expect(b.params).toEqual(a.params); expect(b.render.style).toBe('plain'); expect(b.query).toContain('grid=hex');
});

test('style=blueprint ⇒ SVG avec la couleur du Plan bleu', () => {
  const v = computeView('seed=a&style=blueprint', () => 'x');
  expect(v.svg).toContain('#3d6fb6');
  expect(computeView('seed=a&style=plain', () => 'x').svg).not.toContain('#3d6fb6');
});
test('changer seulement le style garde params et ne régénère pas (même Dungeon)', () => {
  const a = computeView('seed=cache&rooms=9', () => 'x'), b = computeView('seed=cache&rooms=9&style=plain', () => 'x');
  expect(b.params).toEqual(a.params);
  expect(b.dungeon).toBe(a.dungeon);
  expect(computeView('seed=cache&rooms=10', () => 'x').dungeon).not.toBe(a.dungeon);
});
test('modes de grotte, pd, big, bigs : relus et réécrits dans la query', () => {
  const v = computeView('seed=g&rooms=10&shapes=cavern&pd=40&big=2&bigs=xl&zb=1', () => 'x');
  expect(v.params).toMatchObject({ roomShapes: 'cavern', passageDoors: 40, bigRooms: 2, bigRoomSize: 'xlarge' });
  expect(v.render.zoneBounds).toBe('marked');
  for (const k of ['shapes=cavern', 'pd=40', 'big=2', 'bigs=xl', 'zb=1']) expect(v.query).toContain(k);
});

test('fresh : garde les retouches de la requête après un autre plan ; sans fresh, elles sont vidées', async () => {
  const { canHavePillars } = await import('../src/core/retouches');
  const A = 'seed=fraicheA&rooms=12';
  const room = computeView(A, () => 'x').dungeon.levels[0]!.rooms.find(canHavePillars)!.id;
  computeView(`${A}&pil=${room}`, () => 'x');
  computeView('seed=fraicheB&rooms=12', () => 'x');
  expect(computeView(`${A}&pil=${room}`, () => 'x', { fresh: true }).retouches.pillars).toEqual([room]);
  computeView('seed=fraicheB&rooms=12', () => 'x');
  expect(computeView(`${A}&pil=${room}`, () => 'x').retouches.pillars).toEqual([]);
});

test('ancien lien avec un lieu à forme par défaut : aucune forme appliquée (refonte UI Review Focus 1)', () => {
  const v = computeView('seed=a&th=temple&shapes=rect&sym=0', () => 'x', { fresh: true });
  expect(v.render.theme).toBe('temple');
  expect(v.params.roomShapes).toBe('rect');
  expect(v.params.symmetric).toBe(false);
  expect(v.params.footprint).toBe('auto');
});
