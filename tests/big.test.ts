import { afterEach, expect, test, vi } from 'vitest';
import type { Dungeon, GenerationParams, Room } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { makeBigShape, shapeCells } from '../src/core/shapes';
import { BigRoomPlanner } from '../src/gen/big';
import { generate } from '../src/gen/generate';
import { workAreaSide, type DraftRoom } from '../src/gen/layout';
import { roomHasPillars } from '../src/render/parts/pillars';
import { checkInvariants } from './invariants';

/** Une grande salle se reconnaît à son englobant : plus de 9 cases de côté (les salles normales s'arrêtent à 9). */
const isBig = (r: Room): boolean => Math.max(r.shape.rect.w, r.shape.rect.h) > 9;
const bigRooms = (d: Dungeon): Room[] => d.levels[0]!.rooms.filter(isBig);
const gen = (seed: string, o: Partial<GenerationParams>) => {
  const p = normalizeParams({ seed, ...o });
  return { p, d: generate(p) };
};
const SEEDS = ['a', 'b', 'c', 'grand', 'centre', 'boss', 'antre', 'x9'];

afterEach(() => vi.restoreAllMocks());

test('big=0 : plans et rendus identiques (empreintes regression inchangées), aucun tirage dans fork(big)', () => {
  // Les empreintes de tests/regression.test.ts et tests/generate.test.ts couvrent le tracé et le rendu ;
  // ici : la zone de travail est inchangée et le sous-flux `big` n'est même pas créé.
  for (const n of [2, 12, 40, 60]) expect(workAreaSide(n, 0, 'xlarge')).toBe(workAreaSide(n));
  const fork = vi.spyOn(Rng.prototype, 'fork');
  for (const roomShapes of ['rect', 'varied'] as const) generate(normalizeParams({ seed: 'a', roomShapes, roomCount: 20 }));
  expect(fork.mock.calls.some(([label]) => label === 'big')).toBe(false);
  expect(fork.mock.calls.length).toBeGreaterThan(0);
});

test.each(['rect', 'varied'] as const)('big=2 bigs=large en %s : 2 salles de côté 10–14, invariants OK', (roomShapes) => {
  for (const seed of SEEDS) {
    const { p, d } = gen(seed, { roomShapes, roomCount: 14, bigRooms: 2 });
    expect(checkInvariants(d, p)).toEqual([]);
    const big = bigRooms(d);
    expect(big.length, seed).toBe(2);
    expect(d.warnings.some((w) => w.code === 'big-short')).toBe(false);
    for (const r of big) {
      const { w, h } = r.shape.rect;
      if (roomShapes === 'rect') expect(r.shape.kind).toBe('rect');
      if (r.shape.kind === 'round') {
        expect([11, 13, 15]).toContain(w);
      } else {
        expect(w).toBeGreaterThanOrEqual(10);
        expect(w).toBeLessThanOrEqual(14);
        expect(h).toBeGreaterThanOrEqual(10);
        expect(h).toBeLessThanOrEqual(14);
      }
    }
  }
});

test('bigs=xlarge : côté 15–20 ; ronde très grande : diamètre impair 17–19', () => {
  for (const seed of SEEDS) {
    const { p, d } = gen(seed, { roomShapes: 'varied', roomCount: 16, bigRooms: 1, bigRoomSize: 'xlarge' });
    expect(checkInvariants(d, p)).toEqual([]);
    const big = bigRooms(d);
    expect(big.length, seed).toBe(1);
    const { w, h } = big[0]!.shape.rect;
    if (big[0]!.shape.kind === 'round') expect([17, 19]).toContain(w);
    for (const s of [w, h]) {
      expect(s).toBeGreaterThanOrEqual(15);
      expect(s).toBeLessThanOrEqual(20);
    }
  }
  // Formes seules : toutes les tailles et genres dans leurs bornes.
  const rng = new Rng('formes');
  const seen = new Set<string>();
  for (let i = 0; i < 400; i++) {
    for (const kind of ['rect', 'round', 'octagon', 'cross'] as const) {
      for (const size of ['large', 'xlarge'] as const) {
        const s = makeBigShape(kind, rng, size);
        expect(s.kind).toBe(kind);
        const [lo, hi] = size === 'large' ? [10, 14] : [15, 20];
        if (kind === 'round') {
          expect(size === 'large' ? [11, 13, 15] : [17, 19]).toContain(s.rect.w);
          expect(s.rect.h).toBe(s.rect.w);
          seen.add(`${size}:${s.rect.w}`);
        } else {
          for (const v of [s.rect.w, s.rect.h]) {
            expect(v).toBeGreaterThanOrEqual(lo);
            expect(v).toBeLessThanOrEqual(hi);
          }
        }
        if (kind === 'octagon') expect(s.rect.h).toBe(s.rect.w);
        expect(s.rect.x).toBe(0);
        expect(s.rect.y).toBe(0);
        expect(shapeCells(s).length).toBeGreaterThan(60);
      }
    }
  }
  expect([...seen].sort()).toEqual(['large:11', 'large:13', 'large:15', 'xlarge:17', 'xlarge:19']);
});

test('grandes salles en fin de parcours : profondeur ≥ médiane des profondeurs', () => {
  for (const seed of SEEDS) {
    for (const roomShapes of ['rect', 'varied'] as const) {
      const { d } = gen(seed, { roomShapes, roomCount: 20, bigRooms: 2 });
      const rooms = d.levels[0]!.rooms;
      const depths = rooms.map((r) => r.depth).sort((a, b) => a - b);
      const median = depths[Math.floor((depths.length - 1) / 2)]!;
      for (const r of bigRooms(d)) expect(r.depth, `${seed} ${roomShapes} salle ${r.id}`).toBeGreaterThanOrEqual(median);
    }
  }
});

test('rooms=3&big=3&bigs=xlarge : 3 salles au total, avertissement big-short si non logées', () => {
  for (const seed of SEEDS) {
    const { p, d } = gen(seed, { roomCount: 3, bigRooms: 3, bigRoomSize: 'xlarge' });
    expect(checkInvariants(d, p)).toEqual([]);
    expect(d.levels[0]!.rooms.length).toBe(3);
    const placed = bigRooms(d).length;
    expect(placed).toBeLessThan(3); // l'entrée n'est jamais une grande salle
    expect(d.warnings).toContainEqual({ code: 'big-short', placed, requested: 3 });
  }
});

test('piliers : une grande salle taillée a des piliers (roomHasPillars)', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    const { d } = gen(seed, { roomShapes: 'varied', roomCount: 14, bigRooms: 3 });
    for (const r of bigRooms(d)) {
      expect(roomHasPillars(r, d.levels[0]!), `${seed} ${r.shape.kind}`).toBe(true);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(10);
});

test('BigRoomPlanner : dernier tiers, quota, parent le plus profond (égalité → clé), formes du mode', () => {
  const params = normalizeParams({ seed: 's', roomCount: 12, bigRooms: 2 });
  const plan = new BigRoomPlanner(new Rng('s').fork('big'), params);
  // ⌈12/3⌉ = 4 dernières salles : indices 8 à 11
  expect(plan.wantsBig(7)).toBe(false);
  expect(plan.wantsBig(8)).toBe(true);
  expect(plan.wantsBig(8)).toBe(false); // une seule tentative par salle
  expect(plan.wantsBig(9)).toBe(true);
  const room = (key: number): DraftRoom => ({ key, shape: { kind: 'rect', rect: { x: 0, y: 0, w: 3, h: 3 } }, isEntrance: key === 0 });
  const depth = [0, 1, 3, 2, 3];
  expect(plan.pickParent([0, 1, 2, 3, 4].map(room), (k) => depth[k]!).key).toBe(2);
  expect(plan.pickParent([0, 4, 3].map(room), (k) => depth[k]!).key).toBe(4);
  expect(plan.shape('rect').kind).toBe('rect');
  const kinds = new Set(Array.from({ length: 200 }, () => plan.shape('varied').kind));
  expect([...kinds].sort()).toEqual(['cross', 'octagon', 'rect', 'round']);
  expect(plan.placed()).toBe(0);
  // quota de 3 sur 2 salles restantes : demandé tant que le quota n'est pas atteint
  const small = new BigRoomPlanner(new Rng('t'), normalizeParams({ seed: 't', roomCount: 3, bigRooms: 3 }));
  expect([1, 2].map((i) => small.wantsBig(i))).toEqual([true, true]);
});

test.each(['rect', 'varied', 'caves', 'cavern', 'mixed'] as const)('Room.big (5a) en %s : posé sur les grandes salles seulement', (roomShapes) => {
  for (const seed of SEEDS) {
    const { d } = gen(seed, { roomShapes, roomCount: 14, bigRooms: 2 });
    const short = d.warnings.find((w) => w.code === 'big-short');
    const n = d.levels[0]!.rooms.filter((r) => r.big === true).length;
    expect(n, seed).toBe(short && short.code === 'big-short' ? short.placed : 2);
    const none = gen(seed, { roomShapes, roomCount: 14, bigRooms: 0 }).d;
    expect(none.levels[0]!.rooms.some((r) => 'big' in r), seed).toBe(false);
  }
});
