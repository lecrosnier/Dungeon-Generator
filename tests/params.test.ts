import { expect, test } from 'vitest';
import { GENERATOR_VERSION } from '../src/core/version';
import type { GenerationParams } from '../src/core/model';
import { maxCorridors, normalizeParams, paramsFromQuery, paramsToQuery } from '../src/core/params';

const full: GenerationParams = { seed: 'Crypte n°7 & co=#🐉 ' + 'x'.repeat(480), roomCount: 33, connectionPreference: 'direct', corridorCount: 4, entrance: 'center', loopRate: 0.27, roomShapes: 'varied', roundRooms: 3, doorMix: { locked: 10, secret: 5, portcullis: 20, arch: 30 } };
test('aller-retour URL sans perte, seed exotique comprise', () => {
  expect(paramsFromQuery(paramsToQuery(full))).toEqual({ params: full, version: GENERATOR_VERSION });
});
test('valeurs par défaut', () => {
  expect(normalizeParams({ seed: 's' })).toEqual({ seed: 's', roomCount: 12, connectionPreference: 'corridor', corridorCount: 'auto', entrance: 'edge-s', loopRate: 0.15, roomShapes: 'rect', roundRooms: 'auto', doorMix: { locked: 0, secret: 0, portcullis: 0, arch: 0 } });
});
test.each([
  ['rooms=abc', 'roomCount', 12], ['rooms=-5', 'roomCount', 2], ['rooms=999', 'roomCount', 60], ['rooms=7.6', 'roomCount', 8],
  ['entry=foo', 'entrance', 'edge-s'], ['loops=2', 'loopRate', 0.5], ['loops=-1', 'loopRate', 0],
  ['corr=-1', 'corridorCount', 'auto'], ['shapes=x', 'roomShapes', 'rect'], ['shapes=varied', 'roomShapes', 'varied'],
  ['round=-2', 'roundRooms', 'auto'], ['round=abc', 'roundRooms', 'auto'], ['round=2.5', 'roundRooms', 'auto'], ['round=0', 'roundRooms', 0], ['round=auto', 'roundRooms', 'auto'], ['corr=500', 'corridorCount', 500], ['pref=zzz', 'connectionPreference', 'corridor'],
  ['dl=-3', 'doorMix', { locked: 0, secret: 0, portcullis: 0, arch: 0 }], ['dl=abc&ds=12.4', 'doorMix', { locked: 0, secret: 12, portcullis: 0, arch: 0 }],
  ['dl=80&ds=80', 'doorMix', { locked: 50, secret: 50, portcullis: 0, arch: 0 }], ['dp=7&da=101', 'doorMix', { locked: 0, secret: 0, portcullis: 6, arch: 93 }],
])('URL malformée %s ⇒ %s = %s', (q, key, expected) => {
  expect(paramsFromQuery(q).params[key as keyof GenerationParams]).toEqual(expected);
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
test('params : shapes/round aller-retour URL', () => {
  const p = normalizeParams({ seed: 's', roomShapes: 'varied', roundRooms: 0 });
  expect(paramsToQuery(p)).toContain('shapes=varied');
  expect(paramsToQuery(p)).toContain('round=0');
  expect(paramsFromQuery(paramsToQuery(p)).params).toEqual(p);
  expect(paramsFromQuery('seed=s').params).toMatchObject({ roomShapes: 'rect', roundRooms: 'auto' });
});
test('roundRooms : entier ≥ 0, sinon auto (pas de borne par le nombre de salles, comme les couloirs)', () => {
  expect(normalizeParams({ seed: 's', roundRooms: -1 }).roundRooms).toBe('auto');
  expect(normalizeParams({ seed: 's', roundRooms: 1.5 }).roundRooms).toBe('auto');
  expect(normalizeParams({ seed: 's', roomCount: 4, roundRooms: 10 }).roundRooms).toBe(10);
  expect(normalizeParams({ seed: 's', roomShapes: 'zzz' as never }).roomShapes).toBe('rect');
});
test('portes : dl ds dp da toujours présents dans l\'URL, aller-retour', () => {
  const p = normalizeParams({ seed: 's' });
  for (const k of ['dl=0', 'ds=0', 'dp=0', 'da=0']) expect(paramsToQuery(p)).toContain(k);
  const q = normalizeParams({ seed: 's', doorMix: { locked: 25, secret: 10, portcullis: 0, arch: 5 } });
  expect(paramsToQuery(q)).toContain('dl=25&ds=10&dp=0&da=5');
  expect(paramsFromQuery(paramsToQuery(q)).params).toEqual(q);
});
