import { expect, test } from 'vitest';
import { generate } from '../src/gen/generate';
import { normalizeParams } from '../src/core/params';
import { pointKey } from '../src/core/geometry';
import { hashString, Rng } from '../src/core/rng';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, STYLE_IDS } from '../src/render/options';
import { renderLevel } from '../src/render/svg';
import { getStyle } from '../src/render/styles';
import { rockCells, WOVEN_FILL_DISTANCE, WOVEN_MAX_POCKET } from '../src/render/parts/hatching';
import { levelOf } from './helpers';

const level = generate(normalizeParams({ seed: 'r', roomCount: 10 })).levels[0]!;

test('constantes du remplissage tissé', () => {
  expect(WOVEN_FILL_DISTANCE).toBe(2);
  expect(WOVEN_MAX_POCKET).toBe(6);
});

test('getStyle : chaque identifiant donne son propre style', () => {
  for (const id of STYLE_IDS) expect(getStyle(id).id).toBe(id);
});

test('styles encrés : murs de 0,30, décalage ±0,045', () => {
  for (const id of ['ink-chaotic', 'ink-woven'] as const) expect(getStyle(id).wall).toEqual({ width: 0.3, jitter: 0.09 });
});

test('tissé : toute case à distance ≤ 1 est dessinée ; aucune case à distance ≥ 3 hors petite poche', () => {
  const lvl = generate(normalizeParams({ seed: 'w', roomCount: 30, loopRate: 0.25 })).levels[0]!;
  const g = buildGeometry(lvl);
  const cells = new Set(rockCells(g, 'ink-woven', new Rng('w').fork('render')).map(pointKey));
  for (let y = g.frame.y; y < g.frame.y + g.frame.h; y++) for (let x = g.frame.x; x < g.frame.x + g.frame.w; x++) {
    const d = g.dist(x, y), drawn = cells.has(pointKey({ x, y }));
    if (d === 0) expect(drawn).toBe(false);
    if (d === 1) expect(drawn).toBe(true);
    if (d >= 3) expect(drawn).toBe((g.closedPocketSize(x, y) ?? Infinity) <= WOVEN_MAX_POCKET);
  }
  expect(cells.size).toBeGreaterThan(0);
});

/** Anneau de salles autour d'un trou carré de côté `hole` (coin haut-gauche du trou en (2,2)). */
function ring(hole: number) {
  const s = hole + 4;
  return levelOf([
    { x: 0, y: 0, w: s, h: 2 },
    { x: 0, y: s - 2, w: s, h: 2 },
    { x: 0, y: 2, w: 2, h: hole },
    { x: s - 2, y: 2, w: 2, h: hole },
  ], [], []);
}

test('tissé : une petite poche fermée est comblée, une grande ne l\'est pas', () => {
  // trou 6×6 : poche 2×2 (dist 3) → comblée, et tout le trou est dessiné
  const small = buildGeometry(ring(6));
  expect(small.closedPocketSize(4, 4)).toBe(4);
  const sCells = new Set(rockCells(small, 'ink-woven', new Rng('p')).map(pointKey));
  for (let y = 2; y < 8; y++) for (let x = 2; x < 8; x++) expect(sCells.has(pointKey({ x, y }))).toBe(true);

  // trou 10×10 : poche 6×6 = 36 cases → non comblée ; la bande de distance 1 l'est
  const big = buildGeometry(ring(10));
  expect(big.closedPocketSize(6, 6)).toBe(36);
  const bCells = new Set(rockCells(big, 'ink-woven', new Rng('p')).map(pointKey));
  for (let y = 4; y < 10; y++) for (let x = 4; x < 10; x++) expect(bCells.has(pointKey({ x, y }))).toBe(false);
  for (let x = 2; x < 12; x++) expect(bCells.has(pointKey({ x, y: 2 }))).toBe(true);
});

test('chaotique : distance 1 toujours, distance 2 en partie, jamais au-delà', () => {
  const g = buildGeometry(level);
  const cells = rockCells(g, 'ink-chaotic', new Rng('c'));
  const byD = [0, 0, 0, 0];
  for (const p of cells) byD[Math.min(3, g.dist(p.x, p.y))]!++;
  let d1 = 0, d2 = 0;
  for (let y = g.frame.y; y < g.frame.y + g.frame.h; y++) for (let x = g.frame.x; x < g.frame.x + g.frame.w; x++) {
    if (g.dist(x, y) === 1) d1++;
    if (g.dist(x, y) === 2) d2++;
  }
  expect(byD[0]).toBe(0);
  expect(byD[3]).toBe(0);
  expect(byD[1]).toBe(d1);
  expect(byD[2]! / d2).toBeGreaterThan(0.45);
  expect(byD[2]! / d2).toBeLessThan(0.75);
});

test.each(['ink-chaotic', 'ink-woven'] as const)('%s : déterministe, et indépendant de la view', (style) => {
  const o = normalizeRender({ style });
  const full = renderLevel(level, 'r', o);
  expect(renderLevel(level, 'r', o)).toBe(full);
  const part = renderLevel(level, 'r', o, { view: { x: 3, y: 3, w: 7, h: 11 } });
  expect(part).toContain('viewBox="3 3 7 11"');
  expect(part.replace(/<svg[^>]*>/, '')).toBe(full.replace(/<svg[^>]*>/, ''));
  expect(full).toContain('class="hatch"');
  // coordonnées à 2 décimales au plus (les épaisseurs de trait fixées, 0,085 ou 0,045, sont exclues)
  expect(full.replace(/stroke-width="[\d.]+"/g, '')).not.toMatch(/\d\.\d{3,}/);
});

test.each(['ink-chaotic', 'ink-woven'] as const)('%s : roche grisée seulement si l’option est active', (style) => {
  expect(renderLevel(level, 'r', normalizeRender({ style, rockTone: false }))).not.toContain('#c9c9c9');
  const svg = renderLevel(level, 'r', normalizeRender({ style, rockTone: true }));
  expect(svg).toContain('#c9c9c9');
  expect(svg.indexOf('class="rock-tone"')).toBeLessThan(svg.indexOf('class="hatch"'));
  // la roche grisée n'altère pas les hachures
  const hatch = (s: string) => s.match(/<path class="hatch"[^>]*>/)![0];
  expect(hatch(svg)).toBe(hatch(renderLevel(level, 'r', normalizeRender({ style, rockTone: false }))));
});

test.each(['ink-chaotic', 'ink-woven'] as const)('%s : débris dans les salles, jamais sur un cartouche ni une porte', (style) => {
  const big = generate(normalizeParams({ seed: 'deb', roomCount: 40 })).levels[0]!;
  const svg = renderLevel(big, 'deb', normalizeRender({ style }));
  const g = buildGeometry(big);
  const group = svg.match(/<g class="debris"[^>]*>([\s\S]*?)<\/g>/);
  expect(group).not.toBeNull();
  const circles = [...group![1]!.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)"/g)].map((m) => ({ x: Math.floor(Number(m[1])), y: Math.floor(Number(m[2])) }));
  expect(circles.length).toBeGreaterThan(10);
  const forbidden = new Set<string>(big.doors.map((d) => pointKey(d.at)));
  for (const r of big.rooms) {
    const { x, y, w, h } = r.shape.rect;
    const cx = x + w / 2, cy = y + h / 2, bw = 0.6 + 0.35 * String(r.id).length;
    for (let j = Math.floor(cy - 0.45); j < Math.ceil(cy + 0.45); j++)
      for (let i = Math.floor(cx - bw / 2); i < Math.ceil(cx + bw / 2); i++) forbidden.add(pointKey({ x: i, y: j }));
  }
  for (const c of circles) {
    expect(g.isRoomCell(c.x, c.y)).toBe(true);
    expect(forbidden.has(pointKey(c))).toBe(false);
  }
});

test('empreintes de référence par style', () => {
  expect(STYLE_IDS.map((style) => hashString(renderLevel(level, 'r', normalizeRender({ style }))).join('-'))).toMatchInlineSnapshot(`
    [
      "4183313927-3538265244-2872171672-95531404",
      "4258875395-279181926-577207249-1469638347",
      "918178955-1552185021-2312314240-2885232770",
      "175404850-2017762390-197990112-3775400226",
    ]
  `);
});

test('performance : 60 salles en Encre tissée < 300 ms en Node', () => {
  const big = generate(normalizeParams({ seed: 'perf', roomCount: 60 })).levels[0]!;
  const o = normalizeRender({ style: 'ink-woven' });
  renderLevel(big, 'perf', o);
  const t = performance.now();
  renderLevel(big, 'perf', o);
  expect(performance.now() - t).toBeLessThan(300);
});
