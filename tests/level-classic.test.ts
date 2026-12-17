import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, type Rect } from '../src/core/geometry';
import type { Dungeon, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeCells } from '../src/core/shapes';
import { Rng } from '../src/core/rng';
import { contourFloors, contourInnerWalls, fallbackLevel } from '../src/gen/fallback';
import { finish, generate, hashDungeon } from '../src/gen/generate';
import { generateLevel, type LevelConstraints } from '../src/gen/level';
import { checkInvariants } from './invariants';

type RoomShapeMode = GenerationParams['roomShapes'];
const MODES: RoomShapeMode[] = ['rect', 'varied', 'caves', 'cavern', 'mixed'];

function params(mode: RoomShapeMode, i: number, over: Partial<GenerationParams> = {}): GenerationParams {
  return normalizeParams({ seed: `lc-${mode}-${i}`, roomShapes: mode, roomCount: 6 + (i % 10), ...over });
}

/** Contour de zone d'un sous-sol, décalé dans le repère commun. */
function zoneOf(i: number): Rect {
  return { x: -10 + (i % 7), y: 4 - (i % 5), w: 46 + (i % 4) * 4, h: 42 + (i % 3) * 5 };
}

/** Deux zones 3×3 éloignées dans la zone : une à gauche, une à droite. */
function anchorsIn(z: Rect, i: number): [Rect, Rect] {
  const span = z.h - 15;
  return [
    { x: z.x + 7 + ((i * 3) % 6), y: z.y + 7 + ((i * 5) % span), w: 3, h: 3 },
    { x: z.x + z.w - 10 - ((i * 7) % 6), y: z.y + 7 + ((i * 11) % span), w: 3, h: 3 },
  ];
}

const covers = (cells: ReadonlySet<string>, z: Rect) => rectCells(z).every((c) => cells.has(pointKey(c)));

/** Salles dont le sol couvre entièrement la zone. */
function coveringRooms(lv: Level, z: Rect): number[] {
  return lv.rooms.filter((r) => covers(new Set(shapeCells(r.shape).map(pointKey)), z)).map((r) => r.id);
}

/** Chaque zone est couverte par une salle ordinaire (ni cage, ni galerie) ; renvoie les salles. */
function expectCovered(lv: Level, zones: readonly Rect[], label: string): number[] {
  return zones.map((z) => {
    const ids = coveringRooms(lv, z);
    expect(ids.length, `${label} zone ${JSON.stringify(z)}`).toBe(1);
    const room = lv.rooms.find((r) => r.id === ids[0])!;
    expect(room.stairs, label).toBeUndefined();
    expect(room.gallery, label).toBeUndefined();
    return room.id;
  });
}

/** Bornes et cases (sol, couloirs, portes ; porte extérieure exceptée si `outsideDoor`) dans le rectangle. */
function expectInside(lv: Level, z: Rect, label: string, outsideDoor = true): void {
  const inside = (p: { x: number; y: number }) => p.x >= z.x && p.y >= z.y && p.x < z.x + z.w && p.y < z.y + z.h;
  const b = lv.bounds;
  expect(b.x >= z.x && b.y >= z.y && b.x + b.w <= z.x + z.w && b.y + b.h <= z.y + z.h, `${label} bornes ${JSON.stringify(b)}`).toBe(true);
  const out = [
    ...lv.rooms.flatMap((r) => shapeCells(r.shape)),
    ...lv.corridors.flatMap((c) => c.cells),
    ...lv.doors.filter((d) => outsideDoor || !d.outside).map((d) => d.at),
  ].filter((p) => !inside(p));
  expect(out, label).toEqual([]);
}

/** Salles accessibles depuis la salle `from` par les connexions. */
function reachable(lv: Level, from: number): Set<number> {
  const seen = new Set([from]);
  for (const queue = [from]; queue.length > 0; ) {
    const u = queue.shift()!;
    for (const k of lv.connections) {
      const v = k.a === u ? k.b : k.b === u ? k.a : -1;
      if (v > 0 && !seen.has(v)) { seen.add(v); queue.push(v); }
    }
  }
  return seen;
}

/** Erreurs d'invariants, sans celles de la marge d'une case (zone collée au bord du contour). */
const withoutMargin = (d: Dungeon) => checkInvariants(d, d.params).filter((e) => !e.includes('hors de la zone moins la marge'));

const fallback = (d: Dungeon) => d.warnings.some((w) => w.code === 'stair-fallback');

describe('generateLevel : donjons classiques et grottes sous contraintes', () => {
  for (const mode of MODES) {
    test(`${mode} : sous-sol, arrivée et second escalier couverts, dans le contour`, () => {
      let fallbacks = 0;
      for (let i = 0; i < 30; i++) {
        const p = params(mode, i);
        const zone = zoneOf(i);
        const [arrival, other] = anchorsIn(zone, i);
        const c: LevelConstraints = {
          floor: -1, contour: { kind: 'zone', rect: zone }, multi: true,
          anchors: [{ at: [arrival], arrival: true }, { at: [other], arrival: false }],
        };
        const out = generateLevel(p, c);
        const label = `${mode} #${i}`;
        const lv = out.levels[0]!;
        if (fallback(out)) fallbacks++;
        expect(lv.index, label).toBe(-1);
        expect(checkInvariants(out, out.params), label).toEqual([]);
        const [entry] = expectCovered(lv, [arrival, other], label);
        expect(lv.rooms[0]!.role).toBe('entrance');
        expect(entry, label).toBe(lv.rooms[0]!.id);
        expect(lv.doors.filter((d) => d.outside), label).toEqual([]);
        expectInside(lv, zone, label);
      }
      expect(fallbacks, mode).toBeLessThanOrEqual(2);
    });

    test(`${mode} : rez-de-chaussée avec deux escaliers, porte extérieure gardée`, () => {
      for (let i = 0; i < 12; i++) {
        const p = params(mode, i, { entrance: (['edge-s', 'edge-n', 'edge-any', 'center'] as const)[i % 4] });
        const zone = zoneOf(i);
        const zones = anchorsIn(zone, i);
        const c: LevelConstraints = {
          floor: 0, contour: { kind: 'zone', rect: zone }, multi: true,
          anchors: [{ at: [zones[0]], arrival: false }, { at: [zones[1]], arrival: false }],
        };
        const out = generateLevel(p, c);
        const label = `${mode} rdc #${i}`;
        const lv = out.levels[0]!;
        expect(lv.index, label).toBe(0);
        expect(checkInvariants(out, out.params), label).toEqual([]);
        expectCovered(lv, zones, label);
        expect(lv.doors.filter((d) => d.outside).length, label).toBe(1);
        expectInside(lv, zone, label);
      }
    });

    test(`${mode} : sans contour, la zone de travail suit les escaliers`, () => {
      for (let i = 0; i < 8; i++) {
        const p = params(mode, i);
        const arrival: Rect = { x: -40 + i * 3, y: 25 - i, w: 3, h: 3 };
        const c: LevelConstraints = { floor: -2, multi: true, anchors: [{ at: [arrival], arrival: true }] };
        const out = generateLevel(p, c);
        const label = `${mode} libre #${i}`;
        const lv = out.levels[0]!;
        expect(checkInvariants(out, out.params), label).toEqual([]);
        const [entry] = expectCovered(lv, [arrival], label);
        expect(entry, label).toBe(lv.rooms[0]!.id);
      }
    });

    test(`${mode} : zone impossible → génération de secours, sans exception`, () => {
      const zone: Rect = { x: 2, y: -1, w: 6, h: 6 };
      const zones: Rect[] = [{ x: 2, y: -1, w: 3, h: 3 }, { x: 5, y: 2, w: 3, h: 3 }];
      for (const floor of [-1, 0]) {
        const c: LevelConstraints = {
          floor, contour: { kind: 'zone', rect: zone }, multi: true,
          anchors: [{ at: [zones[0]!], arrival: floor !== 0 }, { at: [zones[1]!], arrival: false }],
        };
        const out = generateLevel(params(mode, 3, { roomCount: 10 }), c);
        const label = `${mode} impossible ${floor}`;
        const lv = out.levels[0]!;
        expect(fallback(out), label).toBe(true);
        // Zones collées au bord : le sol touche le bord du contour. Au rez-de-chaussée, la salle remplit tout le
        // contour : la porte extérieure ne peut être qu'une case au-delà (seul dépassement admis).
        if (floor !== 0) expect(withoutMargin(out), label).toEqual([]);
        expectInside(lv, zone, label, floor !== 0);
        const [first, second] = zones.map((z) => coveringRooms(lv, z));
        expect(first!.length, label).toBe(1);
        expect(second!.length, label).toBe(1);
        expect(reachable(lv, lv.rooms[0]!.id).has(second![0]!), label).toBe(true);
        if (floor !== 0) expect(first![0], label).toBe(lv.rooms[0]!.id);
      }
    });

    test(`${mode} : déterminisme`, () => {
      const zone = zoneOf(5);
      const [arrival, other] = anchorsIn(zone, 5);
      const c: LevelConstraints = {
        floor: -1, contour: { kind: 'zone', rect: zone }, multi: true,
        anchors: [{ at: [arrival], arrival: true }, { at: [other], arrival: false }],
      };
      const a = hashDungeon(generateLevel(params(mode, 5), c));
      const b = hashDungeon(generateLevel(params(mode, 6), c));
      expect(b).not.toBe(a);
      expect(hashDungeon(generateLevel(params(mode, 5), c))).toBe(a);
    });
  }

  test('une extrémité d’escalier compte dans le nombre de salles', () => {
    for (const mode of ['rect', 'varied'] as const) {
      for (let i = 0; i < 10; i++) {
        const p = params(mode, i, { roomCount: 10 });
        const zone = zoneOf(i);
        const zones = anchorsIn(zone, i);
        const out = generateLevel(p, {
          floor: -1, contour: { kind: 'zone', rect: zone }, multi: true,
          anchors: [{ at: [zones[0]], arrival: true }, { at: [zones[1]], arrival: false }],
        });
        const lv = out.levels[0]!;
        expectCovered(lv, zones, `${mode} #${i}`);
        // Les deux salles d'escalier sont parmi les 10 salles demandées, pas en plus.
        expect(lv.rooms.length, `${mode} #${i}`).toBe(10);
        expect(out.warnings.filter((w) => w.code === 'rooms-short'), `${mode} #${i}`).toEqual([]);
      }
    }
  });

  describe('génération de secours dans le contour', () => {
    const viaFallback = (p: GenerationParams, c: LevelConstraints): Dungeon => {
      const d = finish(p, new Rng(p.seed), fallbackLevel(p, c, new Rng(p.seed).fork('fallback')), null);
      d.levels = d.levels.map((lv) => ({ ...lv, index: c.floor }));
      return d;
    };
    const zone: Rect = { x: 3, y: -2, w: 40, h: 30 };

    test('zones à une case du bord : invariants complets, tout dans le contour', () => {
      const zones: Rect[] = [{ x: zone.x + 1, y: zone.y + 1, w: 3, h: 3 }, { x: zone.x + zone.w - 4, y: zone.y + zone.h - 4, w: 3, h: 3 }];
      for (const floor of [-1, 0]) {
        for (let i = 0; i < 10; i++) {
          const p = params(i % 2 ? 'varied' : 'rect', i, { roomCount: 12, entrance: (['edge-s', 'edge-n', 'edge-any', 'center'] as const)[i % 4] });
          const out = viaFallback(p, { floor, contour: { kind: 'zone', rect: zone }, multi: true,
            anchors: [{ at: [zones[0]!], arrival: floor !== 0 }, { at: [zones[1]!], arrival: false }] });
          const lv = out.levels[0]!;
          const label = `bord+1 ${floor} #${i}`;
          expect(checkInvariants(out, out.params), label).toEqual([]);
          expect(lv.bounds, label).toEqual(zone);
          expectInside(lv, zone, label);
          expectCovered(lv, zones, label);
          expect(lv.rooms.length, label).toBeGreaterThan(2);
        }
      }
    });

    test('contour de bandes (§6.3) : le sol de la croissance de secours reste dans les bandes, pas seulement dans leur rectangle', () => {
      const bands = [{ h: 6, hw: 4 }, { h: 10, hw: 11 }];
      let grown = 0;
      for (const side of ['s', 'n', 'e', 'w'] as const) {
        const contour = { kind: 'bands' as const, bands, side, origin: { x: -5, y: 3 } };
        const [narrow, wide] = contourFloors(contour);
        const inWide: Rect = { x: wide!.x + 2, y: wide!.y + 2, w: 3, h: 3 };
        const inNarrow: Rect = { x: narrow!.x + Math.floor(narrow!.w / 2) - 1, y: narrow!.y + Math.floor(narrow!.h / 2) - 1, w: 3, h: 3 };
        const floors = new Set(contourFloors(contour).flatMap((r) => rectCells(r).map(pointKey)));
        for (let i = 0; i < 8; i++) {
          const p = params(i % 2 ? 'varied' : 'rect', i, { roomCount: 8, symmetric: true });
          const out = viaFallback(p, { floor: i % 2 ? 1 : -1, contour, multi: true,
            anchors: [{ at: [inWide], arrival: true }, { at: [inNarrow], arrival: false }] });
          const lv = out.levels[0]!;
          const label = `bandes ${side} #${i}`;
          expectCovered(lv, [inWide, inNarrow], label);
          // dernier recours (une salle par bande) compris
          if (lv.rooms.length > 2) grown++;
          const cells = [...lv.rooms.flatMap((r) => shapeCells(r.shape)), ...lv.corridors.flatMap((c) => c.cells)];
          expect(cells.filter((c) => !floors.has(pointKey(c))), label).toEqual([]);
        }
      }
      // la croissance de secours est bien exercée
      expect(grown).toBeGreaterThan(24);
    });

    test('murs intérieurs d\'un bâtiment : entre deux bandes contiguës, sur leurs colonnes communes seulement', () => {
      // croix : fond étroit, ailes larges, entrée étroite ; les coins du mur entre deux bandes restent dehors
      const bands = [{ h: 5, hw: 4 }, { h: 8, hw: 10 }, { h: 4, hw: 5 }];
      expect(contourInnerWalls({ kind: 'bands', bands, side: 's', origin: { x: 0, y: 0 } }))
        .toEqual([{ x: 7, y: 6, w: 9, h: 1 }, { x: 6, y: 15, w: 11, h: 1 }]);
      // entrée à l'est : murs verticaux, entre les mêmes bandes
      const east = contourInnerWalls({ kind: 'bands', bands, side: 'e', origin: { x: 2, y: 3 } });
      expect(east.map((r) => r.w)).toEqual([1, 1]);
      expect(east.map((r) => r.h)).toEqual([9, 11]);
      const floors = contourFloors({ kind: 'bands', bands, side: 'e', origin: { x: 2, y: 3 } });
      east.forEach((r, k) => {
        // le mur touche les deux bandes qu'il sépare, sans déborder de la plus étroite
        const [a, b] = [floors[k]!, floors[k + 1]!];
        expect(r.x === a.x - 1 || r.x === a.x + a.w).toBe(true);
        expect(r.x === b.x - 1 || r.x === b.x + b.w).toBe(true);
        const narrow = a.h < b.h ? a : b;
        expect({ y: r.y, h: r.h }).toEqual({ y: narrow.y, h: narrow.h });
      });
    });

    test('dernier recours dans un bâtiment : une salle par bande, reliées par le mur entre bandes, sol dans les bandes', () => {
      // rez-de-chaussée symétrique : toujours le dernier recours ; zones dans les trois bandes, ou la première et la
      // dernière (la bande du milieu n'a qu'un passage)
      const bands = [{ h: 6, hw: 4 }, { h: 9, hw: 11 }, { h: 7, hw: 5 }];
      for (const side of ['s', 'n', 'e', 'w'] as const) {
        const contour = { kind: 'bands' as const, bands, side, origin: { x: -5, y: 3 } };
        const fl = contourFloors(contour);
        const floors = new Set(fl.flatMap((r) => rectCells(r).map(pointKey)));
        const at = (q: Rect, dx: number): Rect => ({ x: q.x + Math.floor(q.w / 2) - 1 + dx, y: q.y + Math.floor(q.h / 2) - 1, w: 2, h: 2 });
        const sets: Rect[][] = [[at(fl[0]!, 0), at(fl[1]!, -6), at(fl[2]!, 2)], [at(fl[0]!, -2), at(fl[2]!, 0)]];
        sets.forEach((zones, j) => {
          for (let i = 0; i < 4; i++) {
            const p = params(i % 2 ? 'varied' : 'rect', i, { roomCount: 8, symmetric: true, entrance: (['edge-s', 'edge-n', 'edge-any', 'center'] as const)[i] });
            const out = viaFallback(p, { floor: 0, contour, multi: true, anchors: zones.map((z) => ({ at: [z], arrival: false })) });
            const lv = out.levels[0]!;
            const label = `bâtiment ${side} ${j} #${i}`;
            expect(checkInvariants(out, out.params), label).toEqual([]);
            expectCovered(lv, zones, label);
            expect(lv.rooms.length, label).toBe(3);
            expect(lv.doors.filter((d) => d.outside).length, label).toBe(1);
            const cells = lv.rooms.flatMap((r) => shapeCells(r.shape));
            expect(cells.filter((c) => !floors.has(pointKey(c))), label).toEqual([]);
          }
        });
      }
    });

    test('zones collées au bord : sol et bornes dans le contour, seule la marge est entamée', () => {
      const zones: Rect[] = [{ x: zone.x, y: zone.y + 5, w: 3, h: 3 }, { x: zone.x + zone.w - 3, y: zone.y + zone.h - 3, w: 3, h: 3 }];
      for (let i = 0; i < 10; i++) {
        const out = viaFallback(params('rect', i, { roomCount: 12 }), { floor: -1, contour: { kind: 'zone', rect: zone }, multi: true,
          anchors: [{ at: [zones[0]!], arrival: true }, { at: [zones[1]!], arrival: false }] });
        const lv = out.levels[0]!;
        const label = `bord ${i}`;
        expect(withoutMargin(out), label).toEqual([]);
        expectInside(lv, zone, label);
        const [entry, other] = expectCovered(lv, zones, label);
        expect(entry, label).toBe(lv.rooms[0]!.id);
        expect(reachable(lv, entry!).has(other!), label).toBe(true);
        // Croissance de secours (pas seulement la salle unique) : d'autres salles dans le contour.
        expect(lv.rooms.length, label).toBeGreaterThan(2);
      }
    });
  });

  test('rez-de-chaussée symétrique en secours : invariants, porte extérieure sur l’axe comprise', () => {
    const zones: Rect[] = [{ x: 3, y: 3, w: 3, h: 3 }, { x: 12, y: 8, w: 3, h: 3 }];
    for (const zone of [{ x: 0, y: 0, w: 21, h: 17 }, { x: 0, y: 0, w: 20, h: 16 }] as Rect[]) {
      for (let i = 0; i < 8; i++) {
        const entrance = (['edge-s', 'edge-n', 'edge-e', 'edge-w', 'edge-any', 'center'] as const)[i % 6];
        const p = normalizeParams({ seed: 'lcg' + i, symmetric: true, roomCount: 20, entrance });
        const out = generateLevel(p, { floor: 0, contour: { kind: 'zone', rect: zone }, multi: true,
          anchors: [{ at: [zones[0]!], arrival: false }, { at: [zones[1]!], arrival: false }] });
        const label = `sym rdc ${zone.w} ${entrance}`;
        expect(fallback(out), label).toBe(true);
        expect(checkInvariants(out, out.params), label).toEqual([]);
        expectInside(out.levels[0]!, zone, label);
        expectCovered(out.levels[0]!, zones, label);
      }
    }
  });

  test('sans contraintes : exactement generate', () => {
    for (const mode of MODES) {
      for (let i = 0; i < 5; i++) {
        const p = params(mode, i);
        expect(hashDungeon(generateLevel(p))).toBe(hashDungeon(generate(p)));
      }
    }
  });

  test('symétrique dont aucune tentative ne tient : secours dans le contour', () => {
    const zone: Rect = { x: 0, y: 0, w: 20, h: 16 };
    const zones: Rect[] = [{ x: 3, y: 3, w: 3, h: 3 }, { x: 13, y: 9, w: 3, h: 3 }];
    for (let i = 0; i < 6; i++) {
      const p = normalizeParams({ seed: 'lcs' + i, symmetric: true, roomCount: 20 });
      const c: LevelConstraints = {
        floor: 1, contour: { kind: 'zone', rect: zone }, multi: true,
        anchors: [{ at: [zones[0]!], arrival: true }, { at: [zones[1]!], arrival: false }],
      };
      const out = generateLevel(p, c);
      const lv = out.levels[0]!;
      expect(fallback(out)).toBe(true);
      expect(checkInvariants(out, out.params)).toEqual([]);
      const [entry] = expectCovered(lv, zones, `sym #${i}`);
      expect(entry).toBe(lv.rooms[0]!.id);
      expectInside(lv, zone, `sym #${i}`);
    }
  });

  test('les portes des salles d’arrivée ne sont jamais secrètes', () => {
    for (const mode of ['rect', 'mixed'] as const) {
      for (let i = 0; i < 10; i++) {
        const p = params(mode, i, { doorMix: { locked: 0, secret: 100, portcullis: 0, arch: 0 }, loopRate: 0.5 });
        const zone = zoneOf(i);
        const [arrival, other] = anchorsIn(zone, i);
        const out = generateLevel(p, {
          floor: -1, contour: { kind: 'zone', rect: zone }, multi: true,
          anchors: [{ at: [arrival], arrival: true }, { at: [other], arrival: false }],
        });
        const lv = out.levels[0]!;
        const id = lv.rooms[0]!.id;
        const ids = new Set(lv.connections.filter((k) => k.a === id || k.b === id).flatMap((k) =>
          k.via.kind === 'direct' || k.via.kind === 'gallery' ? [k.via.door] : k.via.kind === 'corridor' ? [...k.via.doors] : []));
        expect(lv.doors.filter((d) => ids.has(d.id) && d.kind === 'secret'), `${mode} #${i}`).toEqual([]);
      }
    }
  });
});
