import { expect, test } from 'vitest';
import { pointKey, rectCells } from '../src/core/geometry';
import { Rng } from '../src/core/rng';
import type { ThemeId } from '../src/decor/ids';
import { floorOwners } from '../src/decor/openings';
import { RoomPlacer } from '../src/decor/place';
import { layRails } from '../src/decor/stateEffects';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender } from '../src/render/options';
import { decorLayout } from '../src/render/parts/decor';
import { pillarCenters, pillarFootprint } from '../src/render/parts/pillars';
import { levelOf } from './helpers';

const smallRoom = levelOf([{ x: 2, y: 2, w: 5, h: 4 }], [], [{ x: 1, y: 4 }]);
const essential: Array<[ThemeId, string, string]> = [
  ['castle', 'cells', 'cell-bars-small'],
  ['dwarf', 'prison', 'cell-bars-small'],
  ['goblin', 'dungeon', 'cell-bars-small'],
  ['wizard', 'summoning-circle', 'summoning-circle-small'],
  ['elven', 'council-chamber', 'round-table-small'],
];

test.each(essential)('%s : %s conserve son objet distinctif dans une petite salle', (theme, fn, prop) => {
  const layout = decorLayout(smallRoom, normalizeRender({ theme }), 'review', {
    pillars: [], geom: buildGeometry(smallRoom), functionOverrides: new Map([[0, fn]]),
  });
  expect(layout.props[0]?.prop).toBe(prop);
});

test('une cloison de mobilier ne peut pas isoler le seul accès d’un coffre', () => {
  const level = levelOf([{ x: 2, y: 2, w: 7, h: 3 }], [], [{ x: 1, y: 3 }]);
  const placer = new RoomPlacer(level, level.rooms[0]!, new Rng('review'), new Set(), floorOwners(level), false, new Set());
  expect(placer.tryPlace('chest', { x: 8, y: 3, w: 1, h: 1, rot: 0 })).toBe(true);
  expect(placer.tryPlace('table', { x: 7, y: 2, w: 1, h: 3, rot: 90 })).toBe(false);
  expect(placer.tryPlace('crate', { x: 7, y: 2, w: 1, h: 1, rot: 0 })).toBe(true);
});

test('les rails du wagonnet s’arrêtent avant les piliers', () => {
  const level = levelOf([{ x: 2, y: 2, w: 9, h: 9 }], [], []);
  const room = level.rooms[0]!;
  const centers = pillarCenters(room, level);
  const pillars = pillarFootprint(centers);
  const [x, y] = centers[0]!.map(Math.floor) as [number, number];
  const cart = { prop: 'minecart', x: x + 1, y, w: 1, h: 1, rot: 90 as const, roomId: 0 };
  expect(layRails(level, [cart], new Set()).rails.some(r => r.cells.some(c => pillars.has(pointKey(c))))).toBe(true);
  const { rails } = layRails(level, [cart], new Set(), undefined, [0]);
  expect(rails).toHaveLength(1);
  expect(rails.every(r => r.cells.every(c => !pillars.has(pointKey(c))))).toBe(true);
});

test('un petit quai reçoit son embarcation seule quand la grue ne tient pas, sans couper le passage sec', () => {
  const level = levelOf([{ x: 2, y: 2, w: 3, h: 3 }], [], [{ x: 1, y: 3 }, { x: 5, y: 3 }]);
  const layout = decorLayout(level, normalizeRender({ theme: 'flotilla' }), 'review', {
    pillars: [], geom: buildGeometry(level), functionOverrides: new Map([[0, 'dock']]),
  });
  const fixtures = layout.props.filter(p => ['moored-boat', 'moored-boat-small', 'dock-crane', 'bollard'].includes(p.prop));
  expect(fixtures).toHaveLength(1);
  expect(fixtures[0]!.prop).toMatch(/^moored-boat/);
  expect(rectCells(fixtures[0]!).every(c => layout.water.has(pointKey(c)))).toBe(true);
  expect(['2,3', '3,3', '4,3'].every(k => !layout.water.has(k))).toBe(true);
});
