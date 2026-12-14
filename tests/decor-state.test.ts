import { describe, expect, test } from 'vitest';
import { pointKey, type Point } from '../src/core/geometry';
import type { GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { assignFunctions } from '../src/decor/assign';
import { STATE_IDS, THEME_IDS, type StateId, type ThemeId } from '../src/decor/ids';
import { labelCells } from '../src/decor/label';
import { floorOwners, openingsOf } from '../src/decor/openings';
import { DECOR_DENSITY, PROP_FOOTPRINT, placeDecor, RoomPlacer, stateRecipe, type PlacedProp } from '../src/decor/place';
import { applyStateEffects, KEEP_RATE } from '../src/decor/stateEffects';
import { PROP_TAG } from '../src/decor/tags';
import { getTheme } from '../src/decor/themes';
import type { PropId } from '../src/decor/types';
import { waterCells } from '../src/decor/water';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender } from '../src/render/options';
import { decorLayout } from '../src/render/parts/decor';
import { levelOf } from './helpers';

const SHAPES: readonly GenerationParams['roomShapes'][] = ['rect', 'varied', 'caves', 'cavern', 'mixed'];
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

const cellsOf = (p: PlacedProp): Point[] => {
  const out: Point[] = [];
  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) out.push({ x, y });
  return out;
};
/** Identifiant de base d'un objet (sans `-full`, `-remnant` ni `-broken`). */
const baseOf = (prop: PropId): PropId => prop.replace(/-(full|remnant|broken)$/, '');

const LEVELS = new Map<number, Level>();
function levelFor(i: number): Level {
  let lv = LEVELS.get(i);
  if (!lv) {
    lv = generate(normalizeParams({ seed: `st${i}`, roomCount: (i % 14) + 4, roomShapes: SHAPES[i % SHAPES.length]! })).levels[0]!;
    LEVELS.set(i, lv);
  }
  return lv;
}

const layout = (level: Level, seed: string, theme: ThemeId | 'none', state: StateId) =>
  decorLayout(level, normalizeRender({ theme, state }), seed, { pillars: [], functionOverrides: new Map(), geom: buildGeometry(level) });

/** Environnement du placement et des effets d'état pour un plan et un thème. */
function envOf(level: Level, seed: string, themeId: ThemeId) {
  const theme = getTheme(themeId);
  const functions = assignFunctions(level, theme, seed);
  const water = waterCells(level, theme, functions, seed);
  const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
  return { level, theme, functions, pillarRooms: [] as number[], water, partial };
}

describe('étiquettes', () => {
  test('tout objet du catalogue a une étiquette, et toute étiquette un objet', () => {
    for (const id of Object.keys(PROP_FOOTPRINT)) expect(PROP_TAG[id], id).toMatch(/^(stock|furniture|light|other)$/);
    for (const id of Object.keys(PROP_TAG)) expect(PROP_FOOTPRINT[id], id).toBeDefined();
  });

  test('variantes : même étiquette et même empreinte que l\'objet de base', () => {
    for (const id of Object.keys(PROP_FOOTPRINT)) {
      const base = baseOf(id);
      if (base === id) continue;
      expect(PROP_TAG[id], id).toBe(PROP_TAG[base]);
      const { w, h } = PROP_FOOTPRINT[base]!;
      expect({ w: PROP_FOOTPRINT[id]!.w, h: PROP_FOOTPRINT[id]!.h }, id).toEqual({ w, h });
    }
    expect(PROP_FOOTPRINT['ore-full']).toBeDefined();
    expect(PROP_FOOTPRINT['ore-remnant']).toBeDefined();
  });

  test('exemples de la spec §6', () => {
    for (const id of ['ore', 'barrel', 'crate', 'coins']) expect(PROP_TAG[id], id).toBe('stock');
    for (const id of ['table', 'bed', 'bedroll', 'shelf', 'pew', 'bookshelf', 'weapon-rack']) expect(PROP_TAG[id], id).toBe('furniture');
    for (const id of ['brazier', 'candles']) expect(PROP_TAG[id], id).toBe('light');
    for (const id of ['statue', 'altar', 'sarcophagus', 'chasm', 'tree']) expect(PROP_TAG[id], id).toBe('other');
  });
});

describe('En activité : stocks pleins', () => {
  test('dépôt de minerai : au moins autant de stocks qu\'avant, et parfois plus', () => {
    const level = levelOf([{ x: 2, y: 2, w: 9, h: 7 }], [[{ x: 0, y: 4 }, { x: 1, y: 4 }]], []);
    const mine = getTheme('mine');
    let more = 0;
    for (let s = 0; s < 20; s++) {
      const seed = `d${s}`;
      const stocks = (ps: PlacedProp[]) => ps.filter((p) => PROP_TAG[p.prop] === 'stock').length;
      const before = placeDecor(level, mine, new Map([[0, 'ore-depot']]), [], new Set(), seed);
      const full = placeDecor(level, mine, new Map([[0, 'ore-depot']]), [], new Set(), seed, undefined, 'active');
      expect(stocks(full), seed).toBeGreaterThanOrEqual(stocks(before));
      if (stocks(full) > stocks(before)) more++;
    }
    expect(more).toBeGreaterThan(5);
  });

  test('les stocks sont dessinés débordants (`-full`)', () => {
    const level = levelFor(3);
    const props = layout(level, 'st3', 'mine', 'active').props;
    expect(props.some((p) => p.prop === 'ore-full' || p.prop === 'crate-full' || p.prop === 'barrel-full')).toBe(true);
    for (const p of props) if (PROP_TAG[p.prop] === 'stock') expect(p.prop, p.prop).toMatch(/-full$/);
  });
});

describe('tri, renversés et éclairage', () => {
  test('les objets « other » ne sont jamais retirés ni touchés', () => {
    for (let i = 0; i < 12; i++) {
      const level = levelFor(i), seed = `st${i}`;
      for (const themeId of THEME_IDS) {
        const env = envOf(level, seed, themeId);
        for (const state of STATE_IDS) {
          const placed = placeDecor(level, env.theme, env.functions, [], env.water, seed, env.partial, state);
          const out = applyStateEffects(placed, state, seed, env);
          for (const p of placed.filter((q) => PROP_TAG[q.prop] === 'other')) {
            expect(out.some((q) => q.prop === p.prop && q.x === p.x && q.y === p.y && q.rot === p.rot && q.tilt === undefined), `${themeId} ${state} ${p.prop}`).toBe(true);
          }
        }
      }
    }
  });

  test('À l\'abandon : environ 60 % des objets non « other » gardés', () => {
    let before = 0, after = 0;
    for (let i = 0; i < 30; i++) {
      const level = levelFor(i), seed = `st${i}`;
      for (const themeId of THEME_IDS) {
        const env = envOf(level, seed, themeId);
        const placed = placeDecor(level, env.theme, env.functions, [], env.water, seed, env.partial, 'ruined');
        const out = applyStateEffects(placed, 'ruined', seed, env);
        before += placed.filter((p) => PROP_TAG[p.prop] !== 'other').length;
        after += out.filter((p) => PROP_TAG[p.prop] !== 'other').length;
      }
    }
    expect(KEEP_RATE.ruined).toBe(0.6);
    expect(before).toBeGreaterThan(500);
    expect(after / before).toBeGreaterThan(0.45);
    expect(after / before).toBeLessThan(0.75);
  });

  test('stocks : restes à l\'abandon, en araignées et en inondé ; retirés en Occupé', () => {
    const level = levelFor(5), seed = 'st5';
    for (const state of ['ruined', 'webs', 'flooded'] as const) {
      const stocks = layout(level, seed, 'mine', state).props.filter((p) => PROP_TAG[p.prop] === 'stock');
      expect(stocks.length, state).toBeGreaterThan(0);
      for (const p of stocks) expect(p.prop, state).toMatch(/-remnant$/);
    }
    for (const themeId of THEME_IDS) {
      expect(layout(level, seed, themeId, 'occupied').props.filter((p) => PROP_TAG[p.prop] === 'stock'), themeId).toEqual([]);
    }
  });

  test('renversés ou cassés : seulement le mobilier, et jamais en activité ni en inondé', () => {
    let toppled = 0;
    for (let i = 0; i < 10; i++) {
      const level = levelFor(i), seed = `st${i}`;
      for (const themeId of THEME_IDS) {
        for (const state of STATE_IDS) {
          for (const p of layout(level, seed, themeId, state).props) {
            const hit = p.tilt !== undefined || p.prop.endsWith('-broken');
            if (!hit) continue;
            toppled++;
            expect(PROP_TAG[p.prop], `${themeId} ${state} ${p.prop}`).toBe('furniture');
            expect(['ruined', 'webs', 'occupied'], `${themeId} ${state} ${p.prop}`).toContain(state);
          }
        }
      }
    }
    expect(toppled).toBeGreaterThan(50);
  });

  test('Occupé : environ la moitié du mobilier cassé ou renversé', () => {
    let furniture = 0, hit = 0;
    for (let i = 0; i < 20; i++) {
      const level = levelFor(i), seed = `st${i}`;
      for (const themeId of THEME_IDS) {
        for (const p of layout(level, seed, themeId, 'occupied').props) {
          if (PROP_TAG[p.prop] !== 'furniture') continue;
          furniture++;
          if (p.tilt !== undefined || p.prop.endsWith('-broken')) hit++;
        }
      }
    }
    expect(furniture).toBeGreaterThan(100);
    expect(hit / furniture).toBeGreaterThan(0.35);
    expect(hit / furniture).toBeLessThan(0.65);
  });

  test('éclairage allumé en activité et en Occupé, éteint ailleurs', () => {
    for (const state of STATE_IDS) {
      let lights = 0;
      for (let i = 0; i < 6; i++) {
        const level = levelFor(i), seed = `st${i}`;
        for (const themeId of THEME_IDS) {
          for (const p of layout(level, seed, themeId, state).props) {
            if (PROP_TAG[p.prop] !== 'light') continue;
            lights++;
            expect(p.lit, `${themeId} ${state} ${p.prop}`).toBe(state === 'active' || state === 'occupied');
          }
        }
      }
      expect(lights, state).toBeGreaterThan(5);
    }
  });

  test('déterminisme', () => {
    const level = levelFor(7);
    for (const state of STATE_IDS) expect(layout(level, 'st7', 'castle', state)).toEqual(layout(level, 'st7', 'castle', state));
  });
});

/** Une empreinte d'un élément de la recette tient-elle dans la salle, autour des objets déjà posés ? */
function anyFits(level: Level, roomId: number, props: readonly PlacedProp[], state: StateId, themeId: ThemeId, seed: string): boolean {
  const env = envOf(level, seed, themeId);
  const room = level.rooms.find((r) => r.id === roomId)!;
  const fn = env.theme.functions.find((f) => f.id === env.functions.get(roomId));
  if (!fn) return false;
  const occupied = new Set<string>();
  for (const p of props) for (const c of cellsOf(p)) occupied.add(pointKey(c));
  // recette de l'état, puis recette d'origine (comme le repli)
  for (const item of [...stateRecipe(fn.recipe, state), ...fn.recipe]) {
    if (state === 'occupied' && PROP_TAG[item.prop] === 'stock') continue;
    for (let prop: PropId | undefined = item.prop; prop !== undefined; prop = PROP_FOOTPRINT[prop]!.smaller) {
      const pl = new RoomPlacer(level, room, new Rng('fits'), env.partial, floorOwners(level), false, env.water, occupied);
      if (item.rule === 'row' ? pl.placeRows(prop, 1, () => true) > 0 : pl.candidates(item, prop).some((c) => pl.tryPlace(prop!, c))) return true;
    }
  }
  return false;
}

test('balayage 30 seeds × 11 thèmes × 5 états : densité, ouvertures, numéro, aucune salle vide', () => {
  let rooms = 0;
  for (let i = 0; i < 30; i++) {
    const level = levelFor(i), seed = `st${i}`;
    const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
    const owners = floorOwners(level);
    for (const themeId of THEME_IDS) {
      const theme = getTheme(themeId);
      const functions = assignFunctions(level, theme, seed);
      const water = waterCells(level, theme, functions, seed);
      for (const state of STATE_IDS) {
        const { props } = layout(level, seed, themeId, state);
        const seen = new Set<string>();
        for (const p of props) {
          for (const c of cellsOf(p)) {
            const k = pointKey(c);
            expect(seen.has(k), `${seed} ${themeId} ${state} : chevauchement en ${k}`).toBe(false);
            seen.add(k);
          }
        }
        for (const room of level.rooms) {
          rooms++;
          const where = `${seed} ${themeId} ${state} salle ${room.id}`;
          const cells = shapeCells(room.shape);
          const openings = openingsOf(room, owners);
          const label = labelCells(room, 0);
          const nearOpening = new Set<string>();
          for (const o of openings) {
            nearOpening.add(pointKey(o));
            for (const [dx, dy] of N4) nearOpening.add(pointKey({ x: o.x + dx, y: o.y + dy }));
          }
          const strictLabel = labelCells(room);
          const free = cells.filter((c) => {
            const k = pointKey(c);
            return !partial.has(k) && !nearOpening.has(k) && !strictLabel.has(k) && !water.has(k);
          }).length;
          const mine = props.filter((p) => p.roomId === room.id);
          const openingKeys = new Set(openings.map(pointKey));
          for (const p of mine) {
            for (const c of cellsOf(p)) {
              const k = pointKey(c);
              expect(label.has(k), `${where} : ${p.prop} sur le numéro`).toBe(false);
              expect(openingKeys.has(k), `${where} : ${p.prop} sur une ouverture`).toBe(false);
              if (free > 0) expect(nearOpening.has(k), `${where} : ${p.prop} aux abords d'une ouverture`).toBe(false);
            }
          }
          // passage entre les ouvertures
          const pass = new Set(cells.map(pointKey).filter((k) => !partial.has(k) || openingKeys.has(k)));
          const comps = (ps: Set<string>) => {
            const done = new Set<string>();
            let n = 0;
            for (const o of openings) {
              const k0 = pointKey(o);
              if (done.has(k0) || !ps.has(k0)) continue;
              n++;
              done.add(k0);
              const stack = [o];
              while (stack.length) {
                const c = stack.pop()!;
                for (const [dx, dy] of N4) {
                  const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
                  if (ps.has(k) && !done.has(k)) { done.add(k); stack.push(q); }
                }
              }
            }
            return n;
          };
          const n0 = comps(pass);
          for (const p of mine) for (const c of cellsOf(p)) pass.delete(pointKey(c));
          expect(comps(pass), `${where} : ouvertures séparées`).toBe(n0);
          // densité (hors éléments fill et gravats)
          const fn = theme.functions.find((f) => f.id === functions.get(room.id));
          const fillProps = new Set<string>();
          for (const r of fn?.recipe ?? []) {
            for (let q: string | undefined = r.count === 'fill' ? r.prop : undefined; q; q = PROP_FOOTPRINT[q]!.smaller) fillProps.add(q);
          }
          const counted = mine.filter((p) => !fillProps.has(baseOf(p.prop)) && p.prop !== 'rubble');
          const cover = counted.reduce((s, p) => s + p.w * p.h, 0);
          const maxFoot = Math.max(0, ...counted.map((p) => p.w * p.h));
          expect(cover, `${where} : densité`).toBeLessThanOrEqual(DECOR_DENSITY * free + maxFoot);
          // aucune salle vide si elle a de la place
          if (fn && fn.recipe.length > 0 && mine.every((p) => p.prop === 'rubble')) {
            expect(anyFits(level, room.id, mine, state, themeId, seed), `${where} (${fn.id}) vide`).toBe(false);
          }
        }
      }
    }
  }
  expect(rooms).toBeGreaterThan(10000);
}, 240_000);
