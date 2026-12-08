import { expect, test } from 'vitest';
import { GENERATOR_VERSION } from '../src/core/version';
import type { GenerationParams } from '../src/core/model';
import { maxCorridors, normalizeParams, paramsFromQuery, paramsToQuery } from '../src/core/params';

const full: GenerationParams = { seed: 'Crypte n°7 & co=#🐉 ' + 'x'.repeat(480), roomCount: 33, connectionPreference: 'direct', corridorCount: 4, entrance: 'center', loopRate: 0.27 };
test('aller-retour URL sans perte, seed exotique comprise', () => {
  expect(paramsFromQuery(paramsToQuery(full))).toEqual({ params: full, version: GENERATOR_VERSION });
});
test('valeurs par défaut', () => {
  expect(normalizeParams({ seed: 's' })).toEqual({ seed: 's', roomCount: 12, connectionPreference: 'corridor', corridorCount: 'auto', entrance: 'edge-s', loopRate: 0.15 });
});
test.each([
  ['rooms=abc', 'roomCount', 12], ['rooms=-5', 'roomCount', 2], ['rooms=999', 'roomCount', 60], ['rooms=7.6', 'roomCount', 8],
  ['entry=foo', 'entrance', 'edge-s'], ['loops=2', 'loopRate', 0.5], ['loops=-1', 'loopRate', 0],
  ['corr=-1', 'corridorCount', 'auto'], ['corr=500', 'corridorCount', 500], ['pref=zzz', 'connectionPreference', 'corridor'],
])('URL malformée %s ⇒ %s = %s', (q, key, expected) => {
  expect(paramsFromQuery(q).params[key as keyof GenerationParams]).toBe(expected);
});
test('seed absente ⇒ chaîne vide (l\'interface en tirera une)', () => {
  expect(paramsFromQuery('rooms=5').params.seed).toBe('');
});
test('version : absente ou invalide ⇒ null', () => {
  expect(paramsFromQuery('seed=a').version).toBeNull();
  expect(paramsFromQuery('seed=a&v=abc').version).toBeNull();
  expect(paramsFromQuery('seed=a&v=0').version).toBe(0);
});
test('maxCorridors', () => {
  expect(maxCorridors(normalizeParams({ seed: 's', roomCount: 20, loopRate: 0.15 }))).toBe(22);
});
