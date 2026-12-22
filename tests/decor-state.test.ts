import { describe, expect, test } from 'vitest';
import { pointKey, type Point } from '../src/core/geometry';
import type { GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { shapeBounds, shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { assignFunctions } from '../src/decor/assign';
import { STATE_IDS, THEME_IDS, type StateId, type ThemeId } from '../src/decor/ids';
import { labelCells } from '../src/decor/label';
import { floorOwners, openingsOf } from '../src/decor/openings';
import { floodLevels, type FloodLevels } from '../src/decor/flood';
import { DECOR_DENSITY, PROP_FOOTPRINT, placeDecor, placeItem, RoomPlacer, STACKS_DENSITY, STACKS_MIN_SIDE, stateRecipe, touchedCells, type PlacedProp } from '../src/decor/place';
import { applyStateEffects, KEEP_RATE } from '../src/decor/stateEffects';
import { PROP_TAG } from '../src/decor/tags';
import { getTheme } from '../src/decor/themes';
import type { PropId } from '../src/decor/types';
import { waterCells } from '../src/decor/water';
import { webZones } from '../src/decor/webs';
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
/** Plan `st<i>` tout juste généré (jamais passé au décor). */
const freshLevel = (i: number): Level =>
  generate(normalizeParams({ seed: `st${i}`, roomCount: (i % 14) + 4, roomShapes: SHAPES[i % SHAPES.length]! })).levels[0]!;
function levelFor(i: number): Level {
  let lv = LEVELS.get(i);
  if (!lv) {
    lv = freshLevel(i);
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

  test('stocks : restes à l\'abandon et en araignées, normaux en inondé ; retirés en Occupé', () => {
    const level = levelFor(5), seed = 'st5';
    const flooded = layout(level, seed, 'mine', 'flooded').props.filter((p) => PROP_TAG[p.prop] === 'stock');
    expect(flooded.length).toBeGreaterThan(0);
    for (const p of flooded) expect(p.prop).not.toMatch(/-(remnant|full)$/);
    for (const state of ['ruined', 'webs'] as const) {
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
            expect(p.lit, `${themeId} ${state} ${p.prop}`).toBe(state === 'active' || state === 'occupied' || state === 'blockade');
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
function anyFits(level: Level, roomId: number, props: readonly PlacedProp[], state: StateId, themeId: ThemeId, seed: string, cocoons: ReadonlySet<string> | undefined, keepFree: ReadonlySet<string>): boolean {
  const env = envOf(level, seed, themeId);
  const room = level.rooms.find((r) => r.id === roomId)!;
  const fn = env.theme.functions.find((f) => f.id === env.functions.get(roomId));
  if (!fn) return false;
  const occupied = new Set<string>();
  for (const p of props) for (const c of cellsOf(p)) occupied.add(pointKey(c));
  // recette de l'état, puis recette d'origine (comme le repli)
  for (const item of [...stateRecipe(fn.recipe, state), ...fn.recipe]) {
    if (state === 'occupied' && PROP_TAG[item.prop] === 'stock') continue;
    const pl = new RoomPlacer(level, room, new Rng('fits'), env.partial, floorOwners(level), false,
      env.water, occupied, keepFree, { existing: props, cocoons, dryAccess: fn.water === 'dock' || fn.water === 'bath' });
    placeItem(pl, item, 1, () => true);
    if (pl.out.length > 0) return true;
  }
  return false;
}

test('balayage 30 seeds × tous les thèmes et sans thème × tous les états : densité, ouvertures, numéro, aucune salle vide', () => {
  let rooms = 0;
  for (let i = 0; i < 30; i++) {
    const level = levelFor(i), seed = `st${i}`;
    const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
    const owners = floorOwners(level);
    for (const themeId of [...THEME_IDS, 'none'] as const) {
      const theme = themeId === 'none' ? null : getTheme(themeId);
      const functions = theme ? assignFunctions(level, theme, seed) : new Map<number, string>();
      const water = theme ? waterCells(level, theme, functions, seed) : new Set<string>();
      for (const state of STATE_IDS) {
        const { props, labels: moved, webs } = layout(level, seed, themeId, state);
        const cocoons = webs ? new Set([...(webs.lair?.cocoons ?? []), ...webs.sheets.flatMap(s => s.cocoons)]
          .map(c => pointKey({ x: Math.floor(c.x), y: Math.floor(c.y) }))) : undefined;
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
          // numéro déplacé par les travées d'une grande bibliothèque : ses cases (sans marge) restent libres
          const movedLabel = moved.get(room.id);
          const label = movedLabel ? new Set(touchedCells(movedLabel).map(pointKey)) : labelCells(room, 0);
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
              // une embarcation peut accoster aux abords d'une ouverture : l'eau ne sert pas au passage
              const moored = p.prop.startsWith('moored-boat') && water.has(k);
              if (free > 0 && !moored) expect(nearOpening.has(k), `${where} : ${p.prop} aux abords d'une ouverture`).toBe(false);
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
          const fn = theme?.functions.find((f) => f.id === functions.get(room.id));
          const fillProps = new Set<string>();
          for (const r of fn?.recipe ?? []) {
            for (let q: string | undefined = r.count === 'fill' ? r.prop : undefined; q; q = PROP_FOOTPRINT[q]!.smaller) fillProps.add(q);
          }
          const counted = mine.filter((p) => !fillProps.has(baseOf(p.prop)) && p.prop !== 'rubble');
          const cover = counted.reduce((s, p) => s + p.w * p.h, 0);
          const maxFoot = Math.max(0, ...counted.map((p) => p.w * p.h));
          // grande bibliothèque dont l'état garde la règle `stacks` : les rayonnages vont jusqu'à STACKS_DENSITY
          const rb = shapeBounds(room.shape);
          const stacked = fn !== undefined && stateRecipe(fn.recipe, state).some((r) => r.rule === 'stacks') && Math.min(rb.w, rb.h) >= STACKS_MIN_SIDE;
          expect(cover, `${where} : densité`).toBeLessThanOrEqual((stacked ? STACKS_DENSITY : DECOR_DENSITY) * free + maxFoot);
          // aucune salle vide si elle a de la place
          if (fn && fn.recipe.length > 0 && mine.every((p) => p.prop === 'rubble')) {
            expect(anyFits(level, room.id, mine, state, themeId as ThemeId, seed, cocoons, movedLabel ? label : new Set()), `${where} (${fn.id}) vide`).toBe(false);
          }
        }
      }
    }
  }
  expect(rooms).toBeGreaterThan(10000);
}, 240_000);

// ---------------------------------------------------------------------------------------------------------------
// Ajouts d'état (spec lieux et états §7, §8 et §11 points 2 et 7)

const SIDE_VEC = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] } as const;

/** Cases de sol (salles, couloirs, portes). */
const floorOf = (level: Level): Set<string> => new Set(floorOwners(level).keys());

describe('fissures (À l\'abandon)', () => {
  test('environ une pour 6 cases libres, chacune dans sa case, jamais sur le numéro ni deux fois la même case', () => {
    let cracks = 0, free = 0;
    for (let i = 0; i < 12; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
      const doors = new Set(level.doors.map((d) => pointKey(d.at)));
      const labels = new Set<string>();
      for (const r of level.rooms) for (const k of labelCells(r, 0)) labels.add(k);
      const cells = new Set<string>();
      for (const r of level.rooms) for (const c of shapeCells(r.shape)) cells.add(pointKey(c));
      for (const c of level.corridors) for (const p of c.cells) cells.add(pointKey(p));
      free += [...cells].filter((k) => !partial.has(k) && !labels.has(k) && !doors.has(k)).length;
      for (const themeId of ['none', 'mine'] as const) {
        const out = layout(level, seed, themeId, 'ruined').cracks;
        if (themeId === 'mine') cracks += out.length;
        const seen = new Set<string>();
        for (const c of out) {
          const k = `${c.x},${c.y}`;
          expect(seen.has(k), `${seed} ${k} deux fois`).toBe(false);
          seen.add(k);
          expect(cells.has(k), `${seed} ${k} hors du sol`).toBe(true);
          expect(labels.has(k), `${seed} ${k} sur le numéro`).toBe(false);
          expect(partial.has(k) || doors.has(k), `${seed} ${k}`).toBe(false);
          const n = (c.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
          expect(n.length).toBeGreaterThan(3);
          for (let j = 0; j < n.length; j += 2) {
            expect(n[j]!, `${seed} ${k} ${c.d}`).toBeGreaterThanOrEqual(c.x);
            expect(n[j]!, `${seed} ${k} ${c.d}`).toBeLessThanOrEqual(c.x + 1);
            expect(n[j + 1]!, `${seed} ${k} ${c.d}`).toBeGreaterThanOrEqual(c.y);
            expect(n[j + 1]!, `${seed} ${k} ${c.d}`).toBeLessThanOrEqual(c.y + 1);
          }
        }
      }
    }
    expect(cracks / free).toBeGreaterThan(1 / 8);
    expect(cracks / free).toBeLessThan(1 / 4.5);
  });

  test('seulement à l\'abandon', () => {
    const level = levelFor(2);
    for (const state of STATE_IDS) {
      if (state !== 'ruined') expect(layout(level, 'st2', 'mine', state).cracks, state).toEqual([]);
    }
  });
});

describe('éboulis (À l\'abandon)', () => {
  test('un par plan, dans un couloir d\'au moins 4 cases, au plus 3 cases droites, passage le long d\'une paroi', () => {
    let found = 0, eligible = 0;
    for (let i = 0; i < 30; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const floor = floorOf(level);
      const rf = layout(level, seed, 'none', 'ruined').rockfall;
      if (level.corridors.some((c) => c.cells.length >= 6)) eligible++;
      expect(layout(level, seed, 'mine', 'ruined').rockfall).toEqual(rf);
      if (!rf) continue;
      found++;
      const cor = level.corridors.find((c) => c.id === rf.corridorId)!;
      expect(cor.cells.length).toBeGreaterThanOrEqual(4);
      const mine = new Set(cor.cells.map(pointKey));
      expect(rf.cells.length).toBeGreaterThanOrEqual(1);
      expect(rf.cells.length).toBeLessThanOrEqual(3);
      const horizontal = rf.back === 'n' || rf.back === 's';
      const [bx, by] = SIDE_VEC[rf.back];
      rf.cells.forEach((c, j) => {
        expect(mine.has(pointKey(c)), seed).toBe(true);
        if (j > 0) expect([c.x - rf.cells[j - 1]!.x, c.y - rf.cells[j - 1]!.y]).toEqual(horizontal ? [1, 0] : [0, 1]);
        // les pierres contre une paroi, le passage le long de l'autre côté
        expect(floor.has(`${c.x + bx},${c.y + by}`), seed).toBe(false);
        // jamais sur une porte ni contre une salle : le passage reste ouvert à ses deux bouts
        expect(level.doors.some((d) => d.at.x === c.x && d.at.y === c.y), seed).toBe(false);
      });
    }
    expect(found).toBeGreaterThan(eligible * 0.8);
  });

  test('seulement à l\'abandon', () => {
    for (const state of STATE_IDS) if (state !== 'ruined') expect(layout(levelFor(4), 'st4', 'none', state).rockfall, state).toBeNull();
  });
});

describe('Occupé par des monstres', () => {
  test('camps : un feu entouré de couchages en fourrure, environ une salle sur 8, dans les plus grandes', () => {
    let camps = 0, expected = 0;
    for (let i = 0; i < 20; i++) {
      const level = levelFor(i), seed = `st${i}`;
      for (const themeId of ['none', 'mine', 'castle'] as const) {
        const { props } = layout(level, seed, themeId, 'occupied');
        const fires = props.filter((p) => p.prop === 'campfire');
        camps += fires.length;
        expected += Math.max(1, Math.round(level.rooms.length / 8));
        const sizes = [...level.rooms].map((r) => shapeCells(r.shape).length).sort((a, b) => b - a);
        for (const f of fires) {
          expect(f.lit, seed).toBe(true);
          const room = level.rooms.find((r) => r.id === f.roomId)!;
          // parmi les plus grandes salles
          expect(shapeCells(room.shape).length, `${seed} ${themeId}`).toBeGreaterThanOrEqual(sizes[Math.min(sizes.length - 1, 5)]!);
          const beds = props.filter((p) => p.prop === 'fur-bedroll' && p.roomId === f.roomId
            && Math.abs(p.x + p.w / 2 - f.x - 0.5) + Math.abs(p.y + p.h / 2 - f.y - 0.5) <= 3.5);
          expect(beds.length, `${seed} ${themeId} salle ${f.roomId}`).toBeGreaterThanOrEqual(1);
        }
        expect(fires.length, `${seed} ${themeId}`).toBeLessThanOrEqual(Math.max(1, Math.round(level.rooms.length / 8)));
      }
    }
    expect(camps / expected).toBeGreaterThan(0.85);
  });

  test('butin : les salles pillées en reçoivent, y compris celles dont la recette n\'a que des stocks', () => {
    let rooms = 0;
    for (let i = 0; i < 20; i++) {
      const level = levelFor(i), seed = `st${i}`;
      for (const themeId of THEME_IDS) {
        const env = envOf(level, seed, themeId);
        const placed = placeDecor(level, env.theme, env.functions, [], env.water, seed, env.partial, 'occupied');
        const { props } = layout(level, seed, themeId, 'occupied');
        for (const id of new Set(placed.filter((p) => PROP_TAG[p.prop] === 'stock').map((p) => p.roomId))) {
          rooms++;
          expect(props.some((p) => p.prop === 'loot' && p.roomId === id), `${seed} ${themeId} salle ${id}`).toBe(true);
        }
      }
    }
    expect(rooms).toBeGreaterThan(100);
    // salle 4 de la mine `mine-a` : dépôt de minerai, recette de stocks seulement (revue de la tâche 2)
    const level = generate(normalizeParams({ seed: 'mine-a' })).levels[0]!;
    const props = layout(level, 'mine-a', 'mine', 'occupied').props;
    for (const room of level.rooms) {
      const before = layout(level, 'mine-a', 'mine', 'active').props.filter((p) => p.roomId === room.id);
      if (before.length > 0) expect(props.some((p) => p.roomId === room.id), `salle ${room.id}`).toBe(true);
    }
  });

  test('os épars, et deux portes barricadées sans toucher aux portes', () => {
    let bones = 0;
    for (let i = 0; i < 15; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const floor = floorOf(level);
      for (const themeId of ['none', 'crypt'] as const) {
        const out = layout(level, seed, themeId, 'occupied');
        bones += out.props.filter((p) => p.prop === 'bones').length;
        const bars = out.marks.filter((m) => m.kind === 'barricade');
        const eligible = level.doors.filter((d) => !d.outside && !d.passage && d.kind !== 'secret'
          && N4.some(([dx, dy]) => level.rooms.some((r) => shapeCells(r.shape).some((c) => c.x === d.at.x + dx && c.y === d.at.y + dy))));
        expect(bars.length, seed).toBe(Math.min(2, eligible.length));
        expect(new Set(bars.map((m) => m.doorId)).size).toBe(bars.length);
        const taken = new Set(out.props.flatMap((p) => cellsOf(p).map(pointKey)));
        for (const m of bars) {
          const door = level.doors.find((d) => d.id === m.doorId)!;
          const [dx, dy] = SIDE_VEC[m.dir];
          // devant la porte, dans la salle, la porte du côté `dir`
          expect({ x: m.at.x + dx, y: m.at.y + dy }, seed).toEqual(door.at);
          expect(floor.has(pointKey(m.at))).toBe(true);
          const room = level.rooms.find((r) => r.id === m.roomId)!;
          expect(shapeCells(room.shape).some((c) => c.x === m.at.x && c.y === m.at.y)).toBe(true);
          // l'ouverture reste libre
          expect(taken.has(pointKey(m.at)), seed).toBe(false);
        }
        // la barricade est une marque : les portes du niveau ne changent pas
        expect(level.doors, seed).toEqual(freshLevel(i).doors);
        // devant une porte dont la case n'est ni sous le numéro ni partielle, quand il y en a
        const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
        const good = (at: Point, roomId: number) => {
          const room = level.rooms.find((r) => r.id === roomId)!;
          return !labelCells(room).has(pointKey(at)) && !partial.has(pointKey(at));
        };
        const goodDoors = eligible.filter((d) => N4.some(([dx, dy]) => {
          const at = { x: d.at.x + dx, y: d.at.y + dy };
          const room = level.rooms.find((r) => shapeCells(r.shape).some((c) => c.x === at.x && c.y === at.y));
          return room !== undefined && good(at, room.id);
        }));
        expect(bars.filter((m) => good(m.at, m.roomId!)).length, seed).toBe(Math.min(2, goodDoors.length));
      }
    }
    expect(bones).toBeGreaterThan(15);
  });

  test('pas de camp, de butin ni de barricade hors de l\'état Occupé', () => {
    const level = levelFor(6);
    for (const state of STATE_IDS) {
      if (state === 'occupied') continue;
      const out = layout(level, 'st6', 'mine', state);
      expect(out.props.some((p) => ['campfire', 'fur-bedroll', 'loot'].includes(p.prop)), state).toBe(false);
      expect(out.marks.filter((m) => m.kind === 'barricade'), state).toEqual([]);
    }
  });
});

test('araignées : des os dans les salles envahies', () => {
  let inWebbed = 0;
  for (let i = 0; i < 10; i++) {
    const level = levelFor(i), seed = `st${i}`;
    const zones = webZones(level, seed);
    const webbed = new Set([...zones.rooms, ...(zones.lair === null ? [] : [zones.lair])]);
    const before = layout(level, seed, 'castle', 'active').props.filter((p) => p.prop === 'bones').length;
    const props = layout(level, seed, 'castle', 'webs').props.filter((p) => p.prop === 'bones');
    inWebbed += props.filter((p) => webbed.has(p.roomId)).length;
    expect(props.length, seed).toBeGreaterThanOrEqual(Math.min(before, 1));
  }
  expect(inWebbed).toBeGreaterThan(10);
});

describe('En activité', () => {
  test('torches murales sur les murs des salles et des couloirs, hors objets, numéro et ouvertures', () => {
    let inRooms = 0, inCorridors = 0;
    for (let i = 0; i < 12; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const floor = floorOf(level);
      const owners = floorOwners(level);
      const out = layout(level, seed, 'castle', 'active');
      const taken = new Set(out.props.flatMap((p) => cellsOf(p).map(pointKey)));
      for (const m of out.marks) {
        expect(m.kind).toBe('torch');
        const [dx, dy] = SIDE_VEC[m.dir];
        expect(floor.has(pointKey(m.at)), seed).toBe(true);
        expect(floor.has(`${m.at.x + dx},${m.at.y + dy}`), `${seed} ${pointKey(m.at)} ${m.dir} : pas un mur`).toBe(false);
        expect(taken.has(pointKey(m.at)), seed).toBe(false);
        if (m.roomId !== undefined) {
          inRooms++;
          const room = level.rooms.find((r) => r.id === m.roomId)!;
          expect(labelCells(room).has(pointKey(m.at)), seed).toBe(false);
          for (const o of openingsOf(room, owners)) expect(Math.abs(o.x - m.at.x) + Math.abs(o.y - m.at.y), seed).toBeGreaterThan(1);
        } else inCorridors++;
      }
    }
    expect(inRooms).toBeGreaterThan(30);
    expect(inCorridors).toBeGreaterThan(10);
  });

  test('pas de torche sans thème, décor décoché, ni hors de l\'état En activité', () => {
    const level = levelFor(3);
    expect(layout(level, 'st3', 'none', 'active').marks).toEqual([]);
    const off = decorLayout(level, normalizeRender({ theme: 'castle', decor: false }), 'st3', { pillars: [], functionOverrides: new Map(), geom: buildGeometry(level) });
    expect(off.marks).toEqual([]);
    for (const state of ['ruined', 'webs', 'flooded'] as const) expect(layout(level, 'st3', 'castle', state).marks, state).toEqual([]);
  });

  test('mine : les wagonnets sont orientés sur de courts rails', () => {
    let carts = 0, railed = 0;
    for (let i = 0; i < 20; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const out = layout(level, seed, 'mine', 'active');
      const taken = new Map<string, string>();
      for (const p of out.props) for (const c of cellsOf(p)) taken.set(pointKey(c), p.prop);
      for (const cart of out.props.filter((p) => p.prop === 'minecart')) {
        carts++;
        const rail = out.rails.find((r) => r.cells.some((c) => c.x === cart.x && c.y === cart.y));
        if (!rail) continue;
        railed++;
        expect(rail.horizontal, seed).toBe(cart.rot === 90 || cart.rot === 270);
        expect(rail.cells.length).toBeGreaterThanOrEqual(2);
        expect(rail.cells.length).toBeLessThanOrEqual(5);
        rail.cells.forEach((c, j) => {
          if (j > 0) expect([c.x - rail.cells[j - 1]!.x, c.y - rail.cells[j - 1]!.y]).toEqual(rail.horizontal ? [1, 0] : [0, 1]);
          const k = pointKey(c);
          if (c.x !== cart.x || c.y !== cart.y) expect(taken.has(k), `${seed} rail sous ${taken.get(k)}`).toBe(false);
        });
      }
      // les torches évitent les rails
      const railCells = new Set(out.rails.flatMap((r) => r.cells.map(pointKey)));
      for (const m of out.marks) expect(railCells.has(pointKey(m.at)), `${seed} torche sur un rail`).toBe(false);
      for (const state of STATE_IDS) if (state !== 'active') expect(layout(level, seed, 'mine', state).rails, state).toEqual([]);
      expect(layout(level, seed, 'dwarf', 'active').rails).toEqual([]);
    }
    expect(carts).toBeGreaterThan(10);
    expect(railed / carts).toBeGreaterThan(0.7);
  });
});

test('Occupé : un objet central unique (télescope) n\'est jamais multiplié, même repoussé contre les murs', () => {
  const level = levelOf([{ x: 2, y: 2, w: 16, h: 14 }], [[{ x: 0, y: 8 }, { x: 1, y: 8 }]], []);
  const wizard = getTheme('wizard');
  for (let s = 0; s < 10; s++) {
    for (const state of STATE_IDS) {
      const props = placeDecor(level, wizard, new Map([[0, 'observatory']]), [], new Set(), `o${s}`, undefined, state);
      expect(props.filter((p) => p.prop === 'telescope').length, `o${s} ${state}`).toBeLessThanOrEqual(1);
    }
  }
});

test('page de salle : eau, marques, fissures et rails des seules cases de la page', () => {
  const level = levelFor(9), seed = 'st9';
  const tiers = floodLevels(level);
  const deep = level.rooms.find((r) => tiers.rooms.get(r.id) === 3)!;
  let wet = 0;
  for (const room of [level.rooms[0]!, deep]) for (const state of ['active', 'ruined', 'occupied', 'flooded'] as const) {
    const filter = new Set(shapeCells(room.shape).map(pointKey));
    const opts = normalizeRender({ theme: 'mine', state });
    const full = decorLayout(level, opts, seed, { pillars: [], functionOverrides: new Map(), geom: buildGeometry(level) });
    const part = decorLayout(level, opts, seed, { pillars: [], functionOverrides: new Map(), geom: buildGeometry(level, filter), floorFilter: filter });
    // eau de l'état, fissures, torches et barricades : rien d'une autre salle
    for (const k of part.flood.keys()) expect(filter.has(k), k).toBe(true);
    expect([...part.flood]).toEqual([...full.flood].filter(([k]) => filter.has(k)));
    wet += part.flood.size;
    for (const m of part.marks) expect(filter.has(pointKey(m.at))).toBe(true);
    expect(part.marks).toEqual(full.marks.filter((m) => filter.has(pointKey(m.at))));
    expect(part.cracks).toEqual(full.cracks.filter((c) => filter.has(`${c.x},${c.y}`)));
    expect(part.rails).toEqual(full.rails.filter((r) => r.cells.every((c) => filter.has(pointKey(c)))));
  }
  expect(wet).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------------------------------------------
// Inondé (spec lieux et états §7 « Eau » et §11 point 4)

/** Distance de marche de chaque case de sol depuis l'entrée (porte extérieure et salle d'entrée). */
function walk(level: Level): Map<string, number> {
  const floor = floorOf(level);
  const start = [
    ...level.doors.filter((d) => d.outside).map((d) => d.at),
    ...level.rooms.filter((r) => r.role === 'entrance').flatMap((r) => shapeCells(r.shape)),
  ];
  const dist = new Map<string, number>(start.map((c) => [pointKey(c), 0]));
  const queue = [...start];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]!;
    for (const [dx, dy] of N4) {
      const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
      if (!floor.has(k) || dist.has(k)) continue;
      dist.set(k, dist.get(pointKey(c))! + 1);
      queue.push(q);
    }
  }
  return dist;
}

/** Paliers et distances moyennes des salles (hors cour) et des couloirs. */
function zones(level: Level, tiers: FloodLevels): { d: number; tier: number; what: string }[] {
  const dist = walk(level);
  const mean = (cells: readonly Point[]) => cells.reduce((s, c) => s + (dist.get(pointKey(c)) ?? 0), 0) / cells.length;
  return [
    ...level.rooms.filter((r) => !r.court).map((r) => ({ d: mean(shapeCells(r.shape)), tier: tiers.rooms.get(r.id)!, what: `salle ${r.id}` })),
    ...level.corridors.map((c) => ({ d: mean(c.cells), tier: tiers.corridors.get(c.id)!, what: `couloir ${c.id}` })),
  ];
}

describe('Inondé', () => {
  test('paliers : croissent avec la distance de marche ; entrée sèche ou en flaques ; salles du fond noyées', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 30; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const tiers = floodLevels(level);
      const zs = zones(level, tiers);
      for (const z of zs) {
        expect([0, 1, 2, 3], `${seed} ${z.what}`).toContain(z.tier);
        seen.add(z.tier);
      }
      for (const a of zs) for (const b of zs) if (a.d < b.d) expect(a.tier, `${seed} ${a.what} / ${b.what}`).toBeLessThanOrEqual(b.tier);
      for (const r of level.rooms.filter((q) => q.role === 'entrance')) expect(tiers.rooms.get(r.id), seed).toBeLessThanOrEqual(1);
      const rooms = zs.filter((z) => z.what.startsWith('salle'));
      const far = Math.max(...rooms.map((z) => z.d));
      for (const z of rooms) if (z.d === far) expect(z.tier, `${seed} ${z.what}`).toBe(3);
      for (const r of level.rooms.filter((q) => q.court)) expect(tiers.rooms.get(r.id)).toBe(0);
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });

  test('eau par case : palier de sa salle ou de son couloir, sans doubler l\'eau du lieu', () => {
    for (let i = 0; i < 12; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const tiers = floodLevels(level);
      for (const themeId of ['none', 'sewer', 'mine'] as const) {
        const out = layout(level, seed, themeId, 'flooded');
        expect(out.flood.size, `${seed} ${themeId}`).toBeGreaterThan(0);
        // l'eau du lieu ne change pas, et l'eau de l'état ne la recouvre pas
        expect([...out.water].sort()).toEqual([...layout(level, seed, themeId, 'active').water].sort());
        for (const k of out.water) expect(out.flood.has(k), `${seed} ${themeId} ${k}`).toBe(false);
        for (const room of level.rooms) {
          for (const c of shapeCells(room.shape)) {
            const k = pointKey(c);
            if (!out.water.has(k)) expect(out.flood.get(k) ?? 0, `${seed} ${themeId} ${k}`).toBe(tiers.rooms.get(room.id));
          }
        }
      }
      for (const state of STATE_IDS) if (state !== 'flooded') expect(layout(level, seed, 'sewer', state).flood.size, state).toBe(0);
    }
  });

  test('objets : à demi immergés au palier 2, sous l\'eau au palier 3 ; débris flottants au palier 3, hors des ouvertures', () => {
    let half = 0, full = 0, debris = 0;
    for (let i = 0; i < 20; i++) {
      const level = levelFor(i), seed = `st${i}`;
      const tiers = floodLevels(level);
      const owners = floorOwners(level);
      for (const themeId of ['mine', 'castle', 'sewer'] as const) {
        const { props } = layout(level, seed, themeId, 'flooded');
        for (const p of props) {
          const tier = tiers.rooms.get(p.roomId)!;
          if (p.prop === 'flotsam') {
            debris++;
            expect(tier, `${seed} ${themeId}`).toBe(3);
            expect(p.submerged).toBeUndefined();
            const room = level.rooms.find((r) => r.id === p.roomId)!;
            const openings = new Set(openingsOf(room, owners).map(pointKey));
            expect(openings.has(pointKey(p)), `${seed} ${themeId} débris sur une ouverture`).toBe(false);
            continue;
          }
          expect(p.submerged, `${seed} ${themeId} ${p.prop} palier ${tier}`).toBe(tier === 2 ? 'half' : tier === 3 ? 'full' : undefined);
          if (p.submerged === 'half') half++;
          if (p.submerged === 'full') full++;
        }
        for (const state of STATE_IDS) {
          if (state === 'flooded') continue;
          const other = layout(level, seed, themeId, state).props;
          expect(other.some((p) => p.submerged !== undefined || p.prop === 'flotsam'), `${seed} ${themeId} ${state}`).toBe(false);
        }
      }
      expect(layout(level, seed, 'none', 'flooded').props).toEqual([]);
    }
    expect(half).toBeGreaterThan(30);
    expect(full).toBeGreaterThan(30);
    expect(debris).toBeGreaterThan(20);
  });
});

test('En activité : braseros d’appoint allumés dans les fonctions prévues', () => {
  let rooms = 0, lit = 0;
  for (let i = 0; i < 15; i++) {
    const level = levelFor(i), seed = `st${i}`;
    for (const themeId of ['mine', 'castle', 'elven'] as const) {
      const { theme, functions, water, partial } = envOf(level, seed, themeId);
      const before = new Set(placeDecor(level, theme, functions, [], water, seed, partial, 'active')
        .filter((p) => p.prop === 'brazier').map((p) => p.roomId));
      const { props } = layout(level, seed, themeId, 'active');
      for (const p of props.filter((q) => q.prop === 'brazier')) expect(p.lit, `${seed} ${themeId}`).not.toBe(false);
      for (const room of level.rooms) {
        const has = props.some((p) => p.prop === 'brazier' && p.roomId === room.id);
        if (!theme.functions.find(f => f.id === functions.get(room.id))?.brazier) {
          if (!before.has(room.id)) expect(has, `${seed} ${themeId} salle ${room.id}`).toBe(false);
          continue;
        }
        rooms++;
        if (has) lit++;
      }
    }
  }
  // les salles pleines (stocks débordants, limite de densité) n'en reçoivent pas
  expect(lit / rooms).toBeGreaterThan(0.2);
});
