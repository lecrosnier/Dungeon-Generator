import { expect, test } from 'vitest';
import { normalizeParams } from '../src/core/params';
import { THEME_IDS } from '../src/decor/ids';
import { PLACE_PLAN_PRESETS, applyPlacePreset } from '../src/ui/placePresets';

const base = { roomShapes: 'rect', symmetric: false, footprint: 'auto', roundRooms: 'auto', bigRooms: 0, bigRoomSize: 'large', connectionPreference: 'corridor' } as const;

test('les 11 lieux ont une forme par défaut', () => {
  expect(Object.keys(PLACE_PLAN_PRESETS).sort()).toEqual([...THEME_IDS].sort());
});
test('valeurs de la spec §5', () => {
  const P = PLACE_PLAN_PRESETS;
  expect(P.temple).toEqual({ ...base, roomShapes: 'varied', symmetric: true, footprint: 't' });
  expect(P.dragon).toEqual({ ...base, roomShapes: 'caves', bigRooms: 1, bigRoomSize: 'xlarge' });
  expect(P.wizard).toEqual({ ...base, roomShapes: 'varied', roundRooms: 3 });
  expect(P.crypt).toEqual({ ...base, roomShapes: 'varied', symmetric: true, footprint: 'cross' });
  expect(P.castle).toEqual({ ...base, symmetric: true });
  expect(P.elven).toEqual({ ...base, roomShapes: 'varied', symmetric: true });
  expect(P.dwarf).toEqual(base);
  expect(P.sewer).toEqual(base);
  expect(P.mine).toEqual({ ...base, roomShapes: 'mixed' });
  expect(P.goblin).toEqual({ ...base, roomShapes: 'mixed' });
  expect(P.cave).toEqual({ ...base, roomShapes: 'cavern' });
});
test('applyPlacePreset : none inchangé, autres réglages intacts', () => {
  const p = normalizeParams({ seed: 's', roomCount: 17, loopRate: 0.3, corridorCount: 4, passageDoors: 20 });
  expect(applyPlacePreset(p, 'none')).toBe(p);
  const q = applyPlacePreset(p, 'temple');
  for (const k of ['seed', 'roomCount', 'entrance', 'loopRate', 'corridorCount', 'doorMix', 'passageDoors'] as const) expect(q[k]).toEqual(p[k]);
  expect(q.roomShapes).toBe('varied');
});
test('depuis les grottes, le château rétablit la symétrie', () => {
  const caves = { ...normalizeParams({ seed: 's' }), roomShapes: 'caves' as const };
  expect(applyPlacePreset(caves, 'castle').symmetric).toBe(true);
});
