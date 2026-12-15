import { expect, test } from 'vitest';
import { GENERATOR_VERSION } from '../src/core/version';
import { CAVE_MODES, type GenerationParams } from '../src/core/model';
import { maxCorridors, normalizeParams, paramsFromQuery, paramsToQuery } from '../src/core/params';

const full: GenerationParams = { seed: 'Crypte n°7 & co=#🐉 ' + 'x'.repeat(480), roomCount: 33, connectionPreference: 'direct', corridorCount: 4, entrance: 'center', loopRate: 0.27, roomShapes: 'varied', roundRooms: 3, doorMix: { locked: 10, secret: 5, portcullis: 20, arch: 30 }, passageDoors: 40, bigRooms: 2, bigRoomSize: 'xlarge', symmetric: true, footprint: 'cross' };
test('aller-retour URL sans perte, seed exotique comprise', () => {
  expect(paramsFromQuery(paramsToQuery(full))).toEqual({ params: full, version: GENERATOR_VERSION });
});
test('valeurs par défaut', () => {
  expect(normalizeParams({ seed: 's' })).toEqual({ seed: 's', roomCount: 12, connectionPreference: 'corridor', corridorCount: 'auto', entrance: 'edge-s', loopRate: 0.15, roomShapes: 'rect', roundRooms: 'auto', doorMix: { locked: 0, secret: 0, portcullis: 0, arch: 0 }, passageDoors: 0, bigRooms: 0, bigRoomSize: 'large', symmetric: false, footprint: 'auto' });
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

test('URL : shapes=caves|cavern|mixed, pd, big, bigs aller-retour', () => {
  for (const roomShapes of ['caves', 'cavern', 'mixed'] as const) {
    const p = normalizeParams({ seed: 's', roomShapes, passageDoors: 35, bigRooms: 3, bigRoomSize: 'xlarge' });
    const q = paramsToQuery(p);
    expect(q).toContain(`shapes=${roomShapes}`);
    expect(q).toContain('pd=35');
    expect(q).toContain('big=3');
    expect(q).toContain('bigs=xl');
    expect(paramsFromQuery(q).params).toEqual(p);
  }
  expect(paramsFromQuery('seed=s&bigs=l&big=1').params).toMatchObject({ bigRooms: 1, bigRoomSize: 'large' });
  expect(paramsFromQuery('seed=s&pd=12.6').params.passageDoors).toBe(13);
});
test.each([
  ['shapes=foo', 'roomShapes', 'rect'], ['pd=150', 'passageDoors', 100], ['pd=-3', 'passageDoors', 0], ['pd=abc', 'passageDoors', 0],
  ['big=9', 'bigRooms', 3], ['big=-1', 'bigRooms', 0], ['big=1.4', 'bigRooms', 1], ['bigs=q', 'bigRoomSize', 'large'],
])('valeur trafiquée %s ⇒ %s = %s', (q, key, expected) => {
  expect(paramsFromQuery(q).params[key as keyof GenerationParams]).toEqual(expected);
});
test('défauts : pd=0, big=0, bigs=large, clés absentes de la query par défaut', () => {
  const p = normalizeParams({ seed: 's' });
  expect(p).toMatchObject({ passageDoors: 0, bigRooms: 0, bigRoomSize: 'large' });
  const q = new URLSearchParams(paramsToQuery(p));
  for (const k of ['pd', 'big', 'bigs']) expect(q.has(k)).toBe(false);
  // Requête des modes existants inchangée (liens 3a identiques).
  expect(paramsToQuery(p)).toBe('seed=s&rooms=12&pref=corridor&corr=auto&entry=edge-s&loops=0.15&shapes=rect&round=auto&dl=0&ds=0&dp=0&da=0&v=' + GENERATOR_VERSION);
});
test('CAVE_MODES : grottes, caverne, mixte', () => {
  expect([...CAVE_MODES].sort()).toEqual(['cavern', 'caves', 'mixed']);
});

test('sym et emp : omis par défaut, présents sinon', () => {
  const d = paramsToQuery(normalizeParams({ seed: 's' }));
  expect(d).not.toContain('sym='); expect(d).not.toContain('emp=');
  const q = paramsToQuery(normalizeParams({ seed: 's', symmetric: true, footprint: 'cross' }));
  expect(q).toContain('sym=1'); expect(q).toContain('emp=croix');
});
test('sym=1 en mode grotte ⇒ symmetric faux ; en varied ⇒ vrai', () => {
  for (const m of ['caves', 'cavern', 'mixed']) expect(paramsFromQuery(`seed=a&sym=1&shapes=${m}`).params.symmetric).toBe(false);
  expect(paramsFromQuery('seed=a&sym=1&shapes=varied').params.symmetric).toBe(true);
  expect(paramsFromQuery('seed=a&sym=1').params.symmetric).toBe(true);
});
test('emp inconnu ⇒ auto ; emp valides', () => {
  expect(paramsFromQuery('seed=a&emp=foo').params.footprint).toBe('auto');
  expect(paramsFromQuery('seed=a&emp=cross').params.footprint).toBe('auto');
  for (const [k, f] of [['rect', 'rect'], ['t', 't'], ['croix', 'cross'], ['u', 'u']]) expect(paramsFromQuery(`seed=a&emp=${k}`).params.footprint).toBe(f);
});
