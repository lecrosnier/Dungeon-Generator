// Les mesures gardent le minimum de 3 essais, pas la médiane.
// Tests de durée. Ils tournent seuls, après tous les autres fichiers (voir vite.config.ts) : en parallèle avec la suite,
// la charge de la machine rendait les mesures aléatoires. Chaque mesure est le minimum de plusieurs essais.
import { expect, test } from 'vitest';
import type { Dungeon, EntrancePosition, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { generate } from '../src/gen/generate';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, STYLE_IDS } from '../src/render/options';
import { roomHasPillars } from '../src/render/parts/pillars';
import { renderLevel } from '../src/render/svg';

const ENTRANCES: readonly EntrancePosition[] = ['edge-s', 'edge-n', 'edge-e', 'edge-w', 'edge-any', 'center'];
const level = (d: Dungeon): Level => d.levels[0]!;
const levelOf = (seed: string, o: Partial<GenerationParams>): Level => level(generate(normalizeParams({ seed, ...o })));

/** Meilleure durée (ms) de `run` sur `runs` essais. */
function bestMs(run: () => void, runs = 3): number {
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    run();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

test('performance : 60 salles en moins de 100 ms', () => {
  const p = normalizeParams({ seed: 'perf', roomCount: 60, loopRate: 0.5 }); generate(p);
  expect(bestMs(() => generate(p))).toBeLessThan(100);
});

test('performance : 60 salles variées en moins de 100 ms', () => {
  const p = normalizeParams({ seed: 'perf', roomCount: 60, loopRate: 0.5, roomShapes: 'varied' }); generate(p);
  expect(bestMs(() => generate(p))).toBeLessThan(100);
});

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
    expect(bestMs(() => generate(p)), c.seed).toBeLessThan(300);
    expect(level(generate(p)).rooms.length, c.seed).toBe(c.roomCount);
  }
});

test('performance : 60 salles en Encre tissée < 300 ms en Node', () => {
  const big = level(generate(normalizeParams({ seed: 'perf', roomCount: 60 })));
  const o = normalizeRender({ style: 'ink-woven' });
  renderLevel(big, 'perf', o);
  expect(bestMs(() => renderLevel(big, 'perf', o))).toBeLessThan(300);
});

test('performance : 60 salles, construction de la géométrie < 500 ms', () => {
  const lv = level(generate(normalizeParams({ seed: 'perf', roomCount: 60 })));
  const ms = bestMs(() => {
    const g = buildGeometry(lv);
    for (let y = g.frame.y; y < g.frame.y + g.frame.h; y++)
      for (let x = g.frame.x; x < g.frame.x + g.frame.w; x++) { g.dist(x, y); g.closedPocketSize(x, y); }
  });
  expect(ms).toBeLessThan(500);
});

test('performance : 60 salles, Sobre < 1000 ms', () => {
  const big = level(generate(normalizeParams({ seed: 'perf', roomCount: 60 })));
  expect(bestMs(() => renderLevel(big, 'perf', normalizeRender({ style: 'plain' })))).toBeLessThan(1000);
});

test('performance : Caverne rooms=46, renderLevel < 300 ms en Node', () => {
  const lv = levelOf('perf', { roomShapes: 'cavern', roomCount: 46 });
  renderLevel(lv, 'perf', normalizeRender({})); // échauffement
  for (const style of STYLE_IDS) {
    expect(bestMs(() => renderLevel(lv, 'perf', normalizeRender({ style }))), style).toBeLessThan(300);
  }
});

test('performance : 60 salles Variées, piliers dans 10 salles, rendu interactif < 300 ms en Node, 4 styles', () => {
  const big = level(generate(normalizeParams({ seed: 'perf', roomCount: 60, roomShapes: 'varied' })));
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
    expect(bestMs(() => renderLevel(big, 'perf', o, { retouches, interactive: true })), style).toBeLessThan(300);
  }
});
