import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, type Rect } from '../src/core/geometry';
import type { Dungeon, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeCells } from '../src/core/shapes';
import { generate, hashDungeon } from '../src/gen/generate';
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

/** Toutes les cases (sol, couloirs, portes) sont dans le rectangle. */
function expectInside(lv: Level, z: Rect, label: string): void {
  const inside = (p: { x: number; y: number }) => p.x >= z.x && p.y >= z.y && p.x < z.x + z.w && p.y < z.y + z.h;
  const out = [
    ...lv.rooms.flatMap((r) => shapeCells(r.shape)),
    ...lv.corridors.flatMap((c) => c.cells),
    ...lv.doors.map((d) => d.at),
  ].filter((p) => !inside(p));
  expect(out, label).toEqual([]);
}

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
        expect(checkInvariants(out, out.params), label).toEqual([]);
        for (const z of zones) expect(coveringRooms(lv, z).length, label).toBe(1);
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
