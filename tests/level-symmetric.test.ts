import { describe, expect, test } from 'vitest';
import type { Rect } from '../src/core/geometry';
import type { Dungeon, Footprint, GenerationParams, Level, Room } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import type { FrozenContour } from '../src/core/stack';
import { bandRects } from '../src/gen/building/footprint';
import { orientRect } from '../src/gen/building/orient';
import { generate, hashDungeon } from '../src/gen/generate';
import { contourOf, generateLevel } from '../src/gen/level';
import { checkInvariants } from './invariants';

const FOOTPRINTS: Footprint[] = ['rect', 't', 'cross', 'u'];

function symParams(i: number, over: Partial<GenerationParams> = {}): GenerationParams {
  return normalizeParams({
    seed: 'ls' + i, symmetric: true, roomCount: 6 + (i % 25), footprint: FOOTPRINTS[i % 4],
    roomShapes: i % 2 ? 'varied' : 'rect', entrance: (['edge-s', 'edge-n', 'edge-e', 'edge-w', 'center'] as const)[i % 5], ...over,
  });
}

type Bands = FrozenContour & { kind: 'bands' };

/**
 * Cage 3×3 de la bande juste après la grande salle (bande 1), contre la galerie d'axe à gauche, et son reflet, dans
 * le repère commun d'un contour de bandes.
 */
function honourZones(c: Bands): [Rect, Rect] {
  const { axis: X, rects, bounds } = bandRects(c.bands);
  const band = rects[1]!;
  const left: Rect = { x: X - 4, y: band.y, w: 3, h: 3 };
  const right: Rect = { x: X + 2, y: band.y, w: 3, h: 3 };
  const toCommon = (r: Rect): Rect => {
    const o = orientRect(c.side, bounds.w, bounds.h)(r);
    return { ...o, x: o.x + c.origin.x, y: o.y + c.origin.y };
  };
  return [toCommon(left), toCommon(right)];
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const roomsOn = (lv: Level, r: Rect): Room[] => lv.rooms.filter((room) => sameRect(room.shape.rect, r));

/** Contours de bandes pris sur des plans libres dont la bande 1 n'est pas la bande à cour d'un U. */
function frozen(n: number): { p: GenerationParams; c: Bands; d: Dungeon }[] {
  const out: { p: GenerationParams; c: Bands; d: Dungeon }[] = [];
  for (let i = 0; out.length < n; i++) {
    const p = symParams(i);
    const d = generate(p);
    const c = contourOf(d);
    if (c.kind !== 'bands') throw new Error('contour de bandes attendu');
    if (c.bands.length === 2 && c.bands[1]!.court !== undefined) continue;
    out.push({ p, c, d });
  }
  return out;
}

describe('generateLevel sans contrainte', () => {
  test('identique à generate sur 50 seeds symétriques', () => {
    for (let i = 0; i < 50; i++) {
      const p = symParams(i);
      const h = hashDungeon(generate(p));
      expect(hashDungeon(generateLevel(p))).toBe(h);
      expect(hashDungeon(generateLevel(p, undefined))).toBe(h);
    }
  });

  test('contourOf : bandes, côté et origine au coin des bornes', () => {
    const d = generate(symParams(3));
    const c = contourOf(d);
    const lv = d.levels[0]!;
    expect(c).toEqual({ kind: 'bands', bands: lv.building!.bands, side: lv.building!.side, origin: { x: lv.bounds.x, y: lv.bounds.y } });
    const plain = generate(normalizeParams({ seed: 'z' }));
    expect(contourOf(plain)).toEqual({ kind: 'zone', rect: plain.levels[0]!.bounds });
  });
});

describe('generateLevel : contour figé', () => {
  test('roomCount changé : même contour, mêmes bornes, invariants', () => {
    for (let i = 0; i < 30; i++) {
      const p = symParams(i);
      const d = generate(p);
      const contour = contourOf(d);
      const q = { ...p, roomCount: p.roomCount + 7 };
      const out = generateLevel(q, { floor: 0, contour, anchors: [], multi: true });
      expect(contourOf(out)).toEqual(contour);
      expect(out.levels[0]!.bounds).toEqual(d.levels[0]!.bounds);
      expect(checkInvariants(out, out.params)).toEqual([]);
    }
  });

  test('origine décalée : le plan est translaté dans le repère commun', () => {
    const p = symParams(5);
    const d = generate(p);
    const c = contourOf(d) as Bands;
    const moved: Bands = { ...c, origin: { x: 7, y: -4 } };
    const out = generateLevel(p, { floor: 0, contour: moved, anchors: [], multi: false });
    expect(contourOf(out)).toEqual(moved);
    const b = d.levels[0]!.bounds;
    expect(out.levels[0]!.bounds).toEqual({ ...b, x: b.x + 7, y: b.y - 4 });
    expect(checkInvariants(out, out.params)).toEqual([]);
  });
});

describe('generateLevel : cages imposées', () => {
  test('deux zones en miroir : deux cages accessibles, aucune autre cage (multi)', () => {
    for (const { p, c } of frozen(30)) {
      const at = honourZones(c);
      const out = generateLevel(p, { floor: 0, contour: c, anchors: [{ at, arrival: false }], multi: true });
      const lv = out.levels[0]!;
      for (const z of at) {
        const cages = roomsOn(lv, z);
        expect(cages.length, `${p.seed} ${JSON.stringify(z)}`).toBe(1);
        expect(cages[0]!.stairs).toBe(true);
      }
      expect(lv.rooms.filter((r) => r.stairs)).toHaveLength(2);
      expect(lv.index).toBe(0);
      expect(lv.doors.filter((dr) => dr.outside)).toHaveLength(1);
      expect(checkInvariants(out, out.params)).toEqual([]);
    }
  });

  test('multi : les vides tirés ne sont jamais des cages', () => {
    for (let i = 0; i < 60; i++) {
      const p = symParams(i);
      const out = generateLevel(p, { floor: 0, contour: contourOf(generate(p)), anchors: [], multi: true });
      expect(out.levels[0]!.rooms.filter((r) => r.stairs)).toEqual([]);
    }
  });

  test('étage : arrivée par une cage seule, sans porte extérieure, reflet ordinaire', () => {
    for (const { p, c } of frozen(30)) {
      const [left, right] = honourZones(c);
      const out = generateLevel(p, { floor: 1, contour: c, anchors: [{ at: [left], arrival: true }], multi: true });
      const lv = out.levels[0]!;
      expect(lv.index).toBe(1);
      expect(lv.doors.filter((dr) => dr.outside)).toEqual([]);
      // La cage d'arrivée est la salle d'entrée.
      const entry = lv.rooms[0]!;
      expect(entry.role).toBe('entrance');
      expect(entry.stairs).toBe(true);
      expect(sameRect(entry.shape.rect, left)).toBe(true);
      // Elle ouvre sur la galerie d'axe (qui passe entre la cage et son reflet).
      const mid = { x: (left.x + right.x + right.w - 1) / 2, y: (left.y + right.y + right.h - 1) / 2 };
      const axisGallery = lv.rooms.find((r) => r.gallery && mid.x >= r.shape.rect.x && mid.x < r.shape.rect.x + r.shape.rect.w
        && mid.y >= r.shape.rect.y && mid.y < r.shape.rect.y + r.shape.rect.h);
      expect(axisGallery, p.seed).toBeDefined();
      expect(lv.connections.some((k) => (k.a === entry.id && k.b === axisGallery!.id) || (k.b === entry.id && k.a === axisGallery!.id))).toBe(true);
      // Le reflet n'est pas une cage : pièce ordinaire, accessible.
      const twin = roomsOn(lv, right);
      expect(twin).toHaveLength(1);
      expect(twin[0]!.stairs).toBeUndefined();
      expect(lv.rooms.filter((r) => r.stairs)).toHaveLength(1);
      expect(checkInvariants(out, out.params)).toEqual([]);
    }
  });

  test('déterministe', () => {
    const { p, c } = frozen(1)[0]!;
    const [left] = honourZones(c);
    const run = () => hashDungeon(generateLevel(p, { floor: -1, contour: c, anchors: [{ at: [left], arrival: true }], multi: true }));
    expect(run()).toBe(run());
  });
});
