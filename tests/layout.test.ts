import { expect, test } from 'vitest';
import { Rng } from '../src/core/rng';
import { normalizeParams } from '../src/core/params';
import { KindChooser } from '../src/gen/connectionKind';
import { workAreaSide } from '../src/gen/layout';
import { draftFor } from './helpers';

test('côté de la zone de travail', () => {
  expect(workAreaSide(2)).toBe(24);
  expect(workAreaSide(12)).toBe(33);
  expect(workAreaSide(60)).toBe(73);
});

test.each(['edge-n', 'edge-s', 'edge-e', 'edge-w'] as const)('entrée %s contre le bon bord', (entrance) => {
  for (const seed of ['a', 'b', 'c', 'd', 'e']) {
    const d = draftFor(seed, { entrance });
    const r = d.rooms.find((r) => r.isEntrance)!.shape.rect;
    const b = d.bounds;
    const touches = {
      'edge-n': r.y === b.y + 1,
      'edge-s': r.y + r.h === b.y + b.h - 1,
      'edge-w': r.x === b.x + 1,
      'edge-e': r.x + r.w === b.x + b.w - 1,
    }[entrance];
    expect(touches).toBe(true);
    expect(d.entranceDoor.outside).toBe(true);
    const door = d.entranceDoor.at;
    const onEdge = { 'edge-n': door.y === b.y, 'edge-s': door.y === b.y + b.h - 1, 'edge-w': door.x === b.x, 'edge-e': door.x === b.x + b.w - 1 }[entrance];
    expect(onEdge).toBe(true);
    expect(d.map.isDoor(door)).toBe(true);
  }
});

test('entrée center : la salle contient le centre de la zone à 3 cases près', () => {
  for (const seed of ['a', 'b', 'c', 'd', 'e']) {
    const d = draftFor(seed, { entrance: 'center' });
    const r = d.rooms.find((r) => r.isEntrance)!.shape.rect;
    const b = d.bounds;
    // Centres en demi-cases (coordonnées doublées) pour rester en entiers.
    expect(Math.abs(2 * r.x + r.w - (2 * b.x + b.w))).toBeLessThanOrEqual(6);
    expect(Math.abs(2 * r.y + r.h - (2 * b.y + b.h))).toBeLessThanOrEqual(6);
    expect(d.entranceDoor.outside).toBe(true);
    const door = d.entranceDoor.at;
    const besideRoom =
      (door.x >= r.x && door.x < r.x + r.w && (door.y === r.y - 1 || door.y === r.y + r.h)) ||
      (door.y >= r.y && door.y < r.y + r.h && (door.x === r.x - 1 || door.x === r.x + r.w));
    expect(besideRoom).toBe(true);
    expect(d.map.isDoor(door)).toBe(true);
  }
});

test('12 salles placées avec les réglages par défaut (50 seeds)', () => {
  for (let i = 0; i < 50; i++) expect(draftFor('s' + i, {}).rooms).toHaveLength(12);
});

test("chaque nouvelle salle a exactement une connexion d'arbre vers une salle antérieure", () => {
  const d = draftFor('tree', { roomCount: 20 });
  expect(d.connections.filter((c) => !c.isLoop)).toHaveLength(d.rooms.length - 1);
  for (const c of d.connections) expect(Math.min(c.a, c.b)).toBeLessThan(Math.max(c.a, c.b));
  for (const r of d.rooms.slice(1)) expect(d.connections.filter((c) => c.b === r.key)).toHaveLength(1);
});

test('tailles de salles et de couloirs dans les bornes', () => {
  const d = draftFor('sizes', { roomCount: 40 });
  for (const r of d.rooms) {
    const [lo, hi] = r.isEntrance ? [3, 6] : [3, 8];
    for (const v of [r.shape.rect.w, r.shape.rect.h]) {
      expect(v).toBeGreaterThanOrEqual(lo);
      expect(v).toBeLessThanOrEqual(hi);
    }
  }
  for (const c of d.connections) {
    if (c.corridor) {
      expect(c.corridor.length).toBeGreaterThanOrEqual(2);
      expect(c.corridor.length).toBeLessThanOrEqual(8);
    }
  }
});

test('connexions : portes et couloirs cohérents avec la carte', () => {
  const d = draftFor('shape', { roomCount: 30 });
  for (const c of d.connections) {
    for (const door of c.doors) expect(d.map.isDoor(door.at)).toBe(true);
    if (c.kind === 'direct') {
      expect(c.doors).toHaveLength(1);
      expect(c.corridor).toBeUndefined();
    } else {
      expect(c.doors).toHaveLength(2);
      const path = [c.doors[0]!.at, ...c.corridor!, c.doors[1]!.at];
      for (let i = 1; i < path.length; i++) {
        const [p, q] = [path[i - 1]!, path[i]!];
        expect(Math.abs(p.x - q.x) + Math.abs(p.y - q.y)).toBe(1);
      }
      for (const p of c.corridor!) expect(d.map.isFloor(p)).toBe(true);
    }
  }
});

test.each(['edge-n', 'edge-s', 'edge-e', 'edge-w', 'edge-any', 'center'] as const)(
  'entrée %s : aucune case de porte partagée entre connexions ou avec la porte extérieure',
  (entrance) => {
    for (let i = 0; i < 100; i++) {
      const d = draftFor('c' + i, { entrance, roomCount: 20 });
      const keys = [d.entranceDoor.at, ...d.connections.flatMap((c) => c.doors.map((door) => door.at))].map(
        (p) => `${p.x},${p.y}`,
      );
      expect(new Set(keys).size).toBe(keys.length);
    }
  },
);

test('déterministe pour une même seed', () => {
  expect(JSON.stringify(draftFor('det', { roomCount: 25 }).rooms)).toBe(JSON.stringify(draftFor('det', { roomCount: 25 }).rooms));
});

test('préférence direct en auto ⇒ majorité de connexions directes', () => {
  let direct = 0, total = 0;
  for (let i = 0; i < 20; i++) {
    for (const c of draftFor('p' + i, { connectionPreference: 'direct' }).connections) {
      total++;
      if (c.kind === 'direct') direct++;
    }
  }
  expect(direct / total).toBeGreaterThan(0.6);
});

test('KindChooser avec cible : atteint exactement la cible si tout est posé comme voulu', () => {
  const k = new KindChooser(new Rng('k'), normalizeParams({ seed: 'k' }), 10, 4);
  let n = 0;
  for (let i = 0; i < 10; i++) {
    const [want] = k.next();
    k.record(want);
    if (want === 'corridor') n++;
  }
  expect(n).toBe(4);
  expect(k.corridorsPlaced).toBe(4);
});

test('KindChooser : le type de repli est l\'autre type', () => {
  const k = new KindChooser(new Rng('k2'), normalizeParams({ seed: 'k2' }), 5, null);
  for (let i = 0; i < 20; i++) {
    const [want, fallback] = k.next();
    expect(fallback).not.toBe(want);
  }
});

test.each(['edge-n', 'edge-s', 'edge-e', 'edge-w', 'center'] as const)('varied : l\'entrée %s prend aussi des formes non rectangulaires', (entrance) => {
  const kinds = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const d = draftFor('ve' + i, { entrance, roomShapes: 'varied' });
    const e = d.rooms[0]!;
    kinds.add(e.shape.kind);
    expect(d.map.isDoor(d.entranceDoor.at)).toBe(true);
  }
  expect(kinds.size).toBeGreaterThan(1);
});
