import { expect, test } from 'vitest';
import type { Point, Rect } from '../src/core/geometry';
import { Rng } from '../src/core/rng';
import { adjacency, bfsDistances } from '../src/gen/graph';
import { addLoops } from '../src/gen/loops';
import { draftFor, kindsFor } from './helpers';

const adjacent = (p: Point, q: Point) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) === 1;
/** Case de mur 4-voisine d'une case de `r`. */
const besideRect = (p: Point, r: Rect) =>
  (p.x >= r.x && p.x < r.x + r.w && (p.y === r.y - 1 || p.y === r.y + r.h)) ||
  (p.y >= r.y && p.y < r.y + r.h && (p.x === r.x - 1 || p.x === r.x + r.w));

test('adjacency : listes triées', () => {
  expect(adjacency(4, [{ a: 2, b: 0 }, { a: 0, b: 1 }, { a: 3, b: 0 }])).toEqual([[1, 2, 3], [0], [0], [0]]);
});

test('bfsDistances', () => {
  expect(bfsDistances(adjacency(4, [{ a: 0, b: 1 }, { a: 1, b: 2 }]), 0)).toEqual([0, 1, 2, -1]);
});

test('addLoops ajoute des boucles qui respectent la carte, entre salles éloignées', () => {
  const d = draftFor('loop', { roomCount: 25 });
  const before = d.connections.length;
  addLoops(new Rng('loop').fork('loops'), d, 4, kindsFor(d));
  const loops = d.connections.slice(before);
  expect(loops.length).toBeGreaterThan(0);
  expect(loops.length).toBeLessThanOrEqual(4);
  for (const c of loops) expect(c.isLoop).toBe(true);
});

test('count = 0 ⇒ aucune boucle', () => {
  const d = draftFor('none', {});
  const n = d.connections.length;
  addLoops(new Rng('none'), d, 0, kindsFor(d));
  expect(d.connections).toHaveLength(n);
});

test('chaque boucle relie des salles à distance ≥ 3 au moment de sa pose', () => {
  for (const seed of ['d1', 'd2', 'd3']) {
    const d = draftFor(seed, { roomCount: 30 });
    const tree = d.connections.length;
    addLoops(new Rng(seed), d, 6, kindsFor(d));
    for (let k = tree; k < d.connections.length; k++) {
      const c = d.connections[k]!;
      const dist = bfsDistances(adjacency(d.rooms.length, d.connections.slice(0, k)), c.a);
      expect(dist[c.b]).toBeGreaterThanOrEqual(3);
    }
  }
});

test('boucles : portes uniques, adjacentes à ce qu’elles relient, couloirs valides', () => {
  for (const [seed, roomCount] of [['u1', 25], ['u2', 30], ['u3', 35], ['u4', 40], ['u5', 40]] as const) {
    const d = draftFor(seed, { roomCount });
    const tree = d.connections.length;
    addLoops(new Rng(seed).fork('loops'), d, 6, kindsFor(d));
    expect(d.connections.length).toBeGreaterThan(tree);

    const doorKeys = [d.entranceDoor, ...d.connections.flatMap((c) => c.doors)].map((dr) => `${dr.at.x},${dr.at.y}`);
    expect(new Set(doorKeys).size).toBe(doorKeys.length);

    for (const c of d.connections.slice(tree)) {
      expect(c.isLoop).toBe(true);
      expect(c.a).toBeLessThan(c.b);
      const ra = d.rooms[c.a]!.shape.rect;
      const rb = d.rooms[c.b]!.shape.rect;
      for (const dr of c.doors) expect(d.map.isDoor(dr.at)).toBe(true);
      if (c.kind === 'direct') {
        expect(c.doors).toHaveLength(1);
        expect(c.corridor).toBeUndefined();
        const at = c.doors[0]!.at;
        expect(besideRect(at, ra) && besideRect(at, rb)).toBe(true);
        // Ses deux autres voisins sont des murs.
        const others = [{ x: at.x + 1, y: at.y }, { x: at.x - 1, y: at.y }, { x: at.x, y: at.y + 1 }, { x: at.x, y: at.y - 1 }]
          .filter((p) => d.map.isFloor(p) || d.map.isDoor(p));
        expect(others).toHaveLength(2);
      } else {
        const cor = c.corridor!;
        expect(c.doors).toHaveLength(2);
        expect(cor.length).toBeGreaterThanOrEqual(2);
        expect(cor.length).toBeLessThanOrEqual(8);
        const [da, db] = [c.doors[0]!.at, c.doors[1]!.at];
        expect(besideRect(da, ra) && adjacent(da, cor[0]!)).toBe(true);
        expect(besideRect(db, rb) && adjacent(db, cor[cor.length - 1]!)).toBe(true);
        const path = [da, ...cor, db];
        let bends = 0;
        for (let i = 1; i < path.length; i++) {
          expect(adjacent(path[i - 1]!, path[i]!)).toBe(true);
          if (i >= 2) {
            const [p, q, r] = [path[i - 2]!, path[i - 1]!, path[i]!];
            if (q.x - p.x !== r.x - q.x || q.y - p.y !== r.y - q.y) bends++;
          }
        }
        expect(bends).toBeLessThanOrEqual(1);
        for (const p of cor) expect(d.map.isFloor(p)).toBe(true);
      }
    }
  }
});

test('déterministe', () => {
  const run = () => {
    const d = draftFor('det', { roomCount: 30 });
    addLoops(new Rng('det'), d, 5, kindsFor(d));
    return JSON.stringify(d.connections);
  };
  expect(run()).toBe(run());
});
