import { expect, test } from 'vitest';
import { pointKey, rectCells } from '../src/core/geometry';
import type { ThemeId } from '../src/decor/ids';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender } from '../src/render/options';
import { decorLayout } from '../src/render/parts/decor';
import { levelOf } from './helpers';

const hall = levelOf([{ x: 2, y: 2, w: 12, h: 9 }], [], [{ x: 1, y: 6 }, { x: 14, y: 6 }]);
const geom = buildGeometry(hall);
function layout(theme: ThemeId, fn: string) {
  return decorLayout(hall, normalizeRender({ theme }), 'composition', {
    pillars: [], geom, functionOverrides: new Map([[0, fn]]),
  });
}

test('la procession garde une case de large face à l’autel de la nef', () => {
  const { props } = layout('temple', 'nave');
  const altar = props.find(p => p.prop === 'altar')!;
  const benches = props.filter(p => p.prop === 'pew');
  expect(benches.length).toBeGreaterThan(1);
  expect(benches.every(p => p.rot === (altar.rot + 180) % 360)).toBe(true);
  const y = altar.y + Math.floor((altar.h - 1) / 2);
  const floor = props.filter(p => p !== altar).flatMap(rectCells);
  expect(floor.some(p => p.y === y)).toBe(false);
});

test('la forge et l’enclume partagent un espace de travail', () => {
  for (const [theme, fn] of [['dwarf', 'forge'], ['mine', 'foundry']] as const) {
    const { props } = layout(theme, fn);
    const forge = props.find(p => p.prop === 'forge')!;
    const anvil = props.find(p => p.prop === 'anvil')!;
    const distance = Math.min(...rectCells(forge).map(c => Math.abs(c.x - anvil.x) + Math.abs(c.y - anvil.y)));
    expect(distance).toBe(2);
  }
});

test('la ponte du dragon est regroupée dans la salle', () => {
  const eggs = layout('dragon', 'clutch').props.filter(p => p.prop === 'eggs');
  expect(eggs.length).toBeGreaterThanOrEqual(3);
  const first = eggs[0]!;
  expect(eggs.every(p => Math.max(Math.abs(p.x - first.x), Math.abs(p.y - first.y)) <= 2)).toBe(true);
});

test('les bains laissent les seuils au sec et les torches évitent l’eau', () => {
  const { water, marks } = layout('elven', 'baths');
  expect(water.size).toBeGreaterThan(0);
  expect(water.has('2,6') || water.has('13,6')).toBe(false);
  expect(marks.every(m => !water.has(pointKey(m.at)))).toBe(true);

  const floodedHall = levelOf([{ x: 8, y: 2, w: 6, h: 5 }],
    [Array.from({ length: 7 }, (_, x) => ({ x, y: 4 }))], [{ x: 7, y: 4 }]);
  for (const state of ['active', 'blockade'] as const) {
    const sewer = decorLayout(floodedHall, normalizeRender({ theme: 'sewer', state }), 'composition', {
      pillars: [], geom: buildGeometry(floodedHall), functionOverrides: new Map(),
    });
    expect(sewer.water.has('3,4')).toBe(true);
    expect(sewer.marks.every(m => !sewer.water.has(pointKey(m.at)))).toBe(true);
  }
});
