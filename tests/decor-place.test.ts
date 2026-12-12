import { expect, test } from 'vitest';
import { pointKey, type Point } from '../src/core/geometry';
import type { GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { assignFunctions } from '../src/decor/assign';
import { THEME_IDS } from '../src/decor/ids';
import { floorOwners, openingsOf, roomOpenings } from '../src/decor/openings';
import { DECOR_DENSITY, PROP_FOOTPRINT, placeDecor, RoomPlacer, type PlacedProp } from '../src/decor/place';
import { Rng } from '../src/core/rng';
import type { PropId, RoomFunction } from '../src/decor/types';
import { getTheme } from '../src/decor/themes';
import { waterCells } from '../src/decor/water';
import { buildGeometry } from '../src/render/geometry';
import { labelRect } from '../src/render/parts/labels';
import { pillarCenters, roomHasPillars } from '../src/render/parts/pillars';
import { levelOf } from './helpers';

const SHAPES: readonly GenerationParams['roomShapes'][] = ['rect', 'varied', 'caves', 'cavern', 'mixed'];
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

const cellsOf = (p: PlacedProp): Point[] => {
  const out: Point[] = [];
  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) out.push({ x, y });
  return out;
};

/** Nombre de composantes (4-connexes, dans `pass`) qui contiennent au moins une ouverture. */
function openingComponents(openings: readonly Point[], pass: ReadonlySet<string>): number {
  const seen = new Set<string>();
  let n = 0;
  for (const o of openings) {
    const k0 = pointKey(o);
    if (seen.has(k0) || !pass.has(k0)) continue;
    n++;
    const stack = [o];
    seen.add(k0);
    while (stack.length) {
      const c = stack.pop()!;
      for (const [dx, dy] of N4) {
        const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
        if (pass.has(k) && !seen.has(k)) { seen.add(k); stack.push(q); }
      }
    }
  }
  return n;
}

function planOf(i: number) {
  const params = normalizeParams({ seed: `p${i}`, roomCount: (i % 40) + 1, roomShapes: SHAPES[i % SHAPES.length]! });
  const level = generate(params).levels[0]!;
  const themeId = THEME_IDS[i % THEME_IDS.length]!;
  const theme = getTheme(themeId);
  const seed = params.seed;
  const functions = assignFunctions(level, theme, seed);
  const pillarRooms = i % 2 === 0 ? level.rooms.filter((r) => roomHasPillars(r, level)).map((r) => r.id) : [];
  const water = waterCells(level, theme, functions, seed);
  return { level, theme, seed, functions, pillarRooms, water };
}

/** Une empreinte de la recette (ou sa variante plus petite) tient-elle dans la salle vide ? */
function recipeFits(level: Level, roomId: number, fn: RoomFunction, pillarRooms: readonly number[], water: ReadonlySet<string>, partial: ReadonlySet<string>): boolean {
  const room = level.rooms.find((r) => r.id === roomId)!;
  const placer = () => new RoomPlacer(level, room, new Rng('fits'), partial, floorOwners(level), pillarRooms.includes(roomId), water);
  for (const item of fn.recipe) {
    for (let prop: PropId | undefined = item.prop; prop !== undefined; prop = PROP_FOOTPRINT[prop]!.smaller) {
      const pl = placer();
      if (item.rule === 'row' ? pl.placeRows(prop, 1, () => true) > 0 : pl.candidates(item, prop).some((c) => pl.tryPlace(prop!, c))) return true;
    }
  }
  return false;
}

// 25 plans par thème : les 11 thèmes croisés avec les 5 formes de salles restent couverts (550 plans pesaient sur la suite)
const SWEEP = 25 * THEME_IDS.length;

test('balayage de 25 plans par thème : invariants du placeur', () => {
  // durée du placeur seul : la génération des plans, plus lente sous la charge de la suite, n'est pas comptée
  let placing = 0;
  let total = 0;
  let ringPillarRooms = 0;
  for (let i = 0; i < SWEEP; i++) {
    const { level, theme, seed, functions, pillarRooms, water } = planOf(i);
    const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
    const t0 = performance.now();
    const props = placeDecor(level, theme, functions, pillarRooms, water, seed, partial);
    placing += performance.now() - t0;
    total += props.length;
    const occupied = new Set<string>();
    for (const p of props) {
      for (const c of cellsOf(p)) {
        const k = pointKey(c);
        expect(occupied.has(k), `plan ${i} : chevauchement en ${k}`).toBe(false);
        occupied.add(k);
      }
    }
    const owners = floorOwners(level);
    for (const room of level.rooms) {
      const cells = shapeCells(room.shape);
      const inRoom = new Set(cells.map(pointKey));
      const openings = openingsOf(room, owners);
      const nearOpening = new Set<string>();
      for (const o of openings) {
        nearOpening.add(pointKey(o));
        for (const [dx, dy] of N4) nearOpening.add(pointKey({ x: o.x + dx, y: o.y + dy }));
      }
      const lr = labelRect(room);
      const inLabel = (c: Point) => c.x < lr.x + lr.w + 0.5 && c.x + 1 > lr.x - 0.5 && c.y < lr.y + lr.h + 0.5 && c.y + 1 > lr.y - 0.5;
      const centres = pillarRooms.includes(room.id) ? pillarCenters(room, level) : [];
      // case du centre de chaque pilier : seules elles bloquent le passage
      const pillars = new Set(centres.map(([cx, cy]) => pointKey({ x: Math.floor(cx), y: Math.floor(cy) })));
      // toutes les cases touchées par le disque d'un pilier : le placeur y interdit tout accessoire
      const pillarTouched = new Set<string>();
      if (centres.length > 0 && (room.shape.kind === 'round' || room.shape.kind === 'octagon')) ringPillarRooms++;
      for (const [cx, cy] of centres) {
        for (const x of [Math.floor(cx - 0.25), Math.floor(cx + 0.25)]) {
          for (const y of [Math.floor(cy - 0.25), Math.floor(cy + 0.25)]) pillarTouched.add(pointKey({ x, y }));
        }
      }
      const mine = props.filter((p) => p.roomId === room.id);
      const fn = theme.functions.find((f) => f.id === functions.get(room.id));
      const fnItems = fn?.recipe ?? [];
      // au moins un objet par salle, dès qu'une empreinte de la recette tient dans la salle vide
      if (fn && mine.length === 0) {
        expect(recipeFits(level, room.id, fn, pillarRooms, water, partial), `plan ${i}, salle ${room.id} (${fn.id}) vide`).toBe(false);
      }
      const fillProps = new Set<string>();
      for (const r of fnItems) {
        for (let q: string | undefined = r.count === 'fill' ? r.prop : undefined; q; q = PROP_FOOTPRINT[q]!.smaller) fillProps.add(q);
      }
      for (const p of mine) {
        for (const c of cellsOf(p)) {
          const k = pointKey(c);
          const where = `plan ${i}, salle ${room.id}, ${p.prop} en ${k}`;
          expect(inRoom.has(k), `${where} : hors salle`).toBe(true);
          expect(partial.has(k), `${where} : case partielle`).toBe(false);
          expect(nearOpening.has(k), `${where} : ouverture`).toBe(false);
          expect(inLabel(c), `${where} : cartouche`).toBe(false);
          expect(pillarTouched.has(k), `${where} : pilier`).toBe(false);
          if (p.prop !== 'grate') expect(water.has(k), `${where} : eau`).toBe(false);
        }
      }
      // ouvertures reliées : le décor ne sépare aucune ouverture d'une autre
      const pass = new Set(cells.map(pointKey).filter((k) => !pillars.has(k) && (!partial.has(k) || openings.some((o) => pointKey(o) === k))));
      const before = openingComponents(openings, pass);
      for (const p of mine) for (const c of cellsOf(p)) pass.delete(pointKey(c));
      expect(openingComponents(openings, pass), `plan ${i}, salle ${room.id} : ouvertures séparées`).toBe(before);
      // densité hors éléments fill
      const free = cells.filter((c) => {
        const k = pointKey(c);
        return !partial.has(k) && !nearOpening.has(k) && !inLabel(c) && !pillarTouched.has(k) && !water.has(k);
      }).length;
      const nonFill = mine.filter((p) => !fillProps.has(p.prop));
      const cover = nonFill.reduce((s, p) => s + p.w * p.h, 0);
      const maxFoot = Math.max(0, ...nonFill.map((p) => p.w * p.h));
      expect(cover, `plan ${i}, salle ${room.id} : densité`).toBeLessThanOrEqual(DECOR_DENSITY * free + maxFoot);
    }
  }
  expect(total).toBeGreaterThan(1000);
  expect(ringPillarRooms, 'salles rondes/octogonales à piliers couvertes').toBeGreaterThan(0);
  // 5a : 5 s pour 200 plans, soit 25 ms par plan
  expect(placing).toBeLessThan(25 * SWEEP);
}, 90_000);

test('petites salles : au moins un objet', () => {
  let fits = 0;
  // salles étroites avec une porte : seules quelques cases sont libres
  for (const [w, h] of [[3, 3], [4, 2], [2, 5], [4, 4]] as const) {
    const level = levelOf([{ x: 2, y: 2, w, h }], [[{ x: 0, y: 3 }]], [{ x: 1, y: 3 }]);
    for (const id of THEME_IDS) {
      const theme = getTheme(id);
      for (const fn of theme.functions.filter((f) => f.recipe.length > 0)) {
        if (!recipeFits(level, 0, fn, [], new Set(), new Set())) continue;
        fits++;
        for (const s of ['a', 'b', 'c']) {
          const props = placeDecor(level, theme, new Map([[0, fn.id]]), [], new Set(), s);
          expect(props.length, `${w}×${h} ${id}/${fn.id}/${s}`).toBeGreaterThan(0);
        }
      }
    }
  }
  expect(fits).toBeGreaterThan(20);
  // salle inondée : aucune case sèche, la densité ne doit pas empêcher la grille d'égout
  const level = levelOf([{ x: 2, y: 2, w: 5, h: 4 }], [[{ x: 0, y: 3 }]], [{ x: 1, y: 3 }]);
  const wet = new Set(shapeCells(level.rooms[0]!.shape).map(pointKey));
  const props = placeDecor(level, getTheme('sewer'), new Map([[0, 'collector']]), [], wet, 's');
  expect(props.map((p) => p.prop)).toEqual(['grate']);
});

test('empreintes : tout objet des recettes a une empreinte, variantes connues', () => {
  expect(THEME_IDS).toHaveLength(11);
  for (const id of THEME_IDS) {
    for (const fn of getTheme(id).functions) for (const r of fn.recipe) expect(PROP_FOOTPRINT[r.prop], r.prop).toBeDefined();
  }
  for (const [id, fp] of Object.entries(PROP_FOOTPRINT)) {
    if (fp.smaller) expect(PROP_FOOTPRINT[fp.smaller], `${id} → ${fp.smaller}`).toBeDefined();
  }
});

test('déterminisme', () => {
  for (const i of [3, 17, 42]) {
    const a = planOf(i), b = planOf(i);
    expect(placeDecor(a.level, a.theme, a.functions, a.pillarRooms, a.water, a.seed))
      .toEqual(placeDecor(b.level, b.theme, b.functions, b.pillarRooms, b.water, b.seed));
  }
});

test('changer la fonction de la salle 3 ne change que ses objets', () => {
  let changedSome = 0;
  for (const i of [11, 24, 37, 50, 63, 76]) {
    const { level, theme, seed, functions, pillarRooms } = planOf(i);
    if (!functions.has(3)) continue;
    const others = theme.functions.filter((f) => f.id !== functions.get(3) && f.recipe.length > 0);
    for (const other of others) {
      const changed = new Map(functions).set(3, other.id);
      const a = placeDecor(level, theme, functions, pillarRooms, waterCells(level, theme, functions, seed), seed);
      const b = placeDecor(level, theme, changed, pillarRooms, waterCells(level, theme, changed, seed), seed);
      expect(b.filter((p) => p.roomId !== 3)).toEqual(a.filter((p) => p.roomId !== 3));
      if (JSON.stringify(b.filter((p) => p.roomId === 3)) !== JSON.stringify(a.filter((p) => p.roomId === 3))) changedSome++;
    }
  }
  expect(changedSome).toBeGreaterThan(5);
});

test('nécropole 6×6 et plus : au moins 2 rangées de sarcophages', () => {
  const crypt = getTheme('crypt');
  for (const [w, h] of [[6, 6], [8, 6], [6, 9], [10, 10]] as const) {
    const level = levelOf([{ x: 2, y: 2, w, h }], [[{ x: 0, y: 4 }]], [{ x: 1, y: 4 }]);
    const props = placeDecor(level, crypt, new Map([[0, 'necropolis']]), [], new Set(), 's');
    const sarco = props.filter((p) => p.prop === 'sarcophagus');
    const rows = new Set(sarco.map((p) => (w >= h ? p.y : p.x)));
    expect(rows.size, `${w}×${h}`).toBeGreaterThanOrEqual(2);
  }
});

test('waterCells en sewer : tous les couloirs, aucune roche', () => {
  const sewer = getTheme('sewer');
  for (let i = 0; i < 40; i++) {
    const params = normalizeParams({ seed: `w${i}`, roomCount: 6 + i, roomShapes: SHAPES[i % SHAPES.length]! });
    const level = generate(params).levels[0]!;
    const fns = assignFunctions(level, sewer, params.seed);
    const water = waterCells(level, sewer, fns, params.seed);
    const floor = new Set<string>();
    for (const r of level.rooms) for (const c of shapeCells(r.shape)) floor.add(pointKey(c));
    for (const c of level.corridors) for (const p of c.cells) { floor.add(pointKey(p)); expect(water.has(pointKey(p))).toBe(true); }
    for (const d of level.doors) floor.add(pointKey(d.at));
    for (const k of water) expect(floor.has(k), `w${i} : eau dans la roche en ${k}`).toBe(true);
    // salles à bassin ou inondées : environ la moitié de l'aire
    for (const r of level.rooms) {
      const fn = sewer.functions.find((f) => f.id === fns.get(r.id))!;
      const cells = shapeCells(r.shape);
      const wet = cells.filter((c) => water.has(pointKey(c))).length;
      if (fn.water) expect(wet / cells.length).toBeGreaterThan(0.3);
      else expect(wet).toBe(0);
    }
  }
});

test('waterCells hors sewer : vide sans eau de recette', () => {
  const { level, seed } = planOf(0);
  const dwarf = getTheme('dwarf');
  expect(waterCells(level, dwarf, assignFunctions(level, dwarf, seed), seed).size).toBe(0);
});

test('roomOpenings : cases de la salle qui touchent un sol extérieur', () => {
  const level = levelOf([{ x: 2, y: 2, w: 4, h: 3 }], [[{ x: 0, y: 3 }]], [{ x: 1, y: 3 }]);
  expect(roomOpenings(level, 0)).toEqual([{ x: 2, y: 3 }]);
});
