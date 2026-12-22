import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, type Point } from '../src/core/geometry';
import { normalizeParams } from '../src/core/params';
import { shapeCells } from '../src/core/shapes';
import { assignFunctions } from '../src/decor/assign';
import { floorOwners, openingsOf } from '../src/decor/openings';
import { touchedCells } from '../src/decor/place';
import { generate } from '../src/gen/generate';
import { PLACE_PLAN_PRESETS } from '../src/ui/placePresets';
import type { StateId } from '../src/decor/ids';
import { getTheme } from '../src/decor/themes';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, renderFromQuery, renderToQuery } from '../src/render/options';
import { decorLayout } from '../src/render/parts/decor';
import { renderLevel } from '../src/render/svg';
import { levelOf } from './helpers';

const level = levelOf([{ x: 2, y: 2, w: 12, h: 8 }], [[{ x: 0, y: 6 }]], [{ x: 1, y: 6 }]);
level.doors[0]!.orientation = 'v';
const theme = getTheme('flotilla');
const options = normalizeRender({ theme: theme.id });
const geom = buildGeometry(level);
function layout(fn: string, state: StateId = 'active') {
  return decorLayout(level, { ...options, state }, 'flottille', {
    pillars: [], geom, functionOverrides: new Map([[0, fn]]),
  });
}

describe('flottille indépendantiste', () => {
  test.each([
    ['warehouse', 'cargo-bale'], ['dock', 'moored-boat'], ['sail-loft', 'sail'],
    ['print-shop', 'printing-press'], ['dry-dock', 'careened-hull'],
    ['council', 'council-chart'], ['false-store', 'false-rack'],
  ])('%s reçoit son décor caractéristique', (fn, prop) => {
    expect(layout(fn).props.some(p => p.prop === prop)).toBe(true);
  });

  test.each(['sail-loft', 'print-shop', 'dry-dock', 'council'])('%s laisse le centre au mobilier', fn => {
    const { props, labels } = layout(fn);
    const main = props[0]!;
    expect(labels.has(0)).toBe(true);
    expect(Math.abs(main.x + main.w / 2 - 8)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(main.y + main.h / 2 - 6)).toBeLessThanOrEqual(0.5);
  });

  test('quai : la chaloupe flotte et la grue est sur la rive', () => {
    const { props, water } = layout('dock');
    const boat = props.find(p => p.prop === 'moored-boat')!;
    const crane = props.find(p => p.prop === 'dock-crane')!;
    expect(rectCells(boat).every(c => water.has(pointKey(c)))).toBe(true);
    expect(water.has(pointKey(crane))).toBe(false);
    expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) =>
      water.has(pointKey({ x: crane.x + dx!, y: crane.y + dy! })))).toBe(true);
  });

  test('l’eau du quai laisse les deux seuils et un chemin vers la grue au sec', () => {
    const dock = levelOf([{ x: 2, y: 2, w: 12, h: 8 }], [], [{ x: 1, y: 5 }, { x: 14, y: 7 }]);
    for (let i = 0; i < 16; i++) {
      const { props, water } = decorLayout(dock, options, `quai-${i}`, {
        pillars: [], geom: buildGeometry(dock), functionOverrides: new Map([[0, 'dock']]),
      });
      const taken = new Set(props.flatMap(p => rectCells(p).map(pointKey)));
      const dry = new Set(rectCells(dock.rooms[0]!.shape.rect).map(pointKey).filter(k => !water.has(k) && !taken.has(k)));
      const queue = [{ x: 2, y: 5 }];
      const seen = new Set([pointKey(queue[0]!)]);
      expect(dry.has(pointKey(queue[0]!))).toBe(true);
      for (const p of queue) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const c = { x: p.x + dx, y: p.y + dy }, key = pointKey(c);
        if (dry.has(key) && !seen.has(key)) { seen.add(key); queue.push(c); }
      }
      expect(seen.has('13,7')).toBe(true);
      const crane = props.find(p => p.prop === 'dock-crane');
      const boat = props.find(p => p.prop === 'moored-boat');
      expect(crane).toBeDefined();
      expect(boat).toBeDefined();
      expect(queue.some(p => Math.abs(p.x - crane!.x) + Math.abs(p.y - crane!.y) === 1)).toBe(true);
    }
  });

  test('blocus : réserves réduites, table de rationnement et lien partageable', () => {
    const active = layout('warehouse'), blocked = layout('warehouse', 'blockade');
    expect(blocked.props.length).toBeLessThan(active.props.length);
    expect(blocked.props.filter(p => p.prop === 'ration-table')).toHaveLength(1);
    expect(blocked.props.some(p => p.prop.endsWith('-remnant'))).toBe(true);
    const render = { ...options, state: 'blockade' as const };
    expect(renderFromQuery(renderToQuery(render))).toEqual(render);
  });

  test('seul le magasin révèle une cache sur la vue MJ', () => {
    for (const fn of theme.functions) {
      const req = { retouches: { doors: new Map(), pillars: [], functions: new Map([[0, fn.id]]) } };
      const player = renderLevel(level, 'flottille', options, req);
      const gm = renderLevel(level, 'flottille', options, { ...req, revealSecrets: true });
      expect(player !== gm, fn.id).toBe(fn.id === 'false-store');
    }
  });

  test('magasin : un seul plan, râtelier fermé pour les joueurs et ouvert pour le MJ', () => {
    for (let i = 0; i < 8; i++) {
      const seed = `magasin-${i}`;
      const req = { retouches: { doors: new Map(), pillars: [], functions: new Map([[0, 'false-store']]) }, interactive: true };
      const player = renderLevel(level, seed, options, { ...req, revealSecrets: false }).split('\n');
      const gm = renderLevel(level, seed, options, { ...req, revealSecrets: true }).split('\n');
      // même géométrie : sol, murs, portes, zones de salle et numéros identiques ligne à ligne
      expect(gm).toHaveLength(player.length);
      const differ = gm.flatMap((line, j) => (line === player[j] ? [] : [j]));
      expect(differ).toHaveLength(1);
      expect(gm[differ[0]!]).toContain('class="decor"');
      expect(gm.filter(l => l.includes('data-room=')).length).toBe(player.filter(l => l.includes('data-room=')).length);
      // la cache n'est qu'un dessin du meuble : même mobilier dans les deux vues
      const { props } = decorLayout(level, options, seed, { pillars: [], geom, functionOverrides: new Map([[0, 'false-store']]), revealSecrets: true });
      expect(props).toEqual(decorLayout(level, options, seed, { pillars: [], geom, functionOverrides: new Map([[0, 'false-store']]) }).props);
      expect(props.filter(p => p.prop === 'false-rack')).toHaveLength(1);
    }
  });

  test('quais générés : une embarcation dès que l’eau le permet, sans couper le chemin sec', () => {
    let boats = 0;
    for (let i = 0; i < 24; i++) {
      const params = normalizeParams({ seed: `revue-placement-${i}`, ...PLACE_PLAN_PRESETS.flotilla });
      const plan = generate(params).levels[0]!;
      const geo = buildGeometry(plan);
      const { props, water, labels } = decorLayout(plan, options, params.seed, { pillars: [], geom: geo, functionOverrides: new Map() });
      const partial = new Set(geo.partialCells.map(pointKey));
      for (const [id, fn] of assignFunctions(plan, theme, params.seed)) {
        if (fn !== 'dock') continue;
        const room = plan.rooms.find(r => r.id === id)!;
        const mine = props.filter(p => p.roomId === id);
        if (mine.some(p => p.prop === 'moored-boat' || p.prop === 'moored-boat-small')) boats++;
        const openings = openingsOf(room, floorOwners(plan));
        const taken = new Set(mine.flatMap(p => rectCells(p).map(pointKey)));
        const label = labels.get(id);
        if (label) expect(touchedCells(label).some(c => taken.has(pointKey(c)))).toBe(false);
        // composantes sèches contenant une ouverture, avec et sans le mobilier
        const parts = (blocked: ReadonlySet<string>) => {
          const dry = new Set(shapeCells(room.shape).map(pointKey).filter(k => !water.has(k) && !blocked.has(k)
            && (!partial.has(k) || openings.some(o => pointKey(o) === k))));
          const seen = new Set<string>();
          let n = 0;
          for (const o of openings) {
            if (seen.has(pointKey(o))) continue;
            n++;
            const queue: Point[] = [o];
            seen.add(pointKey(o));
            for (const p of queue) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
              const q = { x: p.x + dx, y: p.y + dy }, k = pointKey(q);
              if (dry.has(k) && !seen.has(k)) { seen.add(k); queue.push(q); }
            }
          }
          return n;
        };
        expect(openings.every(o => !water.has(pointKey(o)) && !taken.has(pointKey(o)))).toBe(true);
        expect(parts(taken), `${params.seed} salle ${id}`).toBe(parts(new Set()));
      }
    }
    // quatre quais gardent leur bitte : une seule case d'eau, ou une eau entièrement sous le numéro et sa marge
    expect(boats).toBe(20);
  });

  test('quai étroit : l’embarcation accoste sans grue plutôt que d’être remplacée par une bitte', () => {
    const narrow = levelOf([{ x: 2, y: 2, w: 4, h: 3 }], [], [{ x: 1, y: 3 }, { x: 6, y: 3 }]);
    let boats = 0;
    for (let i = 0; i < 16; i++) {
      const { props } = decorLayout(narrow, options, `etroit-${i}`, {
        pillars: [], geom: buildGeometry(narrow), functionOverrides: new Map([[0, 'dock']]),
      });
      if (props.some(p => p.prop.startsWith('moored-boat'))) boats++;
    }
    expect(boats).toBe(16);
  });
});
