import { describe, expect, test } from 'vitest';
import { pointKey, type Point, type Rect } from '../src/core/geometry';
import type { GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeBounds, shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { assignFunctions } from '../src/decor/assign';
import { THEME_IDS, type ThemeId } from '../src/decor/ids';
import { floorOwners, openingsOf, roomOpenings } from '../src/decor/openings';
import { DECOR_DENSITY, PROP_FOOTPRINT, placeDecor, RoomPlacer, STACKS_DENSITY, STACKS_MIN_SIDE, type PlacedProp } from '../src/decor/place';
import { Rng } from '../src/core/rng';
import type { PropId, RecipeItem, RoomFunction, Theme } from '../src/decor/types';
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
  const water = waterCells(level, theme, functions, seed, undefined, pillarRooms);
  return { level, theme, seed, functions, pillarRooms, water };
}

/** Une empreinte de la recette (ou sa variante plus petite) tient-elle dans la salle vide ? */
function recipeFits(level: Level, roomId: number, fn: RoomFunction, pillarRooms: readonly number[], water: ReadonlySet<string>, partial: ReadonlySet<string>): boolean {
  const room = level.rooms.find((r) => r.id === roomId)!;
  const placer = () => {
    const pl = new RoomPlacer(level, room, new Rng('fits'), partial, floorOwners(level), pillarRooms.includes(roomId), water,
      undefined, undefined, { dryAccess: fn.water === 'dock' || fn.water === 'bath' });
    if (fn.aisle === true) pl.reserveAisle();
    return pl;
  };
  for (const item of fn.recipe) {
    for (let prop: PropId | undefined = item.prop; prop !== undefined; prop = PROP_FOOTPRINT[prop]!.smaller) {
      const pl = placer();
      if (item.rule === 'row' ? pl.placeRows(prop, 1, () => true) > 0 : pl.candidates(item, prop).some((c) => pl.tryPlace(prop!, c))) return true;
    }
  }
  return false;
}

/**
 * Oracle indépendant du placeur : une empreinte de la recette (ou d'une variante plus petite) tient-elle sur
 * des cases permises (`ban` faux ; l'eau pour la seule grille d'égout) sans séparer les ouvertures, en
 * respectant la règle de pose (`wall` : tout l'arrière contre la paroi ; `corner` : un coin de l'empreinte dans
 * un angle, dos au nord ou au sud ; autres règles : n'importe où, toute rotation) ? Renvoie la pose trouvée.
 */
function footprintFits(
  fn: RoomFunction, cells: readonly Point[], ban: (c: Point) => boolean, water: ReadonlySet<string>,
  openings: readonly Point[], pillars: ReadonlySet<string>, partial: ReadonlySet<string>,
): string | null {
  const ok = new Set(cells.filter((c) => !ban(c)).map(pointKey));
  const full = new Set(cells.map(pointKey).filter((k) => !partial.has(k)));
  const wall = (x: number, y: number) => !full.has(`${x},${y}`);
  const pass = new Set(cells.map(pointKey).filter((k) => !pillars.has(k) && (!partial.has(k) || openings.some((o) => pointKey(o) === k))));
  const before = openingComponents(openings, pass);
  const usesDryPaths = fn.water === 'dock' || fn.water === 'bath';
  const dryBefore = usesDryPaths ? openingComponents(openings, new Set([...pass].filter(k => !water.has(k)))) : 0;
  const accessible = (left: Set<string>, footprint: readonly Point[]): boolean => {
    const queue = openings.filter(o => left.has(pointKey(o)));
    const reached = new Set(queue.map(pointKey));
    for (const p of queue) for (const [dx, dy] of N4) {
      const q = { x: p.x + dx, y: p.y + dy }, key = pointKey(q);
      if (left.has(key) && !reached.has(key)) { reached.add(key); queue.push(q); }
    }
    return footprint.some(p => N4.some(([dx, dy]) => reached.has(pointKey({ x: p.x + dx, y: p.y + dy }))));
  };
  const needsAccess = new Set(['bed', 'bedroll', 'chest', 'desk', 'table', 'table-benches', 'round-table', 'round-table-small',
    'anvil', 'forge', 'cage', 'sarcophagus', 'valve', 'cauldron', 'coins', 'coin-pile', 'table-small', 'leaflet-table-small', 'printing-press', 'hand-press', 'leaflet-table', 'ration-table', 'moored-boat', 'moored-boat-small', 'dock-crane', 'bollard']);
  const xsExtent = Math.max(...cells.map(c => c.x)) - Math.min(...cells.map(c => c.x)) + 1;
  const ysExtent = Math.max(...cells.map(c => c.y)) - Math.min(...cells.map(c => c.y)) + 1;
  const range = (a: number, n: number) => Array.from({ length: n }, (_, j) => a + j);
  for (const item of fn.recipe) {
    for (let prop: PropId | undefined = item.prop; prop; prop = PROP_FOOTPRINT[prop]!.smaller) {
      const fp = PROP_FOOTPRINT[prop]!;
      for (const rot of [0, 90, 180, 270] as const) {
        const [w, h] = rot === 90 || rot === 270 ? [fp.h, fp.w] : [fp.w, fp.h];
        for (const c of cells) {
          const xs = range(c.x, w), ys = range(c.y, h);
          if (item.rule === 'wall' || item.rule === 'wall-row' || (item.rule === 'cargo' && Math.min(xsExtent, ysExtent) < 6)) {
            const back = rot === 0 ? xs.every((x) => wall(x, c.y - 1))
              : rot === 90 ? ys.every((y) => wall(c.x + w, y))
                : rot === 180 ? xs.every((x) => wall(x, c.y + h))
                  : ys.every((y) => wall(c.x - 1, y));
            if (!back) continue;
          }
          if (item.rule === 'corner') {
            if (rot === 90 || rot === 270) continue;
            const y = rot === 0 ? c.y : c.y + h - 1, dy = rot === 0 ? -1 : 1;
            if (!wall(c.x, y + dy) && !wall(c.x + w - 1, y + dy)) continue;
            if (!(wall(c.x, y + dy) && wall(c.x - 1, y)) && !(wall(c.x + w - 1, y + dy) && wall(c.x + w, y))) continue;
          }
          const keys = ys.flatMap((y) => xs.map((x) => `${x},${y}`));
          if (!keys.every((k) => ok.has(k))) continue;
          if (prop.startsWith('moored-boat') ? !keys.every(k => water.has(k)) : prop !== 'grate' && keys.some(k => water.has(k))) continue;
          const left = new Set(pass);
          for (const k of keys) left.delete(k);
          const usable = usesDryPaths ? new Set([...left].filter(k => !water.has(k))) : left;
          if (usesDryPaths && openingComponents(openings, usable) > dryBefore) continue;
          if (openings.length && needsAccess.has(prop)
            && !accessible(usable, ys.flatMap(y => xs.map(x => ({ x, y }))))) continue;
          if (openingComponents(openings, left) === before) return `${prop} (${item.rule}, ${rot}°) en ${c.x},${c.y}`;
        }
      }
    }
  }
  return null;
}

// 25 plans par thème : tous les thèmes croisés avec les 5 formes de salles restent couverts (550 plans pesaient sur la suite)
const SWEEP = 25 * THEME_IDS.length;

test('balayage de 25 plans par thème : invariants du placeur', () => {
  // durée du placeur seul : la génération des plans, plus lente sous la charge de la suite, n'est pas comptée
  let placing = 0;
  let total = 0;
  let ringPillarRooms = 0;
  let emptyRooms = 0, relaxedRooms = 0;
  for (let i = 0; i < SWEEP; i++) {
    const { level, theme, seed, functions, pillarRooms, water } = planOf(i);
    const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
    const t0 = performance.now();
    const moved = new Map<number, Rect>();
    const aisles = new Set<string>();
    const props = placeDecor(level, theme, functions, pillarRooms, water, seed, partial, undefined, undefined, moved, undefined, aisles);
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
      const inLabelBy = (m: number) => (c: Point) => c.x < lr.x + lr.w + m && c.x + 1 > lr.x - m && c.y < lr.y + lr.h + m && c.y + 1 > lr.y - m;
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
      // cases libres strictes : ni case partielle, ni ouverture ou voisine, ni cartouche avec sa marge d'une
      // demi-case, ni pilier, ni eau ; la densité se compte sur elles
      const strictBan = (c: Point) => {
        const k = pointKey(c);
        return partial.has(k) || nearOpening.has(k) || inLabelBy(0.5)(c) || pillarTouched.has(k);
      };
      const free = cells.filter((c) => !strictBan(c) && !water.has(pointKey(c))).length;
      // repli des petites salles (spec 5a §6.1) : sans case libre stricte, seuls la case d'ouverture et le
      // cartouche sans marge restent interdits, avec les cases partielles, les piliers et l'eau
      const openingKeys = new Set(openings.map(pointKey));
      const relaxed = free === 0;
      // numéro déplacé par les travées d'une grande bibliothèque : ses cases (sans marge) restent libres, le centre est
      // rendu au bloc
      const ml = moved.get(room.id);
      const inMoved = (c: Point) => ml !== undefined && c.x < ml.x + ml.w && c.x + 1 > ml.x && c.y < ml.y + ml.h && c.y + 1 > ml.y;
      const ban = relaxed
        ? (c: Point) => { const k = pointKey(c); return partial.has(k) || openingKeys.has(k) || inLabelBy(0)(c) || pillarTouched.has(k); }
        : ml ? (c: Point) => { const k = pointKey(c); return partial.has(k) || nearOpening.has(k) || inMoved(c) || pillarTouched.has(k); }
          : strictBan;
      const mine = props.filter((p) => p.roomId === room.id);
      const fn = theme.functions.find((f) => f.id === functions.get(room.id));
      const fnItems = fn?.recipe ?? [];
      // au moins un objet par salle, dès qu'une empreinte de la recette tient dans la salle vide
      if (fn && mine.length === 0) {
        expect(recipeFits(level, room.id, fn, pillarRooms, water, partial), `plan ${i}, salle ${room.id} (${fn.id}) vide`).toBe(false);
        // et, d'après l'oracle qui modélise le repli, il ne reste vraiment aucune place pour la recette
        if (fn.recipe.length > 0) {
          expect(footprintFits(fn, cells, c => ban(c) || aisles.has(pointKey(c)), water, openings, pillars, partial), `plan ${i}, salle ${room.id} (${fn.id}) vide, repli ${relaxed}`).toBeNull();
          emptyRooms++;
        }
      } else if (fn && relaxed) {
        // l'oracle n'est pas vide de sens : il trouve la place des salles repliées qui ont reçu un objet
        expect(footprintFits(fn, cells, c => ban(c) || aisles.has(pointKey(c)), water, openings, pillars, partial), `plan ${i}, salle ${room.id} (${fn.id}) repliée`).not.toBeNull();
        relaxedRooms++;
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
          // une embarcation peut accoster aux abords d'une ouverture : l'eau ne sert pas au passage
          const moored = p.prop.startsWith('moored-boat') && water.has(k) && !openingKeys.has(k);
          const banned = moored && !relaxed
            ? partial.has(k) || pillarTouched.has(k) || (ml ? inMoved(c) : inLabelBy(0.5)(c))
            : ban(c);
          expect(banned, `${where} : case interdite (ouverture, cartouche, pilier ou case partielle)`).toBe(false);
          if (p.prop !== 'grate') expect(water.has(k), `${where} : eau`).toBe(p.prop.startsWith('moored-boat'));
        }
      }
      // ouvertures reliées : le décor ne sépare aucune ouverture d'une autre
      const pass = new Set(cells.map(pointKey).filter((k) => !pillars.has(k) && (!partial.has(k) || openings.some((o) => pointKey(o) === k))));
      const before = openingComponents(openings, pass);
      for (const p of mine) for (const c of cellsOf(p)) pass.delete(pointKey(c));
      expect(openingComponents(openings, pass), `plan ${i}, salle ${room.id} : ouvertures séparées`).toBe(before);
      // densité hors éléments fill
      const nonFill = mine.filter((p) => !fillProps.has(p.prop));
      const cover = nonFill.reduce((s, p) => s + p.w * p.h, 0);
      const maxFoot = Math.max(0, ...nonFill.map((p) => p.w * p.h));
      // grande bibliothèque (règle `stacks`) : les rayonnages vont jusqu'à STACKS_DENSITY
      const b = shapeBounds(room.shape);
      const stacked = fnItems.some((r) => r.rule === 'stacks') && Math.min(b.w, b.h) >= STACKS_MIN_SIDE;
      expect(cover, `plan ${i}, salle ${room.id} : densité`).toBeLessThanOrEqual((stacked ? STACKS_DENSITY : DECOR_DENSITY) * free + maxFoot);
    }
  }
  expect(relaxedRooms, 'salles repliées couvertes').toBeGreaterThan(20);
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

test('repli des petites salles : une salle 3×3 avec porte reçoit un objet, hors cartouche et ouvertures', () => {
  // salle 3×3 en (2,2) : la marge d'une demi-case du cartouche couvre toute la salle, il ne reste aucune case
  // libre sans le repli ; avec lui, seuls la case du cartouche (3,3) et les ouvertures restent interdites
  const doors: [Point[][], Point[]][] = [
    [[[{ x: 0, y: 3 }]], [{ x: 1, y: 3 }]], // porte à l'ouest
    [[[{ x: 3, y: 0 }]], [{ x: 3, y: 1 }]], // porte au nord
    [[[{ x: 0, y: 3 }], [{ x: 6, y: 3 }]], [{ x: 1, y: 3 }, { x: 5, y: 3 }]], // deux portes, ouest et est
  ];
  const isCorner = (c: Point) => (c.x === 2 || c.x === 4) && (c.y === 2 || c.y === 4);
  let cornered = 0, tried = 0;
  for (const [corridors, doorCells] of doors) {
    const level = levelOf([{ x: 2, y: 2, w: 3, h: 3 }], corridors, doorCells);
    const room = level.rooms[0]!;
    const openings = openingsOf(room, floorOwners(level));
    const openingKeys = new Set(openings.map(pointKey));
    const pass = new Set(shapeCells(room.shape).map(pointKey));
    const before = openingComponents(openings, pass);
    for (const id of THEME_IDS) {
      const theme = getTheme(id);
      for (const fn of theme.functions.filter((f) => f.recipe.length > 0)) {
        // une empreinte d'une case dans la recette (ou une variante plus petite) : elle tient dans la salle
        const oneCell = fn.recipe.some((r) => {
          for (let q: PropId | undefined = r.prop; q; q = PROP_FOOTPRINT[q]!.smaller) if (PROP_FOOTPRINT[q]!.w * PROP_FOOTPRINT[q]!.h === 1) return true;
          return false;
        });
        for (const s of ['a', 'b']) {
          const props = placeDecor(level, theme, new Map([[0, fn.id]]), [], new Set(), s);
          const where = `${doorCells.length} porte(s) ${id}/${fn.id}/${s}`;
          if (oneCell) expect(props.length, `${where} : vide`).toBeGreaterThan(0);
          const left = new Set(pass);
          for (const p of props) {
            for (const c of cellsOf(p)) {
              const k = pointKey(c);
              expect(k, `${where} : ${p.prop} sur le cartouche`).not.toBe('3,3');
              expect(openingKeys.has(k), `${where} : ${p.prop} sur une ouverture`).toBe(false);
              left.delete(k);
            }
          }
          expect(openingComponents(openings, left), `${where} : ouvertures séparées`).toBe(before);
          if (props.some((p) => cellsOf(p).some(isCorner))) cornered++;
          tried++;
        }
      }
    }
  }
  // le plus souvent, l'objet garanti occupe un angle de la salle
  expect(cornered).toBeGreaterThan(tried / 2);
});

test('empreintes : tout objet des recettes a une empreinte, variantes connues', () => {
  expect(THEME_IDS).toHaveLength(12);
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

// règle `wall-row` (spec style symétrique §6 bis) : literie et cercueils en rangées le long des murs longs
describe('wall-row', () => {
  const rowTheme = (prop: PropId, n: number): Theme => oneFn([{ prop, rule: 'wall-row', count: [n, n] }]);
  /** Murs longs de la salle `r` et rotation dos à chacun. */
  const longWalls = (r: { w: number; h: number }) => (r.w >= r.h ? { a: 0, b: 180 } : { a: 270, b: 90 });

  test.each([
    ['large', { x: 2, y: 2, w: 13, h: 7 }],
    ['haute', { x: 2, y: 2, w: 7, h: 13 }],
  ] as const)('salle %s : alignés, dos au mur long, une case d\'écart, face à face avec une allée', (_, rect) => {
    // porte au milieu du petit côté ouest (salle large) ou nord (salle haute) : les murs longs sont libres
    const wide = rect.w >= rect.h;
    const door = wide ? { x: 1, y: rect.y + 3 } : { x: rect.x + 3, y: 1 };
    const corridor = wide ? { x: 0, y: rect.y + 3 } : { x: rect.x + 3, y: 0 };
    const level = levelOf([rect], [[corridor]], [door]);
    for (const s of ['a', 'b', 'c', 'd']) {
      const props = placeDecor(level, rowTheme('bedroll', 10), new Map([[0, 'x']]), [], new Set(), s);
      expect(props.length, s).toBeGreaterThanOrEqual(4);
      const { a, b } = longWalls(rect);
      // dos au mur long : seulement les deux rotations des murs longs, et toute la rangée contre son mur
      for (const p of props) {
        expect([a, b], `${s} ${p.rot}`).toContain(p.rot);
        if (p.rot === 0) expect(p.y).toBe(rect.y);
        if (p.rot === 180) expect(p.y + p.h).toBe(rect.y + rect.h);
        if (p.rot === 270) expect(p.x).toBe(rect.x);
        if (p.rot === 90) expect(p.x + p.w).toBe(rect.x + rect.w);
      }
      for (const rot of [a, b]) {
        const row = props.filter((p) => p.rot === rot).map((p) => (wide ? p.x : p.y)).sort((u, v) => u - v);
        expect(row.length, `${s} : rangée ${rot}`).toBeGreaterThanOrEqual(2);
        // une case d'écart entre deux voisins (pas de 2 pour une empreinte d'une case de large)
        for (let i = 1; i < row.length; i++) expect(row[i]! - row[i - 1]!, `${s} : écart ${rot}`).toBeGreaterThanOrEqual(2);
        expect(row.some((v, i) => i > 0 && v - row[i - 1]! === 2), `${s} : pas d'une case`).toBe(true);
      }
      // face à face : la plupart des objets d'un mur ont leur vis-à-vis à la même position
      const at = (rot: number) => new Set(props.filter((p) => p.rot === rot).map((p) => (wide ? p.x : p.y)));
      const facing = [...at(a)].filter((v) => at(b).has(v)).length;
      expect(facing, s).toBeGreaterThanOrEqual(2);
      // allée : au moins une rangée (ou colonne) de cases libres entre les deux murs, sur toute la longueur
      const taken = new Set(props.flatMap((p) => cellsOf(p).map((c) => (wide ? c.y : c.x))));
      const lo = wide ? rect.y : rect.x, n = wide ? rect.h : rect.w;
      expect(Array.from({ length: n }, (_, i) => lo + i).some((v) => !taken.has(v)), s).toBe(true);
    }
  });

  test('salle trop étroite pour deux rangées : un seul mur ; petite salle : repli sur la règle `wall`', () => {
    // 10×4 : deux lits de 2 cases ne laissent pas d'allée, une seule rangée
    const narrow = levelOf([{ x: 2, y: 2, w: 10, h: 4 }], [[{ x: 0, y: 3 }]], [{ x: 1, y: 3 }]);
    const props = placeDecor(narrow, rowTheme('bedroll', 6), new Map([[0, 'x']]), [], new Set(), 's');
    expect(props.length).toBeGreaterThan(0);
    expect(new Set(props.map((p) => p.rot)).size).toBe(1);
    // 3×3 : le cartouche prend le milieu, le repli des petites salles pose quand même un objet
    const tiny = levelOf([{ x: 2, y: 2, w: 3, h: 3 }], [[{ x: 0, y: 3 }]], [{ x: 1, y: 3 }]);
    expect(placeDecor(tiny, rowTheme('coffin', 3), new Map([[0, 'x']]), [], new Set(), 's').length).toBeGreaterThan(0);
  });

  test('très grande salle : le nombre tiré est multiplié par k, toujours le long des murs longs', () => {
    const level = hugeLevel();
    const k = sizeFactor(level);
    expect(k).toBeGreaterThanOrEqual(2);
    const props = placeDecor(level, rowTheme('bedroll', 2), new Map([[0, 'x']]), [], new Set(), 's');
    expect(props.length).toBe(2 * k);
    for (const p of props) expect([0, 180]).toContain(p.rot);
  });

  test('À l\'abandon (§6 ter) : les rangées sont posées en désordre, comme la règle `wall`', () => {
    const level = levelOf([{ x: 2, y: 2, w: 13, h: 7 }], [[{ x: 0, y: 5 }]], [{ x: 1, y: 5 }]);
    const wallTheme = oneFn([{ prop: 'bedroll', rule: 'wall', count: [6, 6] }]);
    for (const s of ['a', 'b', 'c']) {
      const messy = placeDecor(level, rowTheme('bedroll', 6), new Map([[0, 'x']]), [], new Set(), s, undefined, 'ruined');
      expect(messy, s).toEqual(placeDecor(level, wallTheme, new Map([[0, 'x']]), [], new Set(), s));
      // sans désordre, les rangées restent des rangées (et diffèrent de `wall`)
      expect(placeDecor(level, rowTheme('bedroll', 6), new Map([[0, 'x']]), [], new Set(), s), s).not.toEqual(messy);
    }
  });

  test('recettes : literie des dortoirs, casernes, cellules et appartements, cercueils des caveaux et de la crypte du temple ; kobolds et gobelins gardent `wall`', () => {
    const rows = new Set(THEME_IDS.flatMap((id) => getTheme(id).functions.flatMap((f) => f.recipe.filter((r) => r.rule === 'wall-row').map((r) => `${id}/${f.id}/${r.prop}`))));
    expect([...rows].sort()).toEqual([
      'castle/barracks/bedroll', 'crypt/vault/coffin', 'dwarf/barracks/bedroll', 'elven/apartments/bed',
      'mine/miners-dormitory/bedroll', 'temple/crypt/coffin', 'temple/monk-cells/bed', 'wizard/apartments/bed',
    ]);
    const rule = (id: ThemeId, fn: string, prop: PropId) => getTheme(id).functions.find((f) => f.id === fn)!.recipe.find((r) => r.prop === prop)!.rule;
    expect(rule('dragon', 'kobold-dormitory', 'bedroll')).toBe('wall');
    expect(rule('goblin', 'dormitory', 'bedroll')).toBe('wall');
    // aucune autre literie ne reste en `wall`
    for (const id of THEME_IDS) {
      for (const f of getTheme(id).functions) {
        for (const r of f.recipe) {
          if ((r.prop === 'bed' || r.prop === 'bedroll') && !(id === 'dragon' || id === 'goblin')) expect(r.rule, `${id}/${f.id}`).toBe('wall-row');
        }
      }
    }
  });
});

// très grandes salles (spec 5a §6.1) : salle 18×17 avec une porte à l'ouest
const HUGE = { x: 2, y: 2, w: 18, h: 17 };
const hugeLevel = () => levelOf([HUGE], [[{ x: 0, y: 10 }]], [{ x: 1, y: 10 }]);
/** Facteur de taille `k = max(1, floor(casesLibres / 40))` de la salle 0. */
function sizeFactor(level: Level): number {
  const placer = new RoomPlacer(level, level.rooms[0]!, new Rng('k'), new Set(), floorOwners(level), false, new Set());
  return Math.max(1, Math.floor(placer.freeCount / 40));
}
const oneFn = (recipe: RecipeItem[]): Theme => ({ id: 'dwarf', floodCorridors: false, functions: [{ id: 'x', place: [], repeat: false, recipe }] });
const apart = (a: PlacedProp, b: PlacedProp) => a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y;

test('très grandes salles : les nombres tirés sont multipliés par k, la couverture dépasse 20 %', () => {
  const level = hugeLevel();
  const k = sizeFactor(level);
  expect(k).toBe(7);
  const theme = oneFn([
    { prop: 'bedroll', rule: 'wall', count: [4, 8] },
    { prop: 'barrel', rule: 'wall', count: [2, 3] },
    { prop: 'bones', rule: 'scatter', count: [1, 2] },
  ]);
  const free = new RoomPlacer(level, level.rooms[0]!, new Rng('k'), new Set(), floorOwners(level), false, new Set()).freeCount;
  for (const s of ['a', 'b', 'c', 'd']) {
    const props = placeDecor(level, theme, new Map([[0, 'x']]), [], new Set(), s);
    const count = (p: PropId) => props.filter((q) => q.prop === p).length;
    expect(count('barrel'), s).toBeGreaterThanOrEqual(2 * k);
    expect(count('barrel'), s).toBeLessThanOrEqual(3 * k);
    expect(count('bedroll'), s).toBeGreaterThanOrEqual(4 * k);
    expect(count('bedroll'), s).toBeLessThanOrEqual(8 * k);
    expect(count('bones'), s).toBeGreaterThanOrEqual(k);
    expect(count('bones'), s).toBeLessThanOrEqual(2 * k);
    const cover = props.reduce((n, p) => n + p.w * p.h, 0);
    // sans le facteur, au plus 8 × 2 + 3 + 2 = 21 cases, soit 7 %
    expect(cover / free, s).toBeGreaterThan(0.2);
  }
});

test('très grandes salles : un élément d\'angle déborde le long des murs', () => {
  const level = hugeLevel();
  const k = sizeFactor(level);
  const props = placeDecor(level, oneFn([{ prop: 'statue', rule: 'corner', count: [3, 3] }]), new Map([[0, 'x']]), [], new Set(), 's');
  expect(props).toHaveLength(3 * k);
  const xs = [HUGE.x, HUGE.x + HUGE.w - 1], ys = [HUGE.y, HUGE.y + HUGE.h - 1];
  expect(props.filter((p) => xs.includes(p.x) && ys.includes(p.y))).toHaveLength(4);
  for (const p of props) expect(xs.includes(p.x) || ys.includes(p.y), `${p.x},${p.y} contre un mur`).toBe(true);
});

test('très grandes salles : salle en croix (12 angles), le débordement d\'angle ne dépasse pas le nombre tiré', () => {
  const level = levelOf([{ x: 2, y: 2, w: 18, h: 18 }], [[{ x: 0, y: 10 }]], [{ x: 1, y: 10 }]);
  level.rooms[0]!.shape = { kind: 'cross', rect: { x: 2, y: 2, w: 18, h: 18 }, notch: { w: 5, h: 5 } };
  const k = sizeFactor(level);
  expect(k).toBeGreaterThanOrEqual(2);
  for (const s of ['a', 'b', 'c']) {
    const props = placeDecor(level, oneFn([{ prop: 'statue', rule: 'corner', count: [3, 3] }]), new Map([[0, 'x']]), [], new Set(), s);
    expect(props.length, s).toBe(3 * k);
  }
});

test('très grandes salles : les objets centraux uniques restent seuls', () => {
  const level = hugeLevel();
  for (const prop of ['throne', 'altar', 'sarcophagus', 'summoning-circle', 'fountain', 'telescope']) {
    const props = placeDecor(level, oneFn([{ prop, rule: 'center', count: [1, 1] }]), new Map([[0, 'x']]), [], new Set(), 's');
    expect(props.map((p) => p.prop), prop).toEqual([prop]);
  }
  const throne = placeDecor(level, getTheme('dwarf'), new Map([[0, 'throne-room']]), [], new Set(), 's');
  expect(throne.filter((p) => p.prop === 'throne')).toHaveLength(1);
});

test('très grandes salles : tables à bancs du grand hall en rangées au centre, sans se toucher', () => {
  const level = hugeLevel();
  const k = sizeFactor(level);
  const gx = HUGE.x + HUGE.w / 2, gy = HUGE.y + HUGE.h / 2;
  for (const s of ['a', 'b', 'c']) {
    const props = placeDecor(level, getTheme('dwarf'), new Map([[0, 'great-hall']]), [], new Set(), s);
    const tables = props.filter((p) => p.prop === 'table-benches');
    expect(tables, s).toHaveLength(k);
    for (const [i, a] of tables.entries()) {
      // au plus près du centre
      expect(Math.hypot(a.x + a.w / 2 - gx, a.y + a.h / 2 - gy), `${s} : table ${i} loin du centre`).toBeLessThan(8);
      for (const b of tables.slice(i + 1)) {
        expect(apart(a, b), `${s} : tables qui se touchent`).toBe(true);
        // alignées : deux tables qui partagent des lignes (ou des colonnes) ont la même
        if (a.y < b.y + b.h && b.y < a.y + a.h) expect(a.y, s).toBe(b.y);
        if (a.x < b.x + b.w && b.x < a.x + a.w) expect(a.x, s).toBe(b.x);
      }
    }
    // plusieurs rangées et plusieurs colonnes
    expect(new Set(tables.map((t) => t.y)).size, s).toBeGreaterThanOrEqual(2);
    expect(new Set(tables.map((t) => t.x)).size, s).toBeGreaterThanOrEqual(2);
  }
});

test('salles de moins de 80 cases libres : k = 1, nombres de la recette inchangés', () => {
  const level = levelOf([{ x: 2, y: 2, w: 9, h: 8 }], [[{ x: 0, y: 5 }]], [{ x: 1, y: 5 }]);
  expect(sizeFactor(level)).toBe(1);
  for (const s of ['a', 'b', 'c']) {
    const props = placeDecor(level, getTheme('dwarf'), new Map([[0, 'great-hall']]), [], new Set(), s);
    expect(props.filter((p) => p.prop === 'table-benches' || p.prop === 'table'), s).toHaveLength(1);
    expect(props.filter((p) => p.prop === 'statue').length, s).toBeLessThanOrEqual(4);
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
