import { test, expect } from 'vitest';
import { Rng } from '../src/core/rng';

test('même seed ⇒ même suite', () => {
  const a = new Rng('abc'), b = new Rng('abc');
  expect(Array.from({ length: 20 }, () => a.next())).toEqual(Array.from({ length: 20 }, () => b.next()));
});
test('seeds différentes ⇒ suites différentes', () => {
  expect(new Rng('abc').next()).not.toBe(new Rng('abd').next());
});
test('int reste dans [min, max] et atteint les deux bornes', () => {
  const r = new Rng('x'); const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) { const v = r.int(3, 8); expect(v).toBeGreaterThanOrEqual(3); expect(v).toBeLessThanOrEqual(8); seen.add(v); }
  expect([...seen].sort()).toEqual([3, 4, 5, 6, 7, 8]);
});
test('fork est indépendant du parent et déterministe', () => {
  const p1 = new Rng('s'), p2 = new Rng('s');
  p2.next(); p2.next();
  expect(p1.fork('layout').next()).toBe(p2.fork('layout').next());
  expect(p1.fork('layout').next()).not.toBe(p1.fork('loops').next());
});
test('shuffle ne modifie pas l\'entrée et garde les éléments', () => {
  const src = [1, 2, 3, 4, 5]; const out = new Rng('q').shuffle(src);
  expect(src).toEqual([1, 2, 3, 4, 5]); expect([...out].sort()).toEqual(src);
});
test('weighted ne choisit jamais un poids nul', () => {
  const r = new Rng('w');
  for (let i = 0; i < 500; i++) expect(r.weighted(['a', 'b', 'c'], [1, 0, 2])).not.toBe('b');
});
