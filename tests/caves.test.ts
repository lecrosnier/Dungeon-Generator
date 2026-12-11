import { afterEach, expect, test, vi } from 'vitest';
import { pointKey, type Point } from '../src/core/geometry';
import type { Dungeon, EntrancePosition, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { shapeCells } from '../src/core/shapes';
import { caveBlob } from '../src/gen/caves/blob';
import { tunnelCells } from '../src/gen/caves/tunnel';
import { generate } from '../src/gen/generate';
import { checkInvariants } from './invariants';

const seeds = (n: number): string[] => Array.from({ length: n }, (_, i) => `grotte${i}`);
const ENTRANCES: readonly EntrancePosition[] = ['edge-s', 'edge-n', 'edge-e', 'edge-w', 'edge-any', 'center'];
const gen = (seed: string, o: Partial<GenerationParams> = {}): { p: GenerationParams; d: Dungeon } => {
  const p = normalizeParams({ seed, roomShapes: 'caves', ...o });
  return { p, d: generate(p) };
};
const level = (d: Dungeon): Level => d.levels[0]!;
const N4: readonly Point[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];

/** Composantes 4-connexes d'un ensemble de cases. */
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

afterEach(() => vi.restoreAllMocks());

test.each(seeds(100).map((s, i) => [s, ENTRANCES[i % ENTRANCES.length]!] as const))(
  'Grottes %s (%s) : invariants OK, nombre de salles atteint (rooms=20)',
  (seed, entrance) => {
    const { p, d } = gen(seed, { roomCount: 20, entrance });
    expect(checkInvariants(d, p)).toEqual([]);
    expect(level(d).rooms.length).toBe(20);
    expect(d.warnings).toEqual([]);
  },
);

test('toutes les salles sont des grottes ; boyaux de 1 ou 2 cases de large', () => {
  let wide = 0, narrow = 0;
  for (const seed of seeds(20)) {
    // « Nombre de couloirs » et « Connexion préférée » sont ignorés : jamais de corridors-off.
    const { d } = gen(seed, { roomCount: 15, corridorCount: 3, connectionPreference: 'direct' });
    const lv = level(d);
    expect(lv.rooms.every((r) => r.shape.kind === 'cave')).toBe(true);
    expect(lv.corridors.every((c) => c.style === 'cave')).toBe(true);
    expect(lv.connections.every((c) => c.via.kind === 'tunnel' || c.via.kind === 'open')).toBe(true);
    expect(d.warnings.some((w) => w.code === 'corridors-off')).toBe(false);
    for (const co of lv.corridors) {
      const set = new Set(co.cells.map(pointKey));
      const block = co.cells.some((c) => [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }].every((o) => set.has(pointKey({ x: c.x + o.x, y: c.y + o.y }))));
      if (block) wide++; else narrow++;
    }
  }
  expect(wide).toBeGreaterThan(10);
  expect(narrow).toBeGreaterThan(10);
});

test('fusion : sur 100 plans, 10 à 35 % des liaisons sont open', () => {
  let open = 0, all = 0;
  for (const seed of seeds(100)) {
    const lv = level(gen(seed).d);
    all += lv.connections.length;
    open += lv.connections.filter((c) => c.via.kind === 'open').length;
  }
  expect(open / all).toBeGreaterThanOrEqual(0.1);
  expect(open / all).toBeLessThanOrEqual(0.35);
});

test('boucles : loops=0.3 ajoute des boyaux entre grottes non voisines', () => {
  let loops = 0, planned = 0;
  for (const seed of seeds(20)) {
    const { p, d } = gen(seed, { roomCount: 20, loopRate: 0.3 });
    expect(checkInvariants(d, p)).toEqual([]);
    const conns = level(d).connections;
    planned += Math.round(0.3 * 20);
    for (const c of conns.filter((x) => x.isLoop)) {
      loops++;
      expect(c.via.kind).toBe('tunnel');
      // Grottes non voisines : aucune autre liaison entre elles.
      const others = conns.filter((x) => x !== c && ((x.a === c.a && x.b === c.b) || (x.a === c.b && x.b === c.a)));
      expect(others).toEqual([]);
    }
    expect(level(gen(seed, { roomCount: 20, loopRate: 0 }).d).connections.some((c) => c.isLoop)).toBe(false);
  }
  expect(loops).toBeGreaterThanOrEqual(planned * 0.6);
});

test('rooms=2 et rooms=60 : pas d’exception', () => {
  for (const roomCount of [2, 3, 60]) {
    for (const [i, entrance] of ENTRANCES.entries()) {
      const { p, d } = gen(`bornes${i}`, { roomCount, entrance, loopRate: 0.5, bigRooms: roomCount === 3 ? 3 : 0, bigRoomSize: 'xlarge' });
      expect(checkInvariants(d, p)).toEqual([]);
      expect(level(d).rooms.length).toBeLessThanOrEqual(roomCount);
      if (level(d).rooms.length < roomCount) expect(d.warnings).toContainEqual({ code: 'rooms-short', placed: level(d).rooms.length, requested: roomCount });
    }
  }
});

test('big=1 en Grottes : une très grande grotte (≥ 100 cases) en fin de parcours', () => {
  for (const seed of seeds(12)) {
    for (const bigRoomSize of ['large', 'xlarge'] as const) {
      const { p, d } = gen(seed, { roomCount: 16, bigRooms: 1, bigRoomSize });
      expect(checkInvariants(d, p)).toEqual([]);
      expect(d.warnings.some((w) => w.code === 'big-short'), seed).toBe(false);
      const rooms = level(d).rooms;
      const sizes = rooms.map((r) => shapeCells(r.shape).length);
      const biggest = rooms[sizes.indexOf(Math.max(...sizes))]!;
      expect(biggest.shape.kind).toBe('cave');
      expect(Math.max(...sizes)).toBeGreaterThanOrEqual(bigRoomSize === 'large' ? 100 : 170);
      const depths = rooms.map((r) => r.depth).sort((a, b) => a - b);
      expect(biggest.depth, seed).toBeGreaterThanOrEqual(depths[Math.floor((depths.length - 1) / 2)]!);
    }
  }
});

test('même seed ⇒ même plan ; modes rect/varied inchangés', () => {
  const p = normalizeParams({ seed: 'det', roomShapes: 'caves', roomCount: 25, loopRate: 0.3, bigRooms: 1 });
  expect(generate(p)).toEqual(generate(p));
  // Les modes existants ne créent pas le flux des grottes (empreintes : tests/regression.test.ts).
  const fork = vi.spyOn(Rng.prototype, 'fork');
  for (const roomShapes of ['rect', 'varied'] as const) generate(normalizeParams({ seed: 'a', roomShapes, roomCount: 20 }));
  expect(fork.mock.calls.some(([label]) => label.startsWith('caves'))).toBe(false);
  fork.mockClear();
  generate(p);
  expect(fork.mock.calls.some(([label]) => label === 'caves')).toBe(true);
  expect(fork.mock.calls.some(([label]) => label === 'layout')).toBe(false);
});

test('caveBlob : forme ronde bruitée, 4-connexe, sans trou, aire selon le rayon', () => {
  const rng = new Rng('blob');
  for (let i = 0; i < 300; i++) {
    const radius = 2.5 + (i % 7) * 0.5;
    const s = caveBlob(rng, 20.3, 17.6, radius);
    expect(s.kind).toBe('cave');
    const cells = shapeCells(s);
    expect(components(cells)).toBe(1);
    const area = Math.PI * radius * radius;
    expect(cells.length).toBeGreaterThan(area * 0.6);
    expect(cells.length).toBeLessThan(area * 1.4);
    // Sans trou : toute case vide de l'englobant rejoint le bord par des cases vides.
    const set = new Set(cells.map(pointKey));
    const { x, y, w, h } = s.rect;
    const outside = new Set<string>();
    const queue: Point[] = [];
    for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) {
      if (xx === x - 1 || yy === y - 1 || xx === x + w || yy === y + h) { outside.add(pointKey({ x: xx, y: yy })); queue.push({ x: xx, y: yy }); }
    }
    for (let k = 0; k < queue.length; k++) {
      for (const d of N4) {
        const q = { x: queue[k]!.x + d.x, y: queue[k]!.y + d.y };
        if (q.x < x || q.y < y || q.x >= x + w || q.y >= y + h) continue;
        if (!set.has(pointKey(q)) && !outside.has(pointKey(q))) { outside.add(pointKey(q)); queue.push(q); }
      }
    }
    expect(outside.size + cells.length).toBe((w + 2) * (h + 2));
    // Centrée sur (cx, cy) à une case près.
    const mx = cells.reduce((t, c) => t + c.x + 0.5, 0) / cells.length;
    const my = cells.reduce((t, c) => t + c.y + 0.5, 0) / cells.length;
    expect(Math.abs(mx - 20.3)).toBeLessThan(1.5);
    expect(Math.abs(my - 17.6)).toBeLessThan(1.5);
  }
});

test('tunnelCells : chemin 4-connexe de from à to, sinueux, largeur ≤ 2 ; null si bloqué', () => {
  const rng = new Rng('boyau');
  let straight = 0;
  for (let i = 0; i < 200; i++) {
    const from = { x: 5, y: 10 }, to = { x: 5 + 3 + (i % 9), y: 10 + ((i * 7) % 9) - 4 };
    const width = i % 2 === 0 ? 1 : 2;
    const cells = tunnelCells(rng, from, to, width, () => false);
    expect(cells).not.toBeNull();
    const set = new Set(cells!.map(pointKey));
    expect(set.has(pointKey(from)) && set.has(pointKey(to))).toBe(true);
    expect(set.size).toBe(cells!.length);
    expect(components(cells!)).toBe(1);
    // Largeur ≤ 2 : chaque case a un côté hors du boyau.
    for (const c of cells!) expect(N4.some((d) => !set.has(pointKey({ x: c.x + d.x, y: c.y + d.y })))).toBe(true);
    if (width === 1) {
      const ys = new Set(cells!.map((c) => c.y));
      if (to.y === from.y && ys.size === 1) straight++;
    }
  }
  expect(straight).toBeLessThan(10); // sinueux : rarement une ligne droite
  // Mur infranchissable entre from et to : null.
  expect(tunnelCells(new Rng('mur'), { x: 0, y: 0 }, { x: 8, y: 0 }, 1, (p) => p.x === 4)).toBeNull();
});
