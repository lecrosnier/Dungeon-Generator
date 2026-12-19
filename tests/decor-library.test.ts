import { describe, expect, test } from 'vitest';
import { pointKey, type Point, type Rect } from '../src/core/geometry';
import type { Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeBounds, shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { floorOwners, openingsOf } from '../src/decor/openings';
import { placeDecor, RoomPlacer, stateRecipe, STACKS_DENSITY, STACKS_MIN_SIDE, type PlacedProp } from '../src/decor/place';
import { Rng } from '../src/core/rng';
import { getTheme } from '../src/decor/themes';
import { applyStateEffects } from '../src/decor/stateEffects';
import type { Theme } from '../src/decor/types';
import type { ThemeId } from '../src/decor/ids';
import { buildGeometry } from '../src/render/geometry';
import { pillarCenters, roomHasPillars } from '../src/render/parts/pillars';
import { levelOf } from './helpers';

// Bibliothèques en travées (spec 2026-12-19-bibliotheques) : règle `stacks` du rayonnage des salles « bibliothèque »
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const LIBRARY_THEMES: readonly ThemeId[] = ['wizard', 'temple', 'elven'];

const cellsOf = (p: Rect): Point[] => {
  const out: Point[] = [];
  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) out.push({ x, y });
  return out;
};

/** Salle rectangulaire `rect` avec une porte au milieu de son mur ouest (couloir de deux cases). */
function roomWithWestDoor(rect: Rect): Level {
  const y = rect.y + Math.floor(rect.h / 2);
  return levelOf([rect], [[{ x: rect.x - 2, y }]], [{ x: rect.x - 1, y }]);
}

const library = (level: Level, seed: string, theme: ThemeId = 'wizard', state?: Parameters<typeof placeDecor>[7]) =>
  placeDecor(level, getTheme(theme), new Map(level.rooms.map((r) => [r.id, 'library'])), [], new Set(), seed, undefined, state);

/** L'objet touche-t-il la paroi de la salle (une case 4-voisine de son empreinte hors de la salle) ? */
function touchesWall(p: PlacedProp, inRoom: (x: number, y: number) => boolean): boolean {
  return cellsOf(p).some((c) => N4.some(([dx, dy]) => !inRoom(c.x + dx, c.y + dy)));
}

/** Dos contre la paroi : toute la rangée de cases derrière l'objet (selon `rot`) est hors de la salle. */
function backToWall(p: PlacedProp, inRoom: (x: number, y: number) => boolean): boolean {
  const xs = Array.from({ length: p.w }, (_, i) => p.x + i), ys = Array.from({ length: p.h }, (_, i) => p.y + i);
  switch (p.rot) {
    case 0: return xs.every((x) => !inRoom(x, p.y - 1));
    case 180: return xs.every((x) => !inRoom(x, p.y + p.h));
    case 90: return ys.every((y) => !inRoom(p.x + p.w, y));
    case 270: return ys.every((y) => !inRoom(p.x - 1, y));
  }
}

const inRect = (r: Rect) => (x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const centerOf = (p: Rect) => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
const isShelf = (p: PlacedProp) => p.prop === 'bookshelf';

/**
 * Variante d'une grande bibliothèque, d'après les rayonnages du milieu (qui ne touchent aucune paroi) : rangées
 * parallèles au grand côté pour les travées, perpendiculaires pour la salle de lecture ; sans rangée, d'après la
 * table (parallèle au grand côté au centre, perpendiculaire à un bout).
 */
function variantOf(props: readonly PlacedProp[], rect: Rect): 'reading' | 'stacks' {
  const wide = rect.w >= rect.h;
  const inner = props.find((p) => isShelf(p) && !touchesWall(p, inRect(rect)));
  if (inner) return (wide ? inner.w : inner.h) === 2 ? 'stacks' : 'reading';
  const table = props.find((p) => p.prop === 'table');
  return table && (wide ? table.w : table.h) === 3 ? 'reading' : 'stacks';
}

/**
 * Bloc régulier : les rayonnages du milieu, groupés par sens (le long de x ou de y) puis par ligne, ont dans chaque sens
 * la même étendue le long de leur ligne (même longueur, bouts alignés), sans trou ; les lignes forment des rangées
 * simples ou doubles (deux lignes dos à dos), séparées par une allée d'une case au moins.
 */
function expectRegularBlock(props: readonly PlacedProp[], rect: Rect, s: string): void {
  const inner = props.filter((p) => isShelf(p) && !touchesWall(p, inRect(rect)));
  for (const alongX of [true, false]) {
    const rows = new Map<number, PlacedProp[]>();
    for (const p of inner.filter((q) => (q.w === 2) === alongX)) {
      const line = alongX ? p.y : p.x;
      rows.set(line, [...(rows.get(line) ?? []), p]);
    }
    const extents = [...rows.values()].map((row) => {
      const lo = Math.min(...row.map((p) => (alongX ? p.x : p.y)));
      const hi = Math.max(...row.map((p) => (alongX ? p.x + p.w : p.y + p.h)));
      expect(row.length * 2, `${s} : rangée trouée`).toBe(hi - lo);
      return `${lo}-${hi}`;
    });
    // dans un sens, toutes les rangées ont la même étendue (de part et d'autre, ou aux deux bouts, de la table)
    expect(new Set(extents).size, `${s} : étendues ${extents.join(' ')}`).toBeLessThanOrEqual(1);
    const lines = [...rows.keys()].sort((a, b) => a - b);
    let run = 1;
    for (let i = 1; i < lines.length; i++) {
      run = lines[i]! - lines[i - 1]! === 1 ? run + 1 : 1;
      expect(run, `${s} : rangée de plus de deux lignes`).toBeLessThanOrEqual(2);
    }
  }
}

/** Nombre de composantes (4-connexes, dans `pass`) qui contiennent au moins une ouverture. */
function openingComponents(openings: readonly Point[], pass: ReadonlySet<string>): number {
  const seen = new Set<string>();
  let n = 0;
  for (const o of openings) {
    const k0 = pointKey(o);
    if (seen.has(k0) || !pass.has(k0)) continue;
    n++;
    seen.add(k0);
    const stack = [o];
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

/** Cases de `pass` atteintes depuis les ouvertures. */
function reachedFrom(openings: readonly Point[], pass: ReadonlySet<string>): Set<string> {
  const seen = new Set<string>();
  const stack = openings.filter((o) => pass.has(pointKey(o)));
  for (const o of stack) seen.add(pointKey(o));
  while (stack.length) {
    const c = stack.pop()!;
    for (const [dx, dy] of N4) {
      const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
      if (pass.has(k) && !seen.has(k)) { seen.add(k); stack.push(q); }
    }
  }
  return seen;
}

const BIG: Rect = { x: 3, y: 3, w: 12, h: 8 };
const SEEDS = Array.from({ length: 40 }, (_, i) => `lib${i}`);

describe('règle `stacks` des bibliothèques', () => {
  test('seuil de la grande salle : petit côté de l\'emprise ≥ 6', () => {
    expect(STACKS_MIN_SIDE).toBe(6);
  });

  test('recettes : rayonnage en `stacks` dans les trois bibliothèques', () => {
    for (const id of LIBRARY_THEMES) {
      const fn = getTheme(id).functions.find((f) => f.id === 'library')!;
      expect(fn.recipe.find((r) => r.prop === 'bookshelf')!.rule, id).toBe('stacks');
    }
  });

  test('(a) petite bibliothèque (petit côté 5) : chaque rayonnage a son dos contre un mur, bureau sans table', () => {
    let desks = 0;
    for (const rect of [{ x: 3, y: 3, w: 12, h: 5 }, { x: 3, y: 3, w: 5, h: 9 }]) {
      const level = roomWithWestDoor(rect);
      for (const s of SEEDS.slice(0, 10)) {
        const props = library(level, s);
        const shelves = props.filter(isShelf);
        expect(shelves.length, s).toBeGreaterThan(0);
        for (const p of shelves) expect(backToWall(p, inRect(rect)), `${s} ${JSON.stringify(p)}`).toBe(true);
        if (props.some((p) => p.prop === 'desk')) desks++;
        expect(props.some((p) => p.prop === 'table'), s).toBe(false);
      }
    }
    // le bureau vient après les rayonnages : la limite de densité l'omet parfois, comme avant
    expect(desks).toBeGreaterThan(10);
  });

  const big = roomWithWestDoor(BIG);
  const bySeed = SEEDS.map((s) => ({ s, props: library(big, s) }));
  const stacksSeeds = bySeed.filter(({ props }) => variantOf(props, BIG) === 'stacks');
  const readingSeeds = bySeed.filter(({ props }) => variantOf(props, BIG) === 'reading');

  test('(b) bibliothèque 12×8, travées : ≥ 2 rangées hors murs, parallèles au grand côté, espacées, une table', () => {
    expect(stacksSeeds.length).toBeGreaterThan(0);
    for (const { s, props } of stacksSeeds) {
      const inner = props.filter((p) => isShelf(p) && !touchesWall(p, inRect(BIG)));
      // parallèles au grand côté (horizontal) : empreinte 2×1 couchée
      for (const p of inner) expect([p.w, p.h], s).toEqual([2, 1]);
      // au moins deux lignes de rayonnages (une rangée double, dos à dos, ou deux simples)
      const lines = [...new Set(inner.map((p) => p.y))];
      expect(lines.length, s).toBeGreaterThanOrEqual(2);
      // les rangées ne touchent aucun mur : la règle ne pose pas de rayonnage du milieu contre une paroi
      for (const p of inner) expect(p.y > BIG.y && p.y + p.h < BIG.y + BIG.h, s).toBe(true);
      expectRegularBlock(props, BIG, s);
      // la table en travers d'un bout du bloc, une allée entre les deux
      const table = props.find((p) => p.prop === 'table')!;
      const lo = Math.min(...inner.map((p) => p.x)), hi = Math.max(...inner.map((p) => p.x + p.w));
      expect(table.x === hi + 1 || table.x + table.w === lo - 1, s).toBe(true);
      expect(props.filter((p) => p.prop === 'table').length, s).toBe(1);
      expect(props.some((p) => p.prop === 'desk'), s).toBe(false);
    }
  });

  // le cartouche du numéro occupe le centre de l'emprise (2×2 cases ici) : la table se pose contre lui, son centre à
  // √(1,5² + 0,5²) ≈ 1,58 case du centre de la salle ; d'où la borne de 2 cases plutôt que 1,5
  test('(c) bibliothèque 12×8, salle de lecture : table au centre, rayonnages hors murs des deux côtés', () => {
    expect(readingSeeds.length).toBeGreaterThan(0);
    for (const { s, props } of readingSeeds) {
      const table = props.find((p) => p.prop === 'table')!;
      const c = centerOf(table);
      expect(Math.hypot(c.x - (BIG.x + BIG.w / 2), c.y - (BIG.y + BIG.h / 2)), s).toBeLessThanOrEqual(2);
      const inner = props.filter((p) => isShelf(p) && !touchesWall(p, inRect(BIG)));
      const above = inner.some((p) => p.y + p.h <= table.y), below = inner.some((p) => p.y >= table.y + table.h);
      const left = inner.some((p) => p.x + p.w <= table.x), right = inner.some((p) => p.x >= table.x + table.w);
      expect((above && below) || (left && right), s).toBe(true);
      expectRegularBlock(props, BIG, s);
      // une allée d'une case autour de la table, entre elle et les rayonnages
      for (const p of props) {
        if (p === table || !isShelf(p)) continue;
        const apart = p.x + p.w < table.x || table.x + table.w < p.x || p.y + p.h < table.y || table.y + table.h < p.y;
        expect(apart, `${s} ${p.prop}`).toBe(true);
      }
      expect(props.some((p) => p.prop === 'desk'), s).toBe(false);
    }
  });

  test('(d) 200 grandes bibliothèques : les deux variantes, ouvertures reliées', () => {
    const seen = { reading: 0, stacks: 0 };
    for (let i = 0; i < 200; i++) {
      const w = 6 + (i % 9), h = 6 + ((i * 7) % 8);
      const rect = { x: 3, y: 3, w, h };
      // une à trois portes, sur des murs différents
      const doors: Point[] = [{ x: 2, y: 3 + (i % h) }];
      const corridors: Point[][] = [[{ x: 1, y: 3 + (i % h) }]];
      if (i % 3 !== 0) { doors.push({ x: 3 + ((i * 5) % w), y: 2 }); corridors.push([{ x: 3 + ((i * 5) % w), y: 1 }]); }
      if (i % 4 === 1) { doors.push({ x: 3 + w, y: 3 + ((i * 3) % h) }); corridors.push([{ x: 4 + w, y: 3 + ((i * 3) % h) }]); }
      const level = levelOf([rect], corridors, doors);
      const theme = LIBRARY_THEMES[i % 3]!;
      const props = library(level, `d${i}`, theme);
      seen[variantOf(props, rect)]++;
      expectRegularBlock(props, rect, `${i}`);
      const room = level.rooms[0]!;
      const openings = openingsOf(room, floorOwners(level));
      const pass = new Set(shapeCells(room.shape).map(pointKey));
      for (const p of props) for (const c of cellsOf(p)) pass.delete(pointKey(c));
      expect(openingComponents(openings, pass), `${i} ${theme}`).toBe(1);
      // toute allée (case libre voisine d'un rayonnage du milieu ou d'une table) est atteinte depuis les portes
      const reached = reachedFrom(openings, pass);
      for (const p of props) {
        if (p.prop !== 'table' && !(isShelf(p) && !touchesWall(p, inRect(rect)))) continue;
        for (const c of cellsOf(p)) for (const [dx, dy] of N4) {
          const k = pointKey({ x: c.x + dx, y: c.y + dy });
          if (pass.has(k)) expect(reached.has(k), `${i} ${theme} : allée ${k} isolée`).toBe(true);
        }
      }
      // pas de bougie dans les allées d'une grande bibliothèque
      expect(props.some((p) => p.prop === 'candles'), `${i}`).toBe(false);
      expect(props.filter((p) => p.prop === 'table').length, `${i}`).toBeGreaterThanOrEqual(1);
    }
    expect(seen.reading, JSON.stringify(seen)).toBeGreaterThan(40);
    expect(seen.stacks, JSON.stringify(seen)).toBeGreaterThan(40);
  });

  test('(d bis) salles à forme, piliers et plans générés : ouvertures reliées, aucun chevauchement', () => {
    let big = 0, pillared = 0;
    for (let i = 0; i < 24; i++) {
      const seed = `libgen${i}`;
      const level = generate(normalizeParams({ seed, roomCount: 14, roomShapes: (['varied', 'mixed', 'rect'] as const)[i % 3], bigRooms: 2 })).levels[0]!;
      const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
      const owners = floorOwners(level);
      const fns = new Map(level.rooms.map((r) => [r.id, 'library']));
      // piliers une fois sur deux : les rangées les évitent
      const pillarRooms = i % 2 === 0 ? level.rooms.filter((r) => roomHasPillars(r, level)).map((r) => r.id) : [];
      pillared += pillarRooms.length;
      const props = placeDecor(level, getTheme(LIBRARY_THEMES[i % 3]!), fns, pillarRooms, new Set(), seed, partial);
      const pillarCores = new Set(level.rooms.filter((r) => pillarRooms.includes(r.id))
        .flatMap((r) => pillarCenters(r, level).map(([cx, cy]) => pointKey({ x: Math.floor(cx), y: Math.floor(cy) }))));
      const taken = new Set<string>();
      for (const p of props) for (const c of cellsOf(p)) {
        expect(taken.has(pointKey(c)), `${seed} chevauchement`).toBe(false);
        taken.add(pointKey(c));
      }
      for (const room of level.rooms) {
        const b = shapeBounds(room.shape);
        if (Math.min(b.w, b.h) >= 6) big++;
        const openings = openingsOf(room, owners);
        const pass = new Set(shapeCells(room.shape).map(pointKey)
          .filter((k) => !pillarCores.has(k) && (!partial.has(k) || openings.some((o) => pointKey(o) === k))));
        const before = openingComponents(openings, pass);
        for (const k of taken) pass.delete(k);
        expect(openingComponents(openings, pass), `${seed} salle ${room.id}`).toBe(before);
      }
    }
    expect(big).toBeGreaterThan(10);
    expect(pillared).toBeGreaterThan(0);
  });

  test('(e) très grande salle : une ou deux tables', () => {
    const level = roomWithWestDoor({ x: 2, y: 2, w: 18, h: 17 });
    let two = 0;
    for (const s of SEEDS.slice(0, 20)) {
      const props = library(level, s);
      expectRegularBlock(props, { x: 2, y: 2, w: 18, h: 17 }, s);
      const tables = props.filter((p) => p.prop === 'table').length;
      expect(tables, s).toBeGreaterThanOrEqual(1);
      expect(tables, s).toBeLessThanOrEqual(2);
      if (tables === 2) two++;
    }
    expect(two).toBeGreaterThan(0);
  });

  test('(e bis) très grande salle : rayonnages denses, sous STACKS_DENSITY', () => {
    const level = roomWithWestDoor({ x: 2, y: 2, w: 18, h: 17 });
    const room = level.rooms[0]!;
    const free = new RoomPlacer(level, room, new Rng('k'), new Set(), floorOwners(level), false, new Set()).freeCount;
    for (const s of SEEDS.slice(0, 20)) {
      const covered = library(level, s).reduce((n, p) => n + p.w * p.h, 0);
      // au moins 45 % des cases libres (allées d'une case, allée centrale du cartouche, bouts dégagés des tables)
      expect(covered, s).toBeGreaterThanOrEqual(0.45 * free);
      // le dernier objet posé peut dépasser la limite de son empreinte (une table : 3 cases)
      expect(covered, s).toBeLessThanOrEqual(STACKS_DENSITY * free + 3);
    }
  });

  test('(e ter) escalier dans une grande bibliothèque : cases laissées libres, bloc régulier', () => {
    const rect = { x: 3, y: 3, w: 14, h: 10 };
    const level = roomWithWestDoor(rect);
    // zone d'escalier 2×3 et ses abords, dans un angle puis au milieu
    for (const [sx, sy] of [[12, 4], [8, 6]] as const) {
      const keepFree = new Set<string>();
      for (let y = sy - 1; y <= sy + 3; y++) for (let x = sx - 1; x <= sx + 2; x++) keepFree.add(pointKey({ x, y }));
      for (const s of SEEDS.slice(0, 12)) {
        const props = placeDecor(level, getTheme('wizard'), new Map([[0, 'library']]), [], new Set(), s, undefined, undefined, keepFree);
        expect(props.some(isShelf), s).toBe(true);
        for (const p of props) for (const c of cellsOf(p)) expect(keepFree.has(pointKey(c)), `${s} ${p.prop} sur l'escalier`).toBe(false);
        expectRegularBlock(props, rect, s);
      }
    }
  });

  test('(f) Occupé : aucun rayonnage hors mur ; recettes des états', () => {
    for (const s of SEEDS.slice(0, 15)) {
      const shelves = library(big, s, 'wizard', 'occupied').filter(isShelf);
      expect(shelves.length, s).toBeGreaterThan(0);
      for (const p of shelves) expect(backToWall(p, inRect(BIG)), s).toBe(true);
    }
    const recipe = getTheme('wizard').functions.find((f) => f.id === 'library')!.recipe;
    expect(stateRecipe(recipe, 'occupied').find((r) => r.prop === 'bookshelf')!.rule).toBe('wall');
    // À l'abandon, les travées gardent leur règle : la pose les met en désordre
    for (const state of ['active', 'webs', 'flooded', 'ruined'] as const) {
      expect(stateRecipe(recipe, state).find((r) => r.prop === 'bookshelf')!.rule, state).toBe('stacks');
    }
  });

  test('(f bis) À l\'abandon, grande bibliothèque : quelques rayonnages au milieu, presque tous de travers, portes reliées', () => {
    const fns = new Map([[0, 'library']]);
    const theme = getTheme('wizard');
    let inner = 0, tilted = 0;
    for (const s of SEEDS.slice(0, 20)) {
      const placed = library(big, s, 'wizard', 'ruined');
      // même seed, même disposition
      expect(library(big, s, 'wizard', 'ruined'), s).toEqual(placed);
      const env = { level: big, theme, functions: fns, pillarRooms: [], water: new Set<string>(), partial: new Set<string>() };
      const props = applyStateEffects(placed, 'ruined', s, env);
      // les rayonnages penchés par la pose ne sont ni retirés ni renversés une seconde fois par l'état
      for (const p of placed.filter((q) => q.tilt !== undefined)) expect(props, s).toContainEqual(p);
      const mid = props.filter((p) => (p.prop === 'bookshelf' || p.prop === 'bookshelf-broken') && !touchesWall(p, inRect(BIG)));
      inner += mid.length;
      tilted += mid.filter((p) => p.tilt !== undefined && Math.abs(p.tilt) >= 10).length;
      // portes reliées, chaque objet dans ses cases
      const room = big.rooms[0]!;
      const openings = openingsOf(room, floorOwners(big));
      const pass = new Set(shapeCells(room.shape).map(pointKey));
      for (const p of props) for (const c of cellsOf(p)) pass.delete(pointKey(c));
      expect(openingComponents(openings, pass), s).toBe(1);
    }
    expect(inner).toBeGreaterThan(20);
    expect(tilted / inner).toBeGreaterThan(0.6);
  });

  test('(f ter) À l\'abandon, petite bibliothèque : posée comme avec la règle `wall`', () => {
    const wizard = getTheme('wizard');
    const asWall: Theme = {
      ...wizard,
      functions: wizard.functions.map((f) => (f.id !== 'library' ? f : {
        ...f, recipe: f.recipe.map((r) => (r.rule === 'stacks' ? { ...r, rule: 'wall' as const } : r)),
      })),
    };
    for (const rect of [{ x: 3, y: 3, w: 12, h: 5 }, { x: 3, y: 3, w: 5, h: 9 }]) {
      const level = roomWithWestDoor(rect);
      for (const s of SEEDS.slice(0, 10)) {
        const fns = new Map([[0, 'library']]);
        expect(library(level, s, 'wizard', 'ruined'), s).toEqual(placeDecor(level, asWall, fns, [], new Set(), s, undefined, 'ruined'));
      }
    }
  });

  test('(g) même seed, même disposition', () => {
    for (const s of SEEDS.slice(0, 10)) expect(library(big, s)).toEqual(library(big, s));
  });
});
