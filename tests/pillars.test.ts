import { expect, test } from 'vitest';
import { pointKey } from '../src/core/geometry';
import type { Level, Room, RoomShape } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { canHavePillars } from '../src/core/retouches';
import { shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { getStyle } from '../src/render/styles';
import { labelRect } from '../src/render/parts/labels';
import { pillarCenters, pillarStations, pillarsSvg, roomHasPillars } from '../src/render/parts/pillars';

/** Niveau d'une salle (id donné), portes aux cases données. */
function oneRoom(shape: RoomShape, doors: { x: number; y: number; o?: 'h' | 'v' }[] = [], id = 1): Level {
  return {
    index: 0,
    bounds: { x: 0, y: 0, w: 40, h: 40 },
    rooms: [{ id, shape, role: 'normal', depth: 0 }],
    corridors: [],
    doors: doors.map((d, i) => ({ id: i, at: { x: d.x, y: d.y }, orientation: d.o ?? 'h', kind: 'normal' })),
    connections: [],
  };
}
const rect = (x: number, y: number, w: number, h: number): RoomShape => ({ kind: 'rect', rect: { x, y, w, h } });
const centers = (lv: Level) => pillarCenters(lv.rooms[0]!, lv);
const distinct = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);

/** Le pilier (carré de 0,5 centré) chevauche-t-il le cartouche ? */
function overLabel(room: Room, [px, py]: [number, number]): boolean {
  const l = labelRect(room);
  return px + 0.25 > l.x && px - 0.25 < l.x + l.w && py + 0.25 > l.y && py - 0.25 < l.y + l.h;
}

test('piliers : rect 5×5 ⇒ une rangée ; 8×6 ⇒ deux rangées ; ronde 7 ⇒ cercle ; jamais sur cartouche ni devant une porte', () => {
  // 5×5 : une rangée au milieu, à 1 case des murs, un toutes les 2 cases
  expect(centers(oneRoom(rect(10, 10, 5, 5)))).toEqual([[11.5, 12.5], [13.5, 12.5]]);
  // petit côté 6 : sur des centres de cases, une rangée unique ne peut pas être symétrique ; deux rangées
  // aux cases 1 et 4 (ruling R7)
  const r86 = centers(oneRoom(rect(10, 10, 8, 6)));
  expect(distinct(r86.map((p) => p[1]))).toEqual([11.5, 14.5]);
  expect(distinct(r86.map((p) => p[0]))).toEqual([12.5, 15.5]);
  // petit côté ≥ 7 : deux rangées, à 1 case des murs ; grand axe vertical traité de même
  const r87 = centers(oneRoom(rect(10, 10, 8, 7)));
  expect(distinct(r87.map((p) => p[1]))).toEqual([11.5, 15.5]);
  // grand côté 8 : cases 2 et 5 (symétriques, écart 3)
  expect(distinct(r87.map((p) => p[0]))).toEqual([12.5, 15.5]);
  const r79 = centers(oneRoom(rect(10, 10, 7, 9)));
  expect(distinct(r79.map((p) => p[0]))).toEqual([11.5, 15.5]);
  expect(distinct(r79.map((p) => p[1]))).toEqual([11.5, 13.5, 15.5, 17.5]);
  // ronde 7 : 6 piliers sur un cercle à mi-chemin entre le centre et le mur ; ronde 9 : 8
  for (const [d, n] of [[7, 6], [9, 8]] as const) {
    const lv = oneRoom({ kind: 'round', rect: { x: 4, y: 4, w: d, h: d } });
    const ps = centers(lv);
    expect(ps).toHaveLength(n);
    const c = 4 + d / 2;
    for (const [x, y] of ps) expect(Math.hypot(x - c, y - c)).toBeCloseTo(d / 4, 5);
  }
  // octogone 9 : cercle de 8 ; octogone 5 : cercle de 6
  expect(centers(oneRoom({ kind: 'octagon', rect: { x: 4, y: 4, w: 9, h: 9 }, cut: 2 }))).toHaveLength(8);
  expect(centers(oneRoom({ kind: 'octagon', rect: { x: 4, y: 4, w: 5, h: 5 }, cut: 1 }))).toHaveLength(6);
  // cartouche : 5×7 à rangée centrale verticale ⇒ le pilier qui tomberait sur la case du cartouche est retiré
  const col = oneRoom(rect(10, 10, 5, 7));
  expect(centers(col)).toEqual([[12.5, 11.5], [12.5, 15.5]]);
  // nombre à deux chiffres : cartouche plus large, toujours évité
  const wide = oneRoom(rect(10, 10, 5, 5), [], 42);
  for (const p of centers(wide)) expect(overLabel(wide.rooms[0]!, p)).toBe(false);
  // porte : aucune case de pilier 4-voisine d'une porte
  const roundShape: RoomShape = { kind: 'round', rect: { x: 4, y: 4, w: 7, h: 7 } };
  const free = centers(oneRoom(roundShape));
  expect(centers(oneRoom(roundShape, [{ x: 7, y: 3 }]))).toEqual(free); // vraie porte nord : loin des piliers
  const [fx, fy] = free[0]!;
  const door = { x: Math.floor(fx) + 1, y: Math.floor(fy) }; // porte artificielle contre la case d'un pilier
  const near = ([x, y]: [number, number]) => Math.abs(Math.floor(x) - door.x) + Math.abs(Math.floor(y) - door.y) === 1;
  const blocked = centers(oneRoom(roundShape, [door]));
  expect(blocked).not.toContainEqual(free[0]);
  expect(blocked).toEqual(free.filter((p) => !near(p)));
});

test('piliers : formes à angles droits ⇒ seulement sur des cases dont les 8 voisines sont dans la salle', () => {
  const ell: RoomShape = { kind: 'ell', rect: { x: 0, y: 0, w: 5, h: 5 }, notch: { x: 0, y: 0, w: 2, h: 2 } };
  const ps = centers(oneRoom(ell));
  expect(ps).toEqual([[3.5, 2.5]]);
  const cross: RoomShape = { kind: 'cross', rect: { x: 0, y: 0, w: 7, h: 8 }, notch: { w: 2, h: 2 } };
  const cells = new Set(shapeCells(cross).map(pointKey));
  for (const [x, y] of centers(oneRoom(cross))) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      expect(cells.has(pointKey({ x: Math.floor(x) + dx, y: Math.floor(y) + dy }))).toBe(true);
    }
  }
});

test('piliers sur plans générés Variés : dans la salle, jamais sur cartouche ni voisins d’une porte, déterministes', () => {
  for (const seed of ['p1', 'p2', 'p3']) {
    const lv = generate(normalizeParams({ seed, roomCount: 40, roomShapes: 'varied' })).levels[0]!;
    const doors = new Set(lv.doors.map((d) => pointKey(d.at)));
    for (const room of lv.rooms.filter(canHavePillars)) {
      const ps = pillarCenters(room, lv);
      expect(pillarCenters(room, lv)).toEqual(ps);
      const cells = new Set(shapeCells(room.shape).map(pointKey));
      for (const p of ps) {
        const c = { x: Math.floor(p[0]), y: Math.floor(p[1]) };
        expect(cells.has(pointKey(c))).toBe(true);
        expect(overLabel(room, p)).toBe(false);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) expect(doors.has(pointKey({ x: c.x + dx, y: c.y + dy }))).toBe(false);
      }
    }
  }
});

test('pillarsSvg : encre du style, nombres à 2 décimales, filtre de cases, rien si aucune salle', () => {
  const lv = oneRoom({ kind: 'round', rect: { x: 4, y: 4, w: 9, h: 9 } }, [], 7);
  for (const style of ['plain', 'blueprint'] as const) {
    const pal = getStyle(style).palette;
    const svg = pillarsSvg(lv, [7], pal);
    expect(svg).toContain(`class="pillars" fill="${pal.ink}"`);
    expect(svg).not.toMatch(/\d\.\d{3,}/);
    expect(svg.match(/<circle/g)).toHaveLength(8);
  }
  const pal = getStyle('plain').palette;
  expect(pillarsSvg(lv, [], pal)).toBe('');
  expect(pillarsSvg(lv, [99], pal)).toBe('');
  expect(pillarsSvg(lv, [7], pal, new Set(['0,0']))).toBe('');
  const r = oneRoom(rect(10, 10, 5, 5));
  expect(pillarsSvg(r, [1], pal).match(/<rect/g)).toHaveLength(2);
  expect(pillarsSvg(r, [1], pal, new Set([pointKey({ x: 11, y: 12 })])).match(/<rect/g)).toHaveLength(1);
});

test('pillarStations : cases 1..n−2, symétriques, écarts de 2 ou 3, le plus de piliers possible (R7)', () => {
  expect([5, 6, 7, 8, 9, 10].map(pillarStations)).toEqual([[1, 3], [1, 4], [1, 3, 5], [2, 5], [1, 3, 5, 7], [1, 3, 6, 8]]);
  expect(pillarStations(4)).toEqual([]); // cases 1 et 2 : écart de 1
});

test('piliers : sur des centres de cases, symétrie exacte selon les deux axes', () => {
  for (const [w, h] of [[6, 6], [8, 6], [6, 8], [5, 5], [7, 7], [8, 8], [8, 7], [7, 9], [5, 8]] as const) {
    const ps = centers(oneRoom(rect(10, 10, w, h)));
    expect(ps.length, `${w}×${h}`).toBeGreaterThan(0);
    const cx = 10 + w / 2, cy = 10 + h / 2;
    const set = new Set(ps.map(([x, y]) => `${x},${y}`));
    for (const [x, y] of ps) {
      expect(x % 1, `${w}×${h} centre de case`).toBe(0.5);
      expect(y % 1).toBe(0.5);
      expect(set.has(`${2 * cx - x},${y}`), `${w}×${h} miroir vertical de ${x},${y}`).toBe(true);
      expect(set.has(`${x},${2 * cy - y}`), `${w}×${h} miroir horizontal de ${x},${y}`).toBe(true);
      expect(x).toBeGreaterThanOrEqual(11.5);
      expect(x).toBeLessThanOrEqual(10 + w - 1.5);
      expect(y).toBeGreaterThanOrEqual(11.5);
      expect(y).toBeLessThanOrEqual(10 + h - 1.5);
    }
  }
  // 6×6 : carré de 2×2 aux cases {1, 4} × {1, 4}
  expect(centers(oneRoom(rect(10, 10, 6, 6)))).toEqual([[11.5, 11.5], [14.5, 11.5], [11.5, 14.5], [14.5, 14.5]]);
});

test('roomHasPillars : vrai seulement si la disposition donne au moins un pilier', () => {
  // L 5×7 à encoche 3×5 : bras de 2 cases, aucune case à 1 case des murs
  const ell = oneRoom({ kind: 'ell', rect: { x: 0, y: 0, w: 5, h: 7 }, notch: { x: 0, y: 0, w: 3, h: 5 } });
  expect(canHavePillars(ell.rooms[0]!)).toBe(true); // englobant ≥ 5×5
  expect(centers(ell)).toEqual([]);
  expect(roomHasPillars(ell.rooms[0]!, ell)).toBe(false);
  const r = oneRoom(rect(10, 10, 5, 5));
  expect(roomHasPillars(r.rooms[0]!, r)).toBe(true);
  expect(roomHasPillars({ ...r.rooms[0]!, shape: rect(10, 10, 4, 6) }, r)).toBe(false);
});
