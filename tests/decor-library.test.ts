import { describe, expect, test } from 'vitest';
import { pointKey, type Point, type Rect } from '../src/core/geometry';
import type { Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeBounds, shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { floorOwners, openingsOf } from '../src/decor/openings';
import { placeDecor, RoomPlacer, stateRecipe, STACKS_DENSITY, STACKS_MIN_SIDE, touchedCells, type PlacedProp } from '../src/decor/place';
import { Rng } from '../src/core/rng';
import { getTheme } from '../src/decor/themes';
import { applyStateEffects } from '../src/decor/stateEffects';
import type { Theme } from '../src/decor/types';
import type { ThemeId } from '../src/decor/ids';
import { buildGeometry } from '../src/render/geometry';
import { pillarCenters, roomHasPillars } from '../src/render/parts/pillars';
import { decorLayout } from '../src/render/parts/decor';
import { labelRect } from '../src/render/parts/labels';
import { normalizeRender } from '../src/render/options';
import { renderLevel } from '../src/render/svg';
import { STATE_IDS, THEME_IDS } from '../src/decor/ids';
import { assignFunctions } from '../src/decor/assign';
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

const library = (level: Level, seed: string, theme: ThemeId = 'wizard', state?: Parameters<typeof placeDecor>[7], labels?: Map<number, Rect>) =>
  placeDecor(level, getTheme(theme), new Map(level.rooms.map((r) => [r.id, 'library'])), [], new Set(), seed, undefined, state, undefined, labels);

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
/** Objets d'appoint des grandes bibliothèques. */
const NOOKS = ['lectern', 'library-ladder', 'book-pile', 'globe'];
const isNook = (p: PlacedProp) => NOOKS.includes(p.prop);

/**
 * Objets d'appoint qui ne coupent rien : chacun laisse ses voisines praticables reliées autour de lui (huit voisines
 * parcourues dans l'ordre), ne touche aucun autre objet d'appoint par un côté, et chaque objet voisin garde un accès.
 */
function expectNooksClear(props: readonly PlacedProp[], inRoom: (x: number, y: number) => boolean, s: string): void {
  const taken = new Map<string, PlacedProp>();
  for (const p of props) for (const c of cellsOf(p)) taken.set(pointKey(c), p);
  const open = (x: number, y: number) => inRoom(x, y) && !taken.has(pointKey({ x, y }));
  const ring = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;
  for (const p of props.filter(isNook)) {
    const o = ring.map(([dx, dy]) => open(p.x + dx, p.y + dy));
    // suites de voisines praticables qui contiennent une voisine par un côté
    let runs = 0;
    const start = o.indexOf(false);
    if (start >= 0) {
      let inRun = false, side = false;
      for (let i = 1; i <= 8; i++) {
        const j = (start + i) % 8;
        if (o[j]) { inRun = true; side ||= j % 2 === 0; continue; }
        if (inRun && side) runs++;
        inRun = false; side = false;
      }
    }
    expect(runs, `${s} ${p.prop} en ${p.x},${p.y} coupe un passage`).toBeLessThanOrEqual(1);
    for (const [dx, dy] of N4) {
      const q = taken.get(pointKey({ x: p.x + dx, y: p.y + dy }));
      if (!q) continue;
      expect(isNook(q) && q.prop !== 'book-pile' && p.prop !== 'book-pile' ? q : null, `${s} ${p.prop} contre ${q.prop}`).toBeNull();
      // l'objet voisin garde au moins une case praticable autour de lui
      const access = cellsOf(q).some((c) => N4.some(([ex, ey]) => open(c.x + ex, c.y + ey)));
      expect(access, `${s} ${q.prop} en ${q.x},${q.y} sans accès`).toBe(true);
    }
  }
}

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
    let nooks = 0;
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
      // pas de bougie dans les allées d'une grande bibliothèque ; des objets d'appoint qui ne coupent rien
      expect(props.some((p) => p.prop === 'candles'), `${i}`).toBe(false);
      expectNooksClear(props, inRect(rect), `${i} ${theme}`);
      nooks += props.filter(isNook).length;
      expect(props.filter((p) => p.prop === 'table').length, `${i}`).toBeGreaterThanOrEqual(1);
    }
    expect(seen.reading, JSON.stringify(seen)).toBeGreaterThan(40);
    expect(seen.stacks, JSON.stringify(seen)).toBeGreaterThan(40);
    expect(nooks).toBeGreaterThan(400);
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
    for (const theme of ['wizard', 'temple', 'elven'] as const) {
      let total = 0;
      for (const s of SEEDS.slice(0, 20)) {
        const covered = library(level, s, theme).reduce((n, p) => n + p.w * p.h, 0);
        total += covered;
        // au moins 59 % des cases libres dans chaque salle, 60 % en moyenne : rayonnages, tables et objets d'appoint (la
        // porte au milieu du mur ouest impose une allée à sa ligne, d'où deux bandes de deux cases en travées)
        expect(covered, `${theme} ${s}`).toBeGreaterThanOrEqual(0.59 * free);
        // le dernier objet posé peut dépasser la limite de son empreinte (une table : 3 cases)
        expect(covered, `${theme} ${s}`).toBeLessThanOrEqual(STACKS_DENSITY * free + 3);
      }
      expect(total / 20, theme).toBeGreaterThanOrEqual(0.6 * free);
    }
  });

  test('(i) travées : rangées d\'un bout à l\'autre (une allée au bout sans table), rayonnages le long des deux murs longs', () => {
    let seen = 0;
    for (const rect of [BIG, { x: 2, y: 2, w: 18, h: 17 }, { x: 3, y: 3, w: 10, h: 14 }, { x: 3, y: 3, w: 14, h: 10 }]) {
      const level = roomWithWestDoor(rect);
      const wide = rect.w >= rect.h;
      const inside = inRect(rect);
      for (const s of SEEDS.slice(0, 16)) {
        const props = library(level, s);
        if (variantOf(props, rect) !== 'stacks') continue;
        seen++;
        const inner = props.filter((p) => isShelf(p) && !touchesWall(p, inside));
        const [a0, a1] = wide ? [rect.x, rect.x + rect.w] : [rect.y, rect.y + rect.h];
        const [o0, o1] = wide ? [rect.y, rect.y + rect.h] : [rect.x, rect.x + rect.w];
        const lo = Math.min(...inner.map((p) => (wide ? p.x : p.y))), hi = Math.max(...inner.map((p) => (wide ? p.x + p.w : p.y + p.h)));
        // le bloc touche l'allée d'un bout (à une case du mur) ; la table est à l'autre bout
        const table = props.find((p) => p.prop === 'table')!;
        const ta = wide ? table.x : table.y;
        if (ta >= hi) expect(lo, `${s} ${JSON.stringify(rect)}`).toBe(a0 + 1);
        else expect(hi, `${s} ${JSON.stringify(rect)}`).toBe(a1 - 1);
        // rangées à deux cases au moins des murs longs
        for (const p of inner) {
          expect(wide ? p.y : p.x, s).toBeGreaterThanOrEqual(o0 + 2);
          expect(wide ? p.y + p.h : p.x + p.w, s).toBeLessThanOrEqual(o1 - 2);
        }
        // rayonnages dos aux deux murs longs
        const walls = props.filter((p) => isShelf(p) && backToWall(p, inside)).map((p) => p.rot);
        expect(walls, s).toContain(wide ? 0 : 270);
        expect(walls, s).toContain(wide ? 180 : 90);
      }
    }
    expect(seen).toBeGreaterThan(10);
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

  test('`cornerLabel` : seulement sur le premier élément d’une recette, posé au centre', () => {
    for (const id of THEME_IDS) {
      for (const f of getTheme(id).functions) {
        f.recipe.forEach((r, i) => {
          if (r.cornerLabel) expect([i, r.rule], `${id} ${f.id} ${r.prop}`).toEqual([0, 'center']);
        });
      }
    }
  });

  test('(h) numéro d\'une grande bibliothèque : hors du centre, dans une allée près d\'un angle, jamais sous un objet', () => {
    for (const rect of [BIG, { x: 2, y: 2, w: 18, h: 17 }, { x: 3, y: 3, w: 10, h: 14 }]) {
      const level = roomWithWestDoor(rect);
      const room = level.rooms[0]!;
      const centre = labelRect(room);
      let centreUsed = 0;
      for (const state of [undefined, 'webs', 'flooded', 'ruined'] as const) {
        for (const s of SEEDS.slice(0, 10)) {
          const labels = new Map<number, Rect>();
          const props = library(level, s, 'wizard', state, labels);
          const lr = labels.get(room.id);
          expect(lr, `${s} ${state}`).toBeDefined();
          // même taille que le cartouche au centre, ailleurs
          expect([lr!.w, lr!.h]).toEqual([centre.w, centre.h]);
          expect(Math.hypot(lr!.x - centre.x, lr!.y - centre.y), `${s} ${state}`).toBeGreaterThan(2);
          // près d'un angle de la salle (dans le quart de la salle le plus proche d'un angle)
          const cx = lr!.x + lr!.w / 2, cy = lr!.y + lr!.h / 2;
          expect(Math.min(cx - rect.x, rect.x + rect.w - cx), `${s} ${state}`).toBeLessThan(rect.w / 4);
          expect(Math.min(cy - rect.y, rect.y + rect.h - cy), `${s} ${state}`).toBeLessThan(rect.h / 4);
          const under = new Set(touchedCells(lr!).map(pointKey));
          for (const p of props) for (const c of cellsOf(p)) expect(under.has(pointKey(c)), `${s} ${state} ${p.prop} sous le numéro`).toBe(false);
          // dans une allée : chaque case du cartouche et ses voisines sont dans la salle
          for (const c of touchedCells(lr!)) {
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(inRect(rect)(c.x + dx, c.y + dy), `${s}`).toBe(true);
          }
          if (state === undefined) {
            const old = new Set(touchedCells(centre).map(pointKey));
            if (props.some((p) => cellsOf(p).some((c) => old.has(pointKey(c))))) centreUsed++;
          }
        }
      }
      // le milieu de la salle est rendu au bloc (ou à l'allée de la table de lecture)
      expect(centreUsed, JSON.stringify(rect)).toBeGreaterThanOrEqual(5);
      // Occupé (rayonnages contre les murs) et petite bibliothèque : le numéro reste au centre
      const labels = new Map<number, Rect>();
      library(level, 'lib0', 'wizard', 'occupied', labels);
      expect(labels.size).toBe(0);
    }
    const small = new Map<number, Rect>();
    library(roomWithWestDoor({ x: 3, y: 3, w: 12, h: 5 }), 'lib0', 'wizard', undefined, small);
    expect(small.size).toBe(0);
  });

  test('les fissures et les cocons évitent le numéro déplacé de la bibliothèque', () => {
    const level = roomWithWestDoor(BIG);
    const room = level.rooms[0]!;
    const ctx = { geom: buildGeometry(level), pillars: [], functionOverrides: new Map([[room.id, 'library']]) };
    for (const seed of SEEDS.slice(0, 40)) {
      for (const state of ['ruined', 'webs'] as const) {
        const layout = decorLayout(level, normalizeRender({ theme: 'wizard', state }), seed, ctx);
        const label = layout.labels.get(room.id);
        expect(label).toBeDefined();
        const blocked = new Set(touchedCells(state === 'ruined' ? label! : {
          x: label!.x - 0.5, y: label!.y - 0.5, w: label!.w + 1, h: label!.h + 1,
        }).map(pointKey));
        const marks = state === 'ruined' ? layout.cracks : layout.webs!.lair!.cocoons;
        for (const mark of marks) {
          const key = pointKey({ x: Math.floor(mark.x), y: Math.floor(mark.y) });
          expect(blocked.has(key), seed + ' ' + state).toBe(false);
          if (state === 'webs') expect(layout.props.some(p => cellsOf(p).some(c => pointKey(c) === key)), seed).toBe(false);
        }
      }
    }
  });

  test('(h bis) rendu : numéros des bibliothèques et des ateliers déplacés, ailleurs `labelRect`', () => {
    const labelsOf = (svg: string) => [...svg.matchAll(/<g class="label"><rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)"[^>]*\/><text[^>]*>(\d+)<\/text>/g)]
      .map((m) => ({ id: Number(m[4]), x: Number(m[1]), y: Number(m[2]), w: Number(m[3]) }));
    const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
    let moved = 0, kept = 0;
    for (let i = 0; i < 6; i++) {
      const params = normalizeParams({ seed: `lab${i}`, roomCount: 14, roomShapes: (['varied', 'mixed', 'rect'] as const)[i % 3], bigRooms: 2 });
      const level = generate(params).levels[0]!;
      const big = new Set(level.rooms.filter((r) => Math.min(shapeBounds(r.shape).w, shapeBounds(r.shape).h) >= STACKS_MIN_SIDE).map((r) => r.id));
      // toutes les salles en bibliothèque (fonctions imposées), puis les thèmes tels quels
      const all = { pillars: [], doors: new Map(), functions: new Map(level.rooms.map((r) => [r.id, 'library'])) };
      const runs: [ThemeId | 'none', (typeof STATE_IDS)[number], boolean][] = [
        ...LIBRARY_THEMES.flatMap((t) => STATE_IDS.map((st) => [t, st, true] as [ThemeId, (typeof STATE_IDS)[number], boolean])),
        ...[...THEME_IDS, 'none' as const].map((t) => [t, 'active', false] as [ThemeId | 'none', 'active', boolean]),
      ];
      for (const [theme, state, forced] of runs) {
        const svg = renderLevel(level, params.seed, normalizeRender({ theme, state }), forced ? { retouches: all } : {});
        const labels = labelsOf(svg);
        expect(labels.length).toBe(level.rooms.length);
        for (const l of labels) {
          const room = level.rooms.find((r) => r.id === l.id)!;
          const lr = labelRect(room);
          const same = near(l.x, lr.x) && near(l.y, lr.y) && near(l.w, lr.w);
          if (same) { kept++; continue; }
          moved++;
          // Seules les grandes bibliothèques en travées et les ateliers avec pièce centrale
          // et les quais (accostage) déplacent le numéro.
          const fn = forced ? 'library' : theme === 'none' ? undefined : assignFunctions(level, getTheme(theme), params.seed).get(l.id);
          const recipe = theme === 'none' ? undefined : getTheme(theme).functions.find(f => f.id === fn)?.recipe;
          const workshop = recipe?.[0]?.cornerLabel === true && recipe[0].rule === 'center';
          const essential = recipe?.some(r => r.essential && r.rule === 'center') && state === 'active';
          expect(fn === 'dock' || (big.has(l.id) && (workshop || essential || (fn === 'library' && state !== 'occupied'))), `${params.seed} ${theme} ${state} salle ${l.id}`).toBe(true);
        }
      }
    }
    expect(moved).toBeGreaterThan(20);
    expect(kept).toBeGreaterThan(1000);
  }, 60_000);

  test('(j) objets d\'appoint : seulement dans les grandes bibliothèques, petites bibliothèques inchangées', () => {
    // recettes : les quatre objets dans les trois bibliothèques, et nulle part ailleurs
    for (const id of LIBRARY_THEMES) {
      const lib = getTheme(id).functions.find((f) => f.id === 'library')!;
      for (const prop of NOOKS) expect(lib.recipe.find((r) => r.prop === prop)?.onlyStacks, `${id} ${prop}`).toBe(true);
    }
    for (const id of THEME_IDS) {
      for (const f of getTheme(id).functions) {
        if (f.id === 'library') continue;
        expect(f.recipe.some((r) => NOOKS.includes(r.prop)), `${id} ${f.id}`).toBe(false);
      }
    }
    // petite bibliothèque : la même pose que sans ces objets, octet pour octet (aucun tirage de plus)
    for (const theme of LIBRARY_THEMES) {
      const base = getTheme(theme);
      const without: Theme = {
        ...base,
        functions: base.functions.map((f) => (f.id !== 'library' ? f : { ...f, recipe: f.recipe.filter((r) => !r.onlyStacks) })),
      };
      for (const rect of [{ x: 3, y: 3, w: 12, h: 5 }, { x: 3, y: 3, w: 5, h: 9 }]) {
        const level = roomWithWestDoor(rect);
        const fns = new Map([[0, 'library']]);
        for (const s of SEEDS.slice(0, 10)) {
          for (const state of [undefined, 'ruined', 'occupied'] as const) {
            const props = placeDecor(level, base, fns, [], new Set(), s, undefined, state);
            expect(props, `${theme} ${s} ${state}`).toEqual(placeDecor(level, without, fns, [], new Set(), s, undefined, state));
            expect(props.some(isNook), s).toBe(false);
          }
        }
      }
    }
    // grande bibliothèque : des objets d'appoint, sauf Occupé (rayonnages contre les murs)
    let found = 0;
    for (const s of SEEDS.slice(0, 10)) {
      found += library(big, s).filter(isNook).length;
      expect(library(big, s, 'wizard', 'occupied').some(isNook), s).toBe(false);
    }
    expect(found).toBeGreaterThan(30);
  });

  test('(j bis) objets d\'appoint : à leur place, et à l\'abandon échelles tombées et livres jetés', () => {
    const rect = { x: 2, y: 2, w: 18, h: 17 };
    const level = roomWithWestDoor(rect);
    const inside = inRect(rect);
    const kinds = new Set<string>();
    let ladders = 0, againstEnd = 0, lecterns = 0, byTable = 0;
    for (const s of SEEDS.slice(0, 20)) {
      const props = library(level, s);
      expectNooksClear(props, inside, s);
      const at = new Map<string, PlacedProp>();
      for (const p of props) for (const c of cellsOf(p)) at.set(pointKey(c), p);
      for (const p of props.filter(isNook)) {
        kinds.add(p.prop);
        expect(p.tilt, s).toBeUndefined();
        if (p.prop === 'library-ladder') {
          ladders++;
          // dos au bout d'un rayonnage ou à un mur
          const [dx, dy] = ({ 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] } as const)[p.rot];
          const back = at.get(pointKey({ x: p.x + dx, y: p.y + dy }));
          const wall = !inside(p.x + dx, p.y + dy);
          expect(wall || (back !== undefined && isShelf(back)), `${s} échelle en ${p.x},${p.y}`).toBe(true);
          if (back && (dx !== 0 ? back.w > back.h : back.h > back.w)) againstEnd++;
        }
        if (p.prop === 'lectern') {
          lecterns++;
          if (props.some((t) => t.prop === 'table' && Math.max(t.x - p.x, p.x - (t.x + t.w - 1), t.y - p.y, p.y - (t.y + t.h - 1)) === 1)) byTable++;
        }
      }
    }
    expect([...kinds].sort()).toEqual([...NOOKS].sort());
    expect(againstEnd / ladders).toBeGreaterThan(0.1);
    expect(byTable).toBeGreaterThanOrEqual(20);
    expect(lecterns).toBeGreaterThan(byTable);
    // À l'abandon : toutes les échelles tombées (50 à 80°), deux fois plus de livres, portes reliées
    let piles = 0, ruinedPiles = 0;
    for (const s of SEEDS.slice(0, 20)) {
      piles += library(level, s).filter((p) => p.prop === 'book-pile').length;
      const props = library(level, s, 'wizard', 'ruined');
      expect(library(level, s, 'wizard', 'ruined'), s).toEqual(props);
      ruinedPiles += props.filter((p) => p.prop === 'book-pile').length;
      for (const p of props.filter((q) => q.prop === 'library-ladder')) {
        expect(Math.abs(p.tilt ?? 0), s).toBeGreaterThanOrEqual(50);
        expect(Math.abs(p.tilt ?? 0), s).toBeLessThanOrEqual(80);
      }
      const room = level.rooms[0]!;
      const pass = new Set(shapeCells(room.shape).map(pointKey));
      for (const p of props) for (const c of cellsOf(p)) pass.delete(pointKey(c));
      expect(openingComponents(openingsOf(room, floorOwners(level)), pass), s).toBe(1);
    }
    expect(ruinedPiles).toBeGreaterThan(piles);
  });

  test('(g) même seed, même disposition', () => {
    for (const s of SEEDS.slice(0, 10)) expect(library(big, s)).toEqual(library(big, s));
  });
});
