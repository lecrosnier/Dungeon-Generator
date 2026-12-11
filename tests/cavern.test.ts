import { expect, test } from 'vitest';
import { pointKey, type Point } from '../src/core/geometry';
import type { Dungeon, EntrancePosition, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { shapeCells } from '../src/core/shapes';
import { cellularCavern } from '../src/gen/caves/cavern';
import { splitZones } from '../src/gen/caves/zones';
import { generate } from '../src/gen/generate';
import { checkInvariants } from './invariants';

const seeds = (n: number): string[] => Array.from({ length: n }, (_, i) => `caverne${i}`);
const ENTRANCES: readonly EntrancePosition[] = ['edge-s', 'edge-n', 'edge-e', 'edge-w', 'edge-any', 'center'];
const gen = (seed: string, o: Partial<GenerationParams> = {}): { p: GenerationParams; d: Dungeon } => {
  const p = normalizeParams({ seed, roomShapes: 'cavern', ...o });
  return { p, d: generate(p) };
};
const level = (d: Dungeon): Level => d.levels[0]!;
const N4: readonly Point[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];

/** Zones de la caverne : salles atteintes depuis l'entrée par les seules connexions open. */
function zoneIds(lv: Level): Set<number> {
  const ids = new Set([lv.rooms[0]!.id]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const c of lv.connections) {
      if (c.via.kind !== 'open') continue;
      if (ids.has(c.a) !== ids.has(c.b)) { ids.add(c.a); ids.add(c.b); changed = true; }
    }
  }
  return ids;
}

/** Nombre de composantes 4-connexes. */
function components(cells: readonly Point[]): number {
  const set = new Set(cells.map(pointKey));
  const seen = new Set<string>();
  let n = 0;
  for (const c of cells) {
    if (seen.has(pointKey(c))) continue;
    n++;
    const queue = [c];
    seen.add(pointKey(c));
    for (let h = 0; h < queue.length; h++) {
      for (const d of N4) {
        const q = { x: queue[h]!.x + d.x, y: queue[h]!.y + d.y };
        if (set.has(pointKey(q)) && !seen.has(pointKey(q))) { seen.add(pointKey(q)); queue.push(q); }
      }
    }
  }
  return n;
}

test.each(seeds(200).map((s, i) => [s, ENTRANCES[i % ENTRANCES.length]!, [8, 15, 20, 30][i % 4]!] as const))(
  'Caverne %s (%s, rooms=%i) : toute salle accessible, invariants OK',
  (seed, entrance, roomCount) => {
    const { p, d } = gen(seed, { roomCount, entrance, loopRate: (roomCount % 3) * 0.15 });
    expect(checkInvariants(d, p)).toEqual([]);
    const lv = level(d);
    expect(lv.rooms.every((r) => r.shape.kind === 'cave')).toBe(true);
    expect(lv.corridors.every((c) => c.style === 'cave')).toBe(true);
    // Grottes isolées : chacune reliée par un boyau (jamais coupée de la caverne).
    const zones = zoneIds(lv);
    for (const r of lv.rooms) {
      if (zones.has(r.id)) continue;
      expect(lv.connections.some((c) => c.via.kind === 'tunnel' && (c.a === r.id || c.b === r.id)), `${seed} salle ${r.id}`).toBe(true);
    }
  },
);

test('forme globale non rectangulaire : aire du sol / aire de la boîte englobante < 0,7', () => {
  for (const seed of seeds(20)) {
    const lv = level(gen(seed, { roomCount: 20 }).d);
    const cells = [...zoneIds(lv)].flatMap((id) => shapeCells(lv.rooms[id - 1]!.shape));
    const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
    const box = (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1);
    expect(cells.length / box, seed).toBeLessThan(0.7);
  }
});

test.each([2, 5, 15, 40, 60])('rooms=%i : nombre de salles atteint ou rooms-short', (roomCount) => {
  let reached = 0;
  for (const seed of seeds(6)) {
    const { p, d } = gen(seed, { roomCount, entrance: ENTRANCES[reached % ENTRANCES.length]! });
    expect(checkInvariants(d, p)).toEqual([]);
    const n = level(d).rooms.length;
    expect(n).toBeLessThanOrEqual(roomCount);
    if (n < roomCount) expect(d.warnings).toContainEqual({ code: 'rooms-short', placed: n, requested: roomCount });
    else reached++;
    // Grottes isolées : min(6, ⌊rooms/5⌋), au moins une dès 6 salles.
    const isolated = n - zoneIds(level(d)).size;
    if (n === roomCount) expect(isolated).toBe(Math.min(6, Math.floor(roomCount / 5)));
  }
  expect(reached).toBeGreaterThanOrEqual(5);
});

test('zones voisines reliées open ; graines espacées ≥ 9 cases', () => {
  for (const seed of seeds(20)) {
    const lv = level(gen(seed, { roomCount: 20 }).d);
    const zones = [...zoneIds(lv)];
    expect(zones.length).toBeGreaterThan(1);
    const owner = new Map<string, number>();
    for (const id of zones) for (const c of shapeCells(lv.rooms[id - 1]!.shape)) owner.set(pointKey(c), id);
    const open = new Set(lv.connections.filter((c) => c.via.kind === 'open').map((c) => `${Math.min(c.a, c.b)}-${Math.max(c.a, c.b)}`));
    for (const [k, id] of owner) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      for (const d of N4) {
        const o = owner.get(pointKey({ x: x + d.x, y: y + d.y }));
        if (o !== undefined && o !== id) expect(open.has(`${Math.min(o, id)}-${Math.max(o, id)}`)).toBe(true);
      }
    }
  }
  // Découpage : partition du sol en zones 4-connexes, graine (première case) aux maxima espacés ≥ 9.
  const rng = new Rng('zones');
  for (let i = 0; i < 20; i++) {
    const circles = [{ x: 20, y: 20, r: 10 + (i % 3) }, { x: 33, y: 24, r: 8 }, { x: 24, y: 34, r: 9 }];
    const floor = cellularCavern(rng, circles);
    const zones = splitZones(floor, 9);
    expect(zones.length).toBeGreaterThanOrEqual(2);
    expect(zones.reduce((t, z) => t + z.length, 0)).toBe(floor.size);
    const all = new Set(zones.flat().map(pointKey));
    expect(all.size).toBe(floor.size);
    for (const z of zones) expect(components(z)).toBe(1);
    for (const a of zones) {
      for (const b of zones) {
        if (a !== b) expect(Math.hypot(a[0]!.x - b[0]!.x, a[0]!.y - b[0]!.y)).toBeGreaterThanOrEqual(9);
      }
    }
    // Plafond du nombre de zones : les graines gardées sont les premières.
    expect(splitZones(floor, 9, 2).length).toBe(2);
  }
});

test('cellularCavern : sol 4-connexe dans l’union des cercles, piliers de roche gardés', () => {
  const rng = new Rng('automate');
  let pillars = 0;
  for (let i = 0; i < 10; i++) {
    const circles = [{ x: 15, y: 15, r: 11 }, { x: 28, y: 18, r: 9 }];
    const floor = cellularCavern(rng, circles);
    const cells = [...floor].map((k) => { const [x, y] = k.split(',').map(Number) as [number, number]; return { x, y }; });
    expect(components(cells)).toBe(1);
    // Dans l'union des cercles agrandis (bord déformé).
    for (const c of cells) expect(circles.some((o) => Math.hypot(c.x + 0.5 - o.x, c.y + 0.5 - o.y) <= o.r * 1.3)).toBe(true);
    // Aucune case de roche isolée (4 voisines de sol), pas de pincement diagonal.
    for (const c of cells) {
      const rock = (p: Point) => !floor.has(pointKey(p));
      const right = { x: c.x + 1, y: c.y }, down = { x: c.x, y: c.y + 1 }, diag = { x: c.x + 1, y: c.y + 1 };
      if (!rock(diag)) expect(rock(right) && rock(down)).toBe(false);
      const anti = { x: c.x - 1, y: c.y + 1 }, left = { x: c.x - 1, y: c.y };
      if (!rock(anti)) expect(rock(left) && rock(down)).toBe(false);
    }
    const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
      for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
        if (floor.has(pointKey({ x, y }))) continue;
        expect(N4.every((d) => floor.has(pointKey({ x: x + d.x, y: y + d.y })))).toBe(false);
        pillars++;
      }
    }
  }
  expect(pillars).toBeGreaterThan(0);
});

test('big=1 en Caverne : une grande grotte isolée (≥ 100 cases) reliée par un boyau', () => {
  for (const seed of seeds(8)) {
    const { p, d } = gen(seed, { roomCount: 16, bigRooms: 1 });
    expect(checkInvariants(d, p)).toEqual([]);
    expect(d.warnings.some((w) => w.code === 'big-short'), seed).toBe(false);
    const lv = level(d);
    const zones = zoneIds(lv);
    const big = lv.rooms.filter((r) => !zones.has(r.id) && shapeCells(r.shape).length >= 100);
    expect(big.length, seed).toBeGreaterThanOrEqual(1);
  }
});

test('même seed ⇒ même plan', () => {
  const p = normalizeParams({ seed: 'det', roomShapes: 'cavern', roomCount: 25, loopRate: 0.3, bigRooms: 1 });
  expect(generate(p)).toEqual(generate(p));
});

/** Médiane de 3 mesures (robuste sur une machine chargée). */
function medianMs(run: () => void): number {
  const t: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    run();
    t.push(performance.now() - t0);
  }
  return t.sort((a, b) => a - b)[1]!;
}

test('performance : rooms=46 (≈ 40 zones + 6 isolées) et cas lents connus, generate < 300 ms', () => {
  const cases: Partial<GenerationParams>[] = [
    ...['perf', 'perf1', 'perf2', 'perf3', 'perf4', 'perf5'].map((seed, i) => ({ seed, roomCount: 46, entrance: ENTRANCES[i]! })),
    // Réparations de contacts diagonaux en échec (revue de la tâche 4) : naguère 390–1660 ms.
    { seed: 'rv4-327', roomCount: 49, entrance: 'edge-w' },
    { seed: 'rv4-553', roomCount: 38, entrance: 'edge-n' },
    { seed: 'rv4-455', roomCount: 60, entrance: 'center', bigRooms: 3, bigRoomSize: 'xlarge' },
  ];
  generate(normalizeParams({ seed: 'chauffe', roomShapes: 'cavern', roomCount: 46 })); // échauffement
  for (const c of cases) {
    const p = normalizeParams({ ...c, roomShapes: 'cavern' } as GenerationParams);
    expect(medianMs(() => generate(p)), c.seed).toBeLessThan(300);
    expect(level(generate(p)).rooms.length, c.seed).toBe(c.roomCount);
  }
});
