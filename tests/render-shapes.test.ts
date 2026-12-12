import { expect, test } from 'vitest';
import { pointKey } from '../src/core/geometry';
import type { Level, RoomShape } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { octagonCut, shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, STYLE_IDS } from '../src/render/options';
import { rockCells } from '../src/render/parts/hatching';
import { labelRect } from '../src/render/parts/labels';
import { roomHasPillars } from '../src/render/parts/pillars';
import { renderLevel } from '../src/render/svg';
import { roomFloorFilter } from '../src/export/pages';
import { f } from '../src/render/fmt';
import { rockCellsAt } from '../src/render/styles';

/** Niveau fait main : une salle de forme donnée, une porte au nord et deux cases de couloir. */
function shapedLevel(shape: RoomShape, door: { x: number; y: number }): Level {
  return {
    index: 0,
    bounds: { x: 0, y: 0, w: 40, h: 40 },
    rooms: [{ id: 1, shape, role: 'entrance', depth: 0 }],
    corridors: [{ id: 0, cells: [{ x: door.x, y: door.y - 1 }, { x: door.x, y: door.y - 2 }] }],
    doors: [{ id: 0, at: door, orientation: 'h', kind: 'normal' }],
    connections: [],
  };
}

// Ronde d = 7 en (2,3) : centre (5,5 ; 6,5), r = 3,5 ; porte nord en (5,2).
const round = shapedLevel({ kind: 'round', rect: { x: 2, y: 3, w: 7, h: 7 } }, { x: 5, y: 2 });
const CX = 5.5, CY = 6.5, R = 3.5;

test('salle ronde : un contour avec un arc (pas d\'escalier) ; partialCells non vide ; déterminisme et view', () => {
  const g = buildGeometry(round);
  expect(g.contours).toHaveLength(1);
  const pts = g.contours[0]!;
  const onCircle = pts.filter((p) => Math.abs(Math.hypot(p.x - CX, p.y - CY) - R) < 0.01);
  expect(onCircle.length).toBeGreaterThan((2 * Math.PI * R) / 0.25 * 0.8);
  // tout sommet dans l'englobant de la salle est sur le cercle (ou un coin de porte, à moins de 0,06)
  for (const p of pts) {
    if (p.y <= 3 && Math.abs(p.x - CX) <= 0.5) continue; // coins de la porte
    if (p.x >= 2 && p.x <= 9 && p.y >= 3 && p.y <= 10) expect(Math.abs(Math.hypot(p.x - CX, p.y - CY) - R)).toBeLessThan(0.01);
  }
  const partial = new Set(g.partialCells.map(pointKey));
  expect(partial.has('5,3')).toBe(true);
  expect(partial.has('2,6')).toBe(true);
  expect(partial.has('5,6')).toBe(false);
  expect(g.floorD).not.toBe('');
  const o = normalizeRender({ style: 'ink-woven' });
  const a = renderLevel(round, 's', o);
  expect(renderLevel(round, 's', o)).toBe(a);
  const v = renderLevel(round, 's', o, { view: { x: 3, y: 2, w: 5, h: 5 } });
  expect(v.replace(/^<svg[^>]*>/, '')).toBe(a.replace(/^<svg[^>]*>/, ''));
  // grille découpée par le tracé exact du sol
  expect(a).toContain(`<clipPath id="grid-clip"><path d="${g.floorD}"/>`);
});

test('case partielle : dessinée en roche par les 4 styles', () => {
  const g = buildGeometry(round);
  const partial = g.partialCells.map(pointKey);
  expect(partial.length).toBeGreaterThan(0);
  for (const k of partial) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    expect(g.dist(x, y)).toBe(1);
  }
  for (const style of ['ink-woven', 'ink-chaotic'] as const) {
    const cells = new Set(rockCells(g, style, new Rng('x')).map(pointKey));
    for (const k of partial) expect(cells.has(k)).toBe(true);
  }
  const band = new Set(rockCellsAt(g, 1).map(pointKey));
  for (const k of partial) expect(band.has(k)).toBe(true);
  // Sobre : la bande de roche couvre la case partielle (5,3) ; Plan bleu : aplat sous tout le cadre
  expect(renderLevel(round, 's', normalizeRender({ style: 'plain' }))).toContain('M5 3h1v1h-1z');
  expect(renderLevel(round, 's', normalizeRender({ style: 'blueprint' }))).toContain('class="rock"');
  // le sol ne contient pas la case partielle comme carré plein
  expect(g.floorD).not.toContain('M4.97 2.97');
});

test('octogone : diagonales présentes dans le tracé des murs', () => {
  const n = 9, cut = octagonCut(n), a = cut + 1;
  const oct = shapedLevel({ kind: 'octagon', rect: { x: 2, y: 3, w: n, h: n }, cut }, { x: 6, y: 2 });
  const g = buildGeometry(oct);
  const pts = g.contours[0]!;
  const has = (x: number, y: number) => pts.findIndex((p) => p.x === x && p.y === y);
  // pan nord-ouest : (x, y+a) → (x+a, y) consécutifs
  const i = has(2, 3 + a), j = has(2 + a, 3);
  expect(i).toBeGreaterThanOrEqual(0);
  expect(j).toBe((i + 1) % pts.length);
  const svg = renderLevel(oct, 's', normalizeRender({ style: 'plain' }));
  expect(svg).toMatch(new RegExp(`2 ${3 + a}L${2 + a} 3`));
  expect(g.partialCells.length).toBe(4 * (cut + 1));
});

test('cartouche d\'un L dans la forme', () => {
  const shape: RoomShape = { kind: 'ell', rect: { x: 0, y: 0, w: 6, h: 6 }, notch: { x: 0, y: 0, w: 4, h: 4 } };
  const lr = labelRect({ id: 3, shape, role: 'normal', depth: 0 });
  const cell = pointKey({ x: Math.floor(lr.x + lr.w / 2), y: Math.floor(lr.y + lr.h / 2) });
  expect(shapeCells(shape).map(pointKey)).toContain(cell);
});

test('nombres ≤ 2 décimales sur un plan Variées de 30 salles, 4 styles', () => {
  const lv = generate(normalizeParams({ seed: 'dec', roomCount: 30, roomShapes: 'varied', roundRooms: 3 })).levels[0]!;
  expect(lv.rooms.some((r) => r.shape.kind === 'round')).toBe(true);
  for (const style of STYLE_IDS) {
    for (const rockTone of [false, true]) {
      const svg = renderLevel(lv, 'dec', normalizeRender({ style, rockTone }), { embedFont: false });
      // épaisseurs de trait (constantes de style) exceptées
      expect(svg.replace(/stroke-width="[^"]*"/g, '').match(/\d\.\d{3,}/g)).toBeNull();
    }
  }
});

test('performance : 60 salles Variées, piliers dans 10 salles, rendu interactif < 300 ms en Node, 4 styles', () => {
  const big = generate(normalizeParams({ seed: 'perf', roomCount: 60, roomShapes: 'varied' })).levels[0]!;
  expect(big.rooms).toHaveLength(60);
  // 10 salles à piliers, de formes variées si possible
  const eligible = big.rooms.filter((r) => roomHasPillars(r, big));
  const byKind = [...eligible].sort((a, b) => Number(a.shape.kind === 'rect') - Number(b.shape.kind === 'rect'));
  const pillars = byKind.slice(0, 10).map((r) => r.id).sort((a, b) => a - b);
  expect(pillars).toHaveLength(10);
  const retouches = { pillars, doors: new Map(), functions: new Map() };
  for (const style of STYLE_IDS) {
    const o = normalizeRender({ style });
    const svg = renderLevel(big, 'perf', o, { retouches, interactive: true }); // préchauffage
    expect(svg).toContain('class="pillars"');
    expect(svg).toContain('data-room=');
    const t = performance.now();
    renderLevel(big, 'perf', o, { retouches, interactive: true });
    expect(performance.now() - t, style).toBeLessThan(300);
  }
});

// Même ronde avec ses quatre portes (emplacements de shapeDoorSlots) et deux cases de couloir derrière chacune.
const round4: Level = {
  ...round,
  corridors: [
    { id: 0, cells: [{ x: 5, y: 1 }, { x: 5, y: 0 }] },
    { id: 1, cells: [{ x: 10, y: 6 }, { x: 11, y: 6 }] },
    { id: 2, cells: [{ x: 5, y: 11 }, { x: 5, y: 12 }] },
    { id: 3, cells: [{ x: 0, y: 6 }, { x: -1, y: 6 }] },
  ],
  doors: [
    { id: 0, at: { x: 5, y: 2 }, orientation: 'h', kind: 'normal' },
    { id: 1, at: { x: 9, y: 6 }, orientation: 'v', kind: 'normal' },
    { id: 2, at: { x: 5, y: 10 }, orientation: 'h', kind: 'normal' },
    { id: 3, at: { x: 1, y: 6 }, orientation: 'v', kind: 'normal' },
  ],
};

test('salle ronde à quatre portes : tout sommet dans l\'englobant est sur le cercle ou un coin de porte', () => {
  const g = buildGeometry(round4);
  expect(g.contours).toHaveLength(1);
  const pts = g.contours[0]!;
  const doorCorner = (p: { x: number; y: number }) =>
    (Math.abs(p.x - CX) <= 0.5 && (p.y <= 3 || p.y >= 10)) || (Math.abs(p.y - CY) <= 0.5 && (p.x <= 2 || p.x >= 9));
  let corners = 0;
  for (const p of pts) {
    if (p.x < 2 || p.x > 9 || p.y < 3 || p.y > 10) continue;
    if (doorCorner(p)) { corners++; continue; }
    expect(Math.abs(Math.hypot(p.x - CX, p.y - CY) - R)).toBeLessThan(0.01);
  }
  expect(corners).toBe(8); // deux coins par porte, sur le bord de l'englobant
  const onCircle = pts.filter((p) => Math.abs(Math.hypot(p.x - CX, p.y - CY) - R) < 0.01);
  expect(onCircle.length).toBeGreaterThan((2 * Math.PI * R) / 0.25 * 0.7);
});

test('page masquée d\'une salle ronde : l\'arc est dessiné', () => {
  const filter = roomFloorFilter(round4, 1);
  const g = buildGeometry(round4, filter);
  const arc = g.contours.flat().filter((p) => Math.abs(Math.hypot(p.x - CX, p.y - CY) - R) < 0.01 && !Number.isInteger(p.x));
  expect(arc.length).toBeGreaterThan(20);
  const svg = renderLevel(round4, 's', normalizeRender({ style: 'plain' }), { floorFilter: filter });
  // sol : contour exact (sommets d'arc) ; murs : mêmes sommets
  expect(svg).toContain(g.floorD);
  const p = arc[0]!;
  expect(svg.split(`${f(p.x)} ${f(p.y)}`).length - 1).toBeGreaterThanOrEqual(2);
  expect(svg.match(/class="door"/g)).toHaveLength(4);
});
