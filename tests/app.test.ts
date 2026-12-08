import { expect, test } from 'vitest';
import { GENERATOR_VERSION } from '../src/core/version';
import { computeView } from '../src/ui/app';

test('seed absente ⇒ seed de secours écrite dans la query', () => {
  const v = computeView('rooms=5', () => 'tiree');
  expect(v.params.seed).toBe('tiree');
  expect(v.query).toContain('seed=tiree');
});
test('version différente ⇒ avertissement en premier ; query remise à la version courante', () => {
  const v = computeView('seed=a&v=0', () => 'x');
  expect(v.messages[0]).toContain('version 0');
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
