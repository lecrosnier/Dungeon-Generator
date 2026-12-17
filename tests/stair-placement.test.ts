import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, rectsOverlap, type Rect } from '../src/core/geometry';
import type { Footprint, GenerationParams, Level, Room } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { shapeCells } from '../src/core/shapes';
import type { FrozenContour } from '../src/core/stack';
import { assignFunctions } from '../src/decor/assign';
import type { ThemeId } from '../src/decor/ids';
import { labelCells } from '../src/decor/label';
import { doorApproach, floorOwners } from '../src/decor/openings';
import { getTheme } from '../src/decor/themes';
import { bandRects } from '../src/gen/building/footprint';
import { canonicalRect, orientRect } from '../src/gen/building/orient';
import { contourRect } from '../src/gen/fallback';
import { generate } from '../src/gen/generate';
import { contourOf, generateLevel } from '../src/gen/level';
import { allowedZone, contourHolds, drawUpperBands, placeStairway } from '../src/gen/stairPlacement';
import { buildGeometry } from '../src/render/geometry';
import { pillarCenters } from '../src/render/parts/pillars';

type Bands = FrozenContour & { kind: 'bands' };
const FOOTPRINTS: Footprint[] = ['rect', 't', 'cross', 'u'];
const MODES = ['rect', 'varied', 'caves', 'cavern', 'mixed'] as const;

function symParams(i: number, over: Partial<GenerationParams> = {}): GenerationParams {
  return normalizeParams({
    seed: 'sp' + i, symmetric: true, roomCount: 8 + (i % 20), footprint: FOOTPRINTS[i % 4],
    roomShapes: i % 2 ? 'varied' : 'rect', entrance: (['edge-s', 'edge-n', 'edge-e', 'edge-w', 'center'] as const)[i % 5], ...over,
  });
}

const levelOf = (p: GenerationParams): Level => generate(p).levels[0]!;
const fnsOf = (lv: Level, theme: ThemeId | 'none', seed: string) =>
  theme === 'none' ? new Map<number, string>() : assignFunctions(lv, getTheme(theme), seed);

/** Mémoïsation par niveau (l'oracle des zones libres parcourt toutes les fenêtres 3×3). */
function memo<T>(f: (lv: Level) => T): (lv: Level) => T {
  const cache = new WeakMap<Level, T>();
  return (lv) => {
    if (!cache.has(lv)) cache.set(lv, f(lv));
    return cache.get(lv)!;
  };
}

/** Salles atteignables depuis la salle d'entrée. */
const accessible = memo(accessibleOf);
function accessibleOf(lv: Level): Set<number> {
  const start = lv.rooms.find((r) => r.role === 'entrance') ?? lv.rooms[0]!;
  const seen = new Set([start.id]);
  const todo = [start.id];
  while (todo.length) {
    const id = todo.pop()!;
    for (const k of lv.connections) {
      const o = k.a === id ? k.b : k.b === id ? k.a : null;
      if (o !== null && !seen.has(o)) { seen.add(o); todo.push(o); }
    }
  }
  return seen;
}

/** Salle dont le sol (cases pleines) contient toute la zone, ou undefined. */
const partialOf = memo((lv) => new Set(buildGeometry(lv).partialCells.map(pointKey)));
const cellsOf = memo((lv) => new Map(lv.rooms.map((r) => [r.id, new Set(shapeCells(r.shape).map(pointKey))])));
const ownersOf = memo(floorOwners);
function hostRoom(lv: Level, z: Rect): Room | undefined {
  const partial = partialOf(lv);
  const keys = rectCells(z).map(pointKey);
  return lv.rooms.find((r) => keys.every((k) => cellsOf(lv).get(r.id)!.has(k) && !partial.has(k)));
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const grow = (r: Rect): Rect => ({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 });

/** Cases interdites d'une salle : abords des portes, numéro, piliers (si la salle en a). */
function blockedOf(lv: Level, room: Room, pillarRooms: readonly number[]): Set<string> {
  const blocked = new Set([...doorApproach(room, ownersOf(lv)), ...labelCells(room, 0)]);
  if (pillarRooms.includes(room.id)) {
    for (const [cx, cy] of pillarCenters(room, lv)) {
      for (const x of [Math.floor(cx - 0.25), Math.floor(cx + 0.25)]) for (const y of [Math.floor(cy - 0.25), Math.floor(cy + 0.25)]) blocked.add(`${x},${y}`);
    }
  }
  return blocked;
}

/**
 * Zone 3×3 libre : sol plein d'une salle ordinaire accessible, à une case des bornes, hors abords des portes,
 * numéro, piliers, et à une case au moins des cages existantes ; message d'écart ou null.
 */
function freeFault(lv: Level, z: Rect, existing: readonly Rect[], pillarRooms: readonly number[] = []): string | null {
  if (z.w !== 3 || z.h !== 3) return 'taille';
  const b = lv.bounds;
  if (!(z.x >= b.x + 1 && z.y >= b.y + 1 && z.x + z.w <= b.x + b.w - 1 && z.y + z.h <= b.y + b.h - 1)) return 'bornes';
  const room = hostRoom(lv, z);
  if (!room) return 'hors sol';
  if (room.gallery || room.court || room.stairs) return 'salle non ordinaire';
  if (!accessible(lv).has(room.id)) return 'inaccessible';
  const blocked = blockedOf(lv, room, pillarRooms);
  if (rectCells(z).some((c) => blocked.has(pointKey(c)))) return 'abords, numéro ou piliers';
  if (existing.some((e) => overlaps(grow(z), e))) return 'cage existante';
  return null;
}

/** Toutes les zones libres du niveau (oracle indépendant de l'implémentation). */
function freeZones(lv: Level, existing: readonly Rect[] = [], pillarRooms: readonly number[] = []): { rect: Rect; room: Room }[] {
  const out: { rect: Rect; room: Room }[] = [];
  const reach = accessible(lv);
  const partial = partialOf(lv);
  const b = lv.bounds;
  for (const room of lv.rooms) {
    if (room.gallery || room.court || room.stairs || !reach.has(room.id)) continue;
    const floor = cellsOf(lv).get(room.id)!;
    const blocked = blockedOf(lv, room, pillarRooms);
    const r = room.shape.rect;
    for (let y = r.y; y + 3 <= r.y + r.h; y++) {
      for (let x = r.x; x + 3 <= r.x + r.w; x++) {
        const rect = { x, y, w: 3, h: 3 };
        if (x < b.x + 1 || y < b.y + 1 || x + 3 > b.x + b.w - 1 || y + 3 > b.y + b.h - 1) continue;
        const ok = (k: string) => floor.has(k) && !partial.has(k) && !blocked.has(k);
        if (!rectCells(rect).every((c) => ok(pointKey(c)))) continue;
        if (existing.some((e) => overlaps(grow(rect), e))) continue;
        out.push({ rect, room });
      }
    }
  }
  return out;
}

/**
 * La zone est libre si le niveau en offre une, sinon au moins dans le sol d'une salle accessible. Bâtiment
 * symétrique : les zones qui pourront devenir des cages (`canon(lv).fits`) passent d'abord, à tout degré
 * d'exigence ; une zone libre de ce genre est donc choisie s'il en existe, et une zone qui n'en est pas une n'est
 * choisie qu'à défaut de toute autre, libre si possible.
 */
function expectPlaced(lv: Level, z: Rect, existing: readonly Rect[], label: string, pillarRooms: readonly number[] = []): Room {
  const room = hostRoom(lv, z);
  expect(room, label).toBeDefined();
  expect(accessible(lv).has(room!.id), label).toBe(true);
  const free = freeZones(lv, existing, pillarRooms);
  const fits = lv.building ? canon(lv).fits : () => true;
  if (free.some((f) => fits(f.rect))) expect(fits(z), `${label} cage possible`).toBe(true);
  if (free.some((f) => fits(f.rect)) || (!fits(z) && free.length > 0)) expect(freeFault(lv, z, existing, pillarRooms), label).toBeNull();
  for (const e of existing) expect(overlaps(z, e), label).toBe(false);
  return room!;
}

/** Repère canonique d'un niveau symétrique : reflet, bande, aile, bord de l'axe, mur extérieur. */
function canon(lv: Level) {
  const { bands, side, origin } = lv.building!;
  const { axis, rects, bounds } = bandRects(bands);
  const toC = (r: Rect) => canonicalRect(side, bounds.w, bounds.h)({ ...r, x: r.x - origin.x, y: r.y - origin.y });
  const toCommon = (r: Rect) => { const o = orientRect(side, bounds.w, bounds.h)(r); return { ...o, x: o.x + origin.x, y: o.y + origin.y }; };
  const mirror = (r: Rect) => { const c = toC(r); return toCommon({ ...c, x: 2 * axis - c.x - c.w + 1 }); };
  const inF = (x: number, y: number) => rects.some((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
  const band = (r: Rect) => { const c = toC(r); return rects.findIndex((q) => c.y >= q.y && c.y < q.y + q.h); };
  const crosses = (r: Rect) => { const c = toC(r); return c.x <= axis && c.x + c.w > axis; };
  const wing = (room: Room) => !crosses(room.shape.rect) && !room.gallery && !room.court && !room.stairs && !room.big;
  /** Salle voisine (au-delà d'un mur) d'une salle d'axe autre que la grande salle. */
  const bordersAxis = (room: Room) => {
    const axisCells = new Set(lv.rooms.filter((r) => r.id !== room.id && !r.big && crosses(r.shape.rect)).flatMap((r) => shapeCells(r.shape).map(pointKey)));
    return shapeCells(room.shape).some((c) => [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => axisCells.has(`${c.x + dx!},${c.y + dy!}`)));
  };
  const exterior = (r: Rect) => {
    const c = toC(r);
    const sides: [number, number][][] = [
      [0, 1, 2].map((i) => [c.x + i, c.y - 1]), [0, 1, 2].map((i) => [c.x + i, c.y + 3]),
      [0, 1, 2].map((i) => [c.x - 1, c.y + i]), [0, 1, 2].map((i) => [c.x + 3, c.y + i]),
    ];
    const out: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    return sides.some((cells, k) => cells.every(([x, y]) => !inF(x, y) && !inF(x + out[k]![0], y + out[k]![1])));
  };
  /** Zone qui pourra devenir une cage : hors de la bande de la grande salle, à deux cases au moins de l'axe. */
  const fits = (r: Rect) => { const c = toC(r); return band(r) >= 1 && (c.x + c.w - 1 <= axis - 2 || c.x >= axis + 2); };
  return { mirror, band, wing, bordersAxis, exterior, fits };
}

const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const area = (r: Room) => shapeCells(r.shape).length;

describe('placeStairway : zone libre', () => {
  test('tous les modes, montée et descente, avec cage existante et piliers', () => {
    let strict = 0;
    for (let i = 0; i < 80; i++) {
      const p = i % 4 === 3 ? symParams(i) : normalizeParams({ seed: 'fz' + i, roomShapes: MODES[i % 5], roomCount: 6 + (i % 15) });
      const lv = levelOf(p);
      const theme = (['castle', 'mine', 'none', 'temple', 'goblin'] as const)[i % 5]!;
      const functions = fnsOf(lv, theme, p.seed);
      const pillarRooms = i % 3 === 0 ? lv.rooms.map((r) => r.id) : [];
      const first = placeStairway(lv, { theme, direction: 'down', functions, pillarRooms });
      expect(first.length, `${i}`).toBe(1);
      expectPlaced(lv, first[0]!, [], `${i} down`, pillarRooms);
      if (freeFault(lv, first[0]!, [], pillarRooms) === null) strict++;
      const up = placeStairway(lv, { theme, direction: 'up', functions, existing: first, pillarRooms });
      for (const z of up) expectPlaced(lv, z, first, `${i} up`, pillarRooms);
    }
    expect(strict).toBeGreaterThanOrEqual(60);
  });

  test('ne modifie pas le niveau', () => {
    const lv = levelOf(symParams(2));
    const before = JSON.stringify(lv);
    placeStairway(lv, { theme: 'castle', direction: 'up', functions: new Map() });
    placeStairway(lv, { theme: 'castle', direction: 'down', functions: new Map() });
    expect(JSON.stringify(lv)).toBe(before);
  });

  test('déterministe', () => {
    const lv = levelOf(normalizeParams({ seed: 'det', roomShapes: 'varied' }));
    const ctx = { theme: 'castle' as const, direction: 'down' as const, functions: fnsOf(lv, 'castle', 'det') };
    expect(placeStairway(lv, ctx)).toEqual(placeStairway(lv, ctx));
  });
});

describe('placeStairway : château symétrique', () => {
  test("montée : deux zones en miroir, contre l'axe dans la bande après la grande salle si elles le permettent", () => {
    let pairs = 0, honour = 0;
    for (let i = 0; i < 40; i++) {
      const p = symParams(i);
      const lv = levelOf(p);
      const c = canon(lv);
      const zones = placeStairway(lv, { theme: 'castle', direction: 'up', functions: fnsOf(lv, 'castle', p.seed) });
      for (const z of zones) expectPlaced(lv, z, [], `${i}`);
      const free = freeZones(lv);
      const mirrored = free.filter((f) => c.fits(f.rect) && free.some((g) => same(g.rect, c.mirror(f.rect)) && g.room.id !== f.room.id));
      const best = mirrored.filter((f) => c.band(f.rect) === 1 && c.bordersAxis(f.room));
      expect(zones.length, `${i}`).toBe(mirrored.length > 0 ? 2 : 1);
      if (zones.length !== 2) continue;
      pairs++;
      expect(same(c.mirror(zones[0]!), zones[1]!), `${i} miroir`).toBe(true);
      expect(hostRoom(lv, zones[0]!)!.id).not.toBe(hostRoom(lv, zones[1]!)!.id);
      const room = hostRoom(lv, zones[0]!)!;
      if (best.length > 0) {
        honour++;
        expect(c.band(zones[0]!) === 1 && c.bordersAxis(room), `${i} bande 1 contre l'axe`).toBe(true);
      }
    }
    expect(pairs).toBeGreaterThanOrEqual(30);
    expect(honour).toBeGreaterThanOrEqual(15);
  });

  test("descente : une zone dans une aile, contre le mur extérieur, fonction préférée si possible", () => {
    const prefs = getTheme('castle').stairFunctions!;
    let preferred = 0;
    for (let i = 0; i < 40; i++) {
      const p = symParams(i);
      const lv = levelOf(p);
      const c = canon(lv);
      const functions = fnsOf(lv, 'castle', p.seed);
      const zones = placeStairway(lv, { theme: 'castle', direction: 'down', functions });
      expect(zones.length, `${i}`).toBe(1);
      const room = expectPlaced(lv, zones[0]!, [], `${i}`);
      const good = freeZones(lv).filter((f) => c.fits(f.rect) && c.wing(f.room) && c.exterior(f.rect));
      if (good.length === 0) continue;
      expect(c.wing(room), `${i} aile`).toBe(true);
      expect(c.exterior(zones[0]!), `${i} mur extérieur`).toBe(true);
      if (good.some((f) => prefs.includes(functions.get(f.room.id) ?? ''))) {
        preferred++;
        expect(prefs, `${i} fonction`).toContain(functions.get(room.id));
      }
    }
    expect(preferred).toBeGreaterThanOrEqual(10);
  });
});

describe('placeStairway : non symétrique', () => {
  test("descente : salle d'une fonction préférée si l'une a une zone libre", () => {
    let preferred = 0;
    for (let i = 0; i < 30; i++) {
      const p = normalizeParams({ seed: 'nd' + i, roomShapes: i % 2 ? 'varied' : 'rect', roomCount: 10 + (i % 10) });
      const lv = levelOf(p);
      const functions = fnsOf(lv, 'dwarf', p.seed);
      const [z] = placeStairway(lv, { theme: 'dwarf', direction: 'down', functions });
      const room = expectPlaced(lv, z!, [], `${i}`);
      if (freeZones(lv).some((f) => ['storeroom', 'forge'].includes(functions.get(f.room.id) ?? ''))) {
        preferred++;
        expect(['storeroom', 'forge'], `${i}`).toContain(functions.get(room.id));
      }
    }
    expect(preferred).toBeGreaterThanOrEqual(10);
  });

  test("descente sans fonction préférée : la zone libre la plus loin de l'entrée ; montée : la plus grande salle", () => {
    for (let i = 0; i < 30; i++) {
      const p = normalizeParams({ seed: 'nu' + i, roomShapes: i % 2 ? 'varied' : 'rect', roomCount: 10 + (i % 10) });
      const lv = levelOf(p);
      const free = freeZones(lv);
      if (free.length === 0) continue;
      const door = lv.doors.find((d) => d.outside)!;
      const far = (r: Rect) => Math.hypot(r.x + 1.5 - door.at.x - 0.5, r.y + 1.5 - door.at.y - 0.5);
      const [down] = placeStairway(lv, { theme: 'none', direction: 'down', functions: new Map() });
      expect(far(down!), `${i}`).toBeCloseTo(Math.max(...free.map((f) => far(f.rect))));
      const [up] = placeStairway(lv, { theme: 'none', direction: 'up', functions: new Map() });
      expect(area(expectPlaced(lv, up!, [], `${i}`)), `${i}`).toBe(Math.max(...free.map((f) => area(f.room))));
    }
  });

  test('Tour de sorcier : colimaçon existant repris tel quel, salle ronde de préférence', () => {
    let round = 0;
    for (let i = 0; i < 20; i++) {
      const p = normalizeParams({ seed: 'wz' + i, roomShapes: 'varied', roundRooms: 2, roomCount: 10 });
      const lv = levelOf(p);
      const functions = fnsOf(lv, 'wizard', p.seed);
      const spiral = placeStairway(lv, { theme: 'wizard', direction: 'up', functions });
      expect(spiral.length).toBe(1);
      const room = expectPlaced(lv, spiral[0]!, [], `${i}`);
      expect(placeStairway(lv, { theme: 'wizard', direction: 'down', spiral: true, functions, existing: spiral, spiralZones: spiral })).toEqual(spiral);
      // seuls deux colimaçons partagent une zone : sinon une zone libre, hors de l'existante
      for (const other of [
        placeStairway(lv, { theme: 'wizard', direction: 'down', spiral: true, functions, existing: spiral }),
        placeStairway(lv, { theme: 'wizard', direction: 'down', functions, existing: spiral, spiralZones: spiral }),
      ]) expect(other.some((r) => rectsOverlap(r, spiral[0]!)), `${i}`).toBe(false);
      if (freeZones(lv).some((f) => f.room.shape.kind === 'round')) {
        round++;
        expect(room.shape.kind, `${i}`).toBe('round');
      }
    }
    expect(round).toBeGreaterThanOrEqual(5);
  });
});

describe('placeStairway : repli', () => {
  test('aucune zone libre : une zone quand même, dans le sol d\'une salle accessible', () => {
    // salle d'entrée 4×4 (porte au sud, numéro au centre) ; salle 7×7 isolée, inaccessible
    const lv: Level = {
      index: 0,
      bounds: { x: 0, y: 0, w: 20, h: 12 },
      rooms: [
        { id: 1, shape: { kind: 'rect', rect: { x: 1, y: 1, w: 4, h: 4 } }, role: 'entrance', depth: 0 },
        { id: 2, shape: { kind: 'rect', rect: { x: 10, y: 1, w: 7, h: 7 } }, role: 'normal', depth: 1 },
      ],
      corridors: [],
      doors: [{ id: 0, at: { x: 2, y: 5 }, orientation: 'h', kind: 'normal', outside: true }],
      connections: [],
    };
    expect(freeZones(lv)).toEqual([]);
    for (const direction of ['up', 'down'] as const) {
      const zones = placeStairway(lv, { theme: 'none', direction, functions: new Map() });
      expect(zones.length).toBe(1);
      const room = hostRoom(lv, zones[0]!);
      expect(room?.id).toBe(1);
    }
  });

  // entrée : boyau 2×12 (la plus grande, sans 3×3) ; salle 3×3 accessible, déjà occupée par un escalier ; cage
  // d'escalier 3×3 accessible
  const thin = (stairs: boolean): Level => ({
    index: 0,
    bounds: { x: 0, y: 0, w: 30, h: 20 },
    rooms: [
      { id: 1, shape: { kind: 'rect', rect: { x: 1, y: 1, w: 2, h: 12 } }, role: 'entrance', depth: 0 },
      { id: 2, shape: { kind: 'rect', rect: { x: 6, y: 2, w: 3, h: 3 } }, role: 'normal', depth: 1 },
      { id: 3, shape: { kind: 'rect', rect: { x: 12, y: 2, w: 3, h: 3 } }, role: 'normal', depth: 1, ...(stairs ? { stairs: true as const } : {}) },
    ],
    corridors: [],
    doors: [{ id: 0, at: { x: 1, y: 13 }, orientation: 'h', kind: 'normal', outside: true }],
    connections: [
      { id: 0, a: 1, b: 2, via: { kind: 'open' }, isLoop: false },
      { id: 1, a: 2, b: 3, via: { kind: 'open' }, isLoop: false },
    ],
  });

  test('dernier recours : jamais en partie dans la roche s\'il existe 3×3 cases de sol accessibles', () => {
    const lv = thin(true);
    const taken = { x: 6, y: 2, w: 3, h: 3 };
    for (const direction of ['up', 'down'] as const) {
      // la salle 2 (zone existante) plutôt que la plus grande salle, sans 3×3 de sol
      expect(placeStairway(lv, { theme: 'none', direction, functions: new Map(), existing: [taken] })).toEqual([taken]);
    }
  });

  test('les cages d\'escalier ne reçoivent jamais d\'escalier, à aucun degré', () => {
    for (const direction of ['up', 'down'] as const) {
      // sans cage : la salle 3 est libre ; cage : la salle 2, même chevauchant l'escalier existant
      expect(placeStairway(thin(false), { theme: 'none', direction, functions: new Map(), existing: [{ x: 6, y: 2, w: 3, h: 3 }] }))
        .toEqual([{ x: 12, y: 2, w: 3, h: 3 }]);
      expect(placeStairway(thin(true), { theme: 'none', direction, functions: new Map() })).toEqual([{ x: 6, y: 2, w: 3, h: 3 }]);
    }
  });

  test('contour figé : la zone tient dans le sol des bandes (niveau de secours dans un contour de bâtiment)', () => {
    for (let i = 0; i < 20; i++) {
      const lv = levelOf(symParams(i));
      const c = contourOf(generate(symParams(i))) as Bands;
      for (const direction of ['up', 'down'] as const) {
        for (const z of placeStairway(lv, { theme: 'castle', direction, functions: new Map(), contour: c })) {
          expect(contourHolds(c, z), `${i}`).toBe(true);
        }
      }
      // contour de zone plus petit que le niveau : zones à une case au moins de son bord
      const r = lv.bounds;
      const zone: FrozenContour = { kind: 'zone', rect: { x: r.x, y: r.y, w: Math.ceil(r.w / 2), h: r.h } };
      const [z] = placeStairway(lv, { theme: 'castle', direction: 'down', functions: new Map(), contour: zone });
      if (freeZones(lv).some((f) => contourHolds(zone, f.rect))) expect(contourHolds(zone, z!), `${i} zone`).toBe(true);
    }
  });
});

describe('zones permises', () => {
  test('allowedZone : bandes au-dessus d\'un symétrique, englobant, sous-sol agrandi d\'un tiers', () => {
    for (let i = 0; i < 50; i++) {
      const p = i % 2 ? symParams(i) : normalizeParams({ seed: 'az' + i, roomShapes: MODES[i % 5] });
      const c = contourOf(generate(p));
      const box = contourRect(c);
      const up = allowedZone(c, 'up');
      if (c.kind === 'bands') expect(up).toEqual(c);
      else expect(up).toEqual({ kind: 'zone', rect: box });
      const down = allowedZone(c, 'down');
      expect(down.kind).toBe('zone');
      const r = contourRect(down);
      const dx = Math.round(box.w / 3), dy = Math.round(box.h / 3);
      expect(r).toEqual({ x: box.x - dx, y: box.y - dy, w: box.w + 2 * dx, h: box.h + 2 * dy });
    }
  });

  test('drawUpperBands : zones hors du sol du dessous (précondition non tenue) → bandes du dessous telles quelles', () => {
    for (let i = 0; i < 10; i++) {
      const below = contourOf(generate(symParams(i))) as Bands;
      const outside = { x: below.origin.x - 10, y: below.origin.y - 10, w: 3, h: 3 };
      expect(drawUpperBands(new Rng('pre' + i), below, 6, [outside])).toEqual(below);
    }
  });

  test('drawUpperBands : bandes contenues, même axe, zones contenues (50 seeds)', () => {
    let built = 0;
    for (let i = 0; i < 50; i++) {
      const p = symParams(i);
      const d = generate(p);
      const lv = d.levels[0]!;
      const below = contourOf(d) as Bands;
      const zones = placeStairway(lv, { theme: 'castle', direction: 'up', functions: fnsOf(lv, 'castle', p.seed) });
      const roomCount = Math.max(4, Math.round(0.6 * p.roomCount));
      const upper = drawUpperBands(new Rng('ub' + i), below, roomCount, zones);
      expect(upper.kind).toBe('bands');
      if (upper.kind !== 'bands') continue;
      expect(upper.side).toBe(below.side);
      const common = (c: Bands) => {
        const { rects, bounds } = bandRects(c.bands);
        return rects.map((r) => { const o = orientRect(c.side, bounds.w, bounds.h)(r); return { ...o, x: o.x + c.origin.x, y: o.y + c.origin.y }; });
      };
      const lower = common(below);
      const inside = (a: Rect, b: Rect) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
      for (const r of common(upper)) expect(lower.some((q) => inside(r, q)), `${i} bande`).toBe(true);
      for (const z of zones) expect(common(upper).some((q) => inside(z, q)), `${i} zone`).toBe(true);
      // même axe : la colonne (ou rangée) d'axe tombe au même endroit du repère commun
      const axisAt = (c: Bands) => (c.side === 'n' || c.side === 's' ? c.origin.x : c.origin.y) + bandRects(c.bands).axis;
      expect(axisAt(upper), `${i} axe`).toBe(axisAt(below));
      expect(upper.bands.length).toBeGreaterThanOrEqual(2);
      if (i < 15) {
        const q = { ...p, roomCount, seed: p.seed + '-up' };
        const out = generateLevel(q, { floor: 1, contour: upper, anchors: [{ at: zones, arrival: true }], multi: true });
        if (!out.warnings.some((w) => w.code === 'stair-fallback')) built++;
      }
    }
    expect(built).toBeGreaterThanOrEqual(12);
  });
});
