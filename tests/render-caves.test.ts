import { expect, test } from 'vitest';
import { pointKey, type Point } from '../src/core/geometry';
import type { Door, DoorKind, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { hashString } from '../src/core/rng';
import { caveShape, shapeCells, shapeLabelCell } from '../src/core/shapes';
import { roomFloorFilter, roomPages } from '../src/export/pages';
import { generate } from '../src/gen/generate';
import { buildGeometry, type RenderGeometry } from '../src/render/geometry';
import { organicContours } from '../src/render/organic';
import { STYLE_IDS, normalizeRender } from '../src/render/options';
import { zoneBoundariesSvg } from '../src/render/parts/zoneBounds';
import { renderLevel } from '../src/render/svg';
import { t } from '../src/i18n';

const fp = (s: string): string => hashString(s).map((n) => n.toString(16).padStart(8, '0')).join('');
const levelOf = (seed: string, o: Partial<GenerationParams>): Level => generate(normalizeParams({ seed, ...o })).levels[0]!;

/** Cases dessinées en contour lissé : grottes, zones, boyaux. */
function organicSet(level: Level): Set<string> {
  const out = new Set<string>();
  for (const r of level.rooms) if (r.shape.kind === 'cave') for (const p of r.shape.cells) out.add(pointKey(p));
  for (const c of level.corridors) if (c.style === 'cave') for (const p of c.cells) out.add(pointKey(p));
  return out;
}

/**
 * Suites de segments de mur alignés sur une ligne de grille (x ou y entier), d'au moins `min` de long, qui ne
 * bordent aucune case de sol taillée (salle non grotte, galerie, porte de salle), hors des jambages droits des
 * portes de passage posées (passage et une case de part et d'autre, fondu d'une demi-case compris) : un segment
 * qui y entre peut se prolonger dans un boyau droit.
 */
function gridAlignedCaveRuns(level: Level, g: RenderGeometry, min: number): string[] {
  const organic = organicSet(level);
  const jambs = level.doors.filter((d) => d.passage && d.kind !== 'none').map((d) => {
    const w = d.passage!.width;
    return d.orientation === 'h'
      ? { x0: d.at.x - 1.5, x1: d.at.x + w + 1.5, y0: d.at.y - 1.5, y1: d.at.y + 2.5 }
      : { x0: d.at.x - 1.5, x1: d.at.x + 2.5, y0: d.at.y - 1.5, y1: d.at.y + w + 1.5 };
  });
  const inJamb = (a: Point, b: Point) => jambs.some((r) => [a, b].some((p) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1));
  const carved = (x: number, y: number) => g.isFloor(x, y) && !organic.has(`${x},${y}`);
  const bad: string[] = [];
  for (const lp of g.contours) {
    const n = lp.length;
    for (let i = 0; i < n; i++) {
      const a = lp[i]!, b = lp[(i + 1) % n]!;
      const vertical = a.x === b.x && Number.isInteger(a.x);
      const horizontal = a.y === b.y && Number.isInteger(a.y);
      if (!vertical && !horizontal) continue;
      const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      if (len < min || inJamb(a, b)) continue;
      let touchesCarved = false;
      if (vertical) {
        for (let y = Math.floor(Math.min(a.y, b.y)); y < Math.max(a.y, b.y); y++) if (carved(a.x - 1, y) || carved(a.x, y)) touchesCarved = true;
      } else {
        for (let x = Math.floor(Math.min(a.x, b.x)); x < Math.max(a.x, b.x); x++) if (carved(x, a.y - 1) || carved(x, a.y)) touchesCarved = true;
      }
      if (!touchesCarved) bad.push(`${a.x},${a.y}→${b.x},${b.y}`);
    }
  }
  return bad;
}

/** Distance d'un point au segment [a, b]. */
function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

/** Plus petite distance des liaisons entre centres de cases voisines (4-connexes) de `cells` aux murs. */
function skeletonClearance(cells: readonly Point[], g: RenderGeometry): number {
  const set = new Set(cells.map(pointKey));
  const segs: [Point, Point][] = [];
  for (const lp of g.contours) for (let i = 0; i < lp.length; i++) segs.push([lp[i]!, lp[(i + 1) % lp.length]!]);
  let min = Infinity;
  for (const c of cells) {
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]] as const) {
      if ((dx || dy) && !set.has(`${c.x + dx},${c.y + dy}`)) continue;
      for (let k = 0; k <= 4; k++) {
        const p = { x: c.x + 0.5 + (dx * k) / 4, y: c.y + 0.5 + (dy * k) / 4 };
        // seuls les murs proches comptent (la boucle peut être grande)
        for (const [a, b] of segs) {
          if (Math.abs(a.x - p.x) > 3 || Math.abs(a.y - p.y) > 3) continue;
          min = Math.min(min, segDist(p, a, b));
        }
      }
    }
  }
  return min;
}

test.each(['caves', 'cavern', 'mixed'] as const)(
  'rendu %s dans les 4 styles : SVG déterministe, 2 décimales, aucun segment de mur aligné sur la grille plus long que 1,5 case dans les grottes',
  (mode) => {
    for (const seed of ['rc-a', 'rc-b']) {
      const level = levelOf(seed, { roomShapes: mode, roomCount: 20, loopRate: 0.2 });
      const g = buildGeometry(level);
      expect(gridAlignedCaveRuns(level, g, 1.5)).toEqual([]);
      for (const style of STYLE_IDS) {
        const o = normalizeRender({ style });
        const svg = renderLevel(level, seed, o);
        expect(renderLevel(level, seed, o)).toBe(svg);
        // coordonnées au centième (les épaisseurs de trait des styles existants ne sont pas des coordonnées)
        for (const m of svg.matchAll(/ (?:d|x|y|cx|cy|r|width|height|points)="([^"]*)"/g)) expect(m[1]).not.toMatch(/\d\.\d{3,}/);
      }
    }
  },
);

test('grotte : les cases de sol hors du contour lissé sont partielles, dessinées en roche (distance 1)', () => {
  const level = levelOf('rc-a', { roomShapes: 'caves', roomCount: 10 });
  const g = buildGeometry(level);
  expect(g.partialCells.length).toBeGreaterThan(0);
  for (const p of g.partialCells) {
    expect(g.isFloor(p.x, p.y)).toBe(true);
    expect(g.dist(p.x, p.y)).toBe(1);
  }
  // une case de sol entourée de sol n'est jamais partielle
  const floor = new Set(g.floorCells.map(pointKey));
  const partial = new Set(g.partialCells.map(pointKey));
  for (const p of g.floorCells) {
    let inner = true;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (!floor.has(`${p.x + dx},${p.y + dy}`)) inner = false;
    if (inner) expect(partial.has(pointKey(p))).toBe(false);
  }
});

test('boyau de 1 case : largeur dessinée ≥ 0,8 case partout', () => {
  // deux grottes rondes reliées par un boyau d'une case en escalier
  const blob = (cx: number, cy: number, r: number): Point[] => {
    const out: Point[] = [];
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) out.push({ x, y });
    return out;
  };
  const tunnel: Point[] = [];
  for (let k = 0; k < 6; k++) { tunnel.push({ x: 9 + k, y: 8 + k }); tunnel.push({ x: 10 + k, y: 8 + k }); }
  const level: Level = {
    index: 0,
    bounds: { x: 0, y: 0, w: 40, h: 40 },
    rooms: [
      { id: 1, shape: caveShape(blob(5, 6, 3)), role: 'entrance', depth: 0 },
      { id: 2, shape: caveShape(blob(19, 17, 3)), role: 'normal', depth: 1 },
    ],
    corridors: [{ id: 0, cells: tunnel.filter((p) => p.x >= 9 && p.x <= 15), style: 'cave' }],
    doors: [],
    connections: [{ id: 0, a: 1, b: 2, via: { kind: 'tunnel', corridor: 0 }, isLoop: false }],
  };
  const g = buildGeometry(level);
  expect(skeletonClearance(level.corridors[0]!.cells, g)).toBeGreaterThanOrEqual(0.4 - 0.01);
  // et dans des plans générés : tous les boyaux
  for (const seed of ['rc-a', 'rc-b', 'rc-c']) {
    const lv = levelOf(seed, { roomShapes: 'caves', roomCount: 14 });
    const gg = buildGeometry(lv);
    for (const c of lv.corridors) if (c.style === 'cave') expect(skeletonClearance(c.cells, gg)).toBeGreaterThanOrEqual(0.4 - 0.01);
  }
});

test('organicContours : boucles horaires, déterministes, au centième ; jambages droits autour d\'un emplacement', () => {
  // couloir vertical de 1 case (x = 5, y = 0..9) entre deux salles 5×3
  const cells = new Set<string>();
  for (let y = 0; y < 10; y++) cells.add(`5,${y}`);
  for (let y = -3; y < 0; y++) for (let x = 3; x < 8; x++) cells.add(`${x},${y}`);
  for (let y = 10; y < 13; y++) for (let x = 3; x < 8; x++) cells.add(`${x},${y}`);
  const isFloor = (x: number, y: number) => cells.has(`${x},${y}`);
  const frame = { x: 0, y: -6, w: 12, h: 22 };
  const loops = organicContours(isFloor, frame, []);
  expect(organicContours(isFloor, frame, [])).toEqual(loops);
  expect(loops).toHaveLength(1);
  const area = (lp: readonly Point[]) => lp.reduce((s, p, i) => {
    const q = lp[(i + 1) % lp.length]!;
    return s + p.x * q.y - q.x * p.y;
  }, 0) / 2;
  expect(area(loops[0]!)).toBeGreaterThan(0); // horaire à l'écran (y vers le bas)
  for (const p of loops[0]!) {
    expect(Math.round(p.x * 100) / 100).toBe(p.x);
    expect(Math.round(p.y * 100) / 100).toBe(p.y);
  }
  // emplacement en (5,5), porte horizontale : de y = 4 à y = 7, les murs sont sur x = 5 et x = 6
  const pinned = organicContours(isFloor, frame, [{ at: { x: 5, y: 5 }, orientation: 'h', width: 1 }]);
  const near = pinned[0]!.filter((p) => p.y >= 4 && p.y <= 7);
  expect(near.length).toBeGreaterThan(0);
  for (const p of near) expect(p.x === 5 || p.x === 6).toBe(true);
});

test('mixte : la galerie rejoint la grotte sans marche (à sa bouche, pas de coin entre deux bords de case)', () => {
  let mouths = 0;
  for (const seed of ['rc-a', 'rc-b', 'rc-c', 'rc-d']) {
    const level = levelOf(seed, { roomShapes: 'mixed', roomCount: 20, loopRate: 0.3 });
    const g = buildGeometry(level);
    // sommet → ses deux segments sont-ils tous deux sur des lignes de grille (marche d'escalier) ?
    const onGrid = (p: Point, q: Point) => (p.x === q.x && Number.isInteger(p.x)) || (p.y === q.y && Number.isInteger(p.y));
    const steps = new Set<string>();
    const allVerts = g.contours.flat();
    for (const lp of g.contours) {
      lp.forEach((p, i) => {
        const a = lp[(i - 1 + lp.length) % lp.length]!, b = lp[(i + 1) % lp.length]!;
        if (onGrid(a, p) && onGrid(p, b)) steps.add(`${p.x},${p.y}`);
      });
    }
    const caveCells = new Set(level.rooms.filter((r) => r.shape.kind === 'cave').flatMap((r) => shapeCells(r.shape).map(pointKey)));
    for (const c of level.connections) {
      if (c.via.kind !== 'gallery') continue;
      const corridor = level.corridors.find((k) => k.id === (c.via as { corridor: number }).corridor)!;
      for (const p of corridor.cells) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          if (!caveCells.has(`${p.x + dx},${p.y + dy}`)) continue;
          // arête commune galerie | grotte : ses deux extrémités
          const ends = dx !== 0
            ? [{ x: p.x + (dx > 0 ? 1 : 0), y: p.y }, { x: p.x + (dx > 0 ? 1 : 0), y: p.y + 1 }]
            : [{ x: p.x, y: p.y + (dy > 0 ? 1 : 0) }, { x: p.x + 1, y: p.y + (dy > 0 ? 1 : 0) }];
          mouths++;
          for (const e of ends) {
            expect(steps.has(`${e.x},${e.y}`), `${seed} bouche ${e.x},${e.y}`).toBe(false);
            // la paroi de la galerie est prolongée jusqu'au contour lissé : un sommet sur sa droite, à ≤ 1,5 du coin
            const onWall = allVerts.some((v) => (dx !== 0
              ? Math.abs(v.y - e.y) < 0.005 && Math.abs(v.x - e.x) <= 1.5
              : Math.abs(v.x - e.x) < 0.005 && Math.abs(v.y - e.y) <= 1.5));
            expect(onWall, `${seed} raccord ${e.x},${e.y}`).toBe(true);
          }
        }
      }
    }
  }
  expect(mouths).toBeGreaterThan(5);
});

test('limites de zone : un trait par paire open, absent sans connexion open', () => {
  const level = levelOf('rc-a', { roomShapes: 'cavern', roomCount: 20 });
  const pairs = new Set(level.connections.filter((c) => c.via.kind === 'open').map((c) => `${Math.min(c.a, c.b)}-${Math.max(c.a, c.b)}`));
  expect(pairs.size).toBeGreaterThan(3);
  for (const style of STYLE_IDS) {
    const svg = renderLevel(level, 'rc-a', normalizeRender({ style }));
    const found = [...svg.matchAll(/class="zone-bound" data-zones="(\d+-\d+)"/g)].map((m) => m[1]);
    expect(new Set(found)).toEqual(pairs);
    expect(found).toHaveLength(pairs.size);
    // plus léger que la grille : trait de 0,04, atténué, sous les murs
    expect(svg).toMatch(/class="zone-bounds" clip-path="url\(#zone-clip\)"[^>]*stroke-opacity="0.6" stroke-width="0.04"/);
    expect(svg.indexOf('class="zone-bounds"')).toBeLessThan(svg.indexOf('class="walls"'));
  }
  const noOpen = { ...level, connections: level.connections.filter((c) => c.via.kind !== 'open') };
  expect(zoneBoundariesSvg(noOpen, buildGeometry(noOpen), '#444')).toBe('');
  const rect = levelOf('rc-a', { roomCount: 12 });
  expect(renderLevel(rect, 'rc-a', normalizeRender({}))).not.toContain('zone-bound');
});

test('limites de zone marquées (zb=1) : traits plus épais et plus foncés, toujours plus légers que les murs ; rien d’autre ne change', () => {
  const level = levelOf('rc-a', { roomShapes: 'cavern', roomCount: 20 });
  for (const style of STYLE_IDS) {
    const discreet = renderLevel(level, 'rc-a', normalizeRender({ style }));
    const marked = renderLevel(level, 'rc-a', normalizeRender({ style, zoneBounds: 'marked' }));
    expect(marked).toMatch(/class="zone-bounds zone-bounds-marked" clip-path="url\(#zone-clip\)"[^>]*stroke-opacity="0.55" stroke-width="0.08" stroke-dasharray="0.3 0.16"/);
    const strip = (svg: string) => svg.replace(/<g class="zone-bounds[^"]*"[^>]*>/, '');
    expect(strip(marked)).toBe(strip(discreet));
    expect(renderLevel(level, 'rc-a', normalizeRender({ style, zoneBounds: 'marked' }))).toBe(marked);
  }
  // sans connexion open (Rectangulaires) : option sans effet
  const rect = levelOf('rc-a', { roomCount: 12 });
  expect(renderLevel(rect, 'rc-a', normalizeRender({ zoneBounds: 'marked' }))).toBe(renderLevel(rect, 'rc-a', normalizeRender({})));
});

test('page de zone : cadrage sur la zone, limite présente, numéro de la seule zone', () => {
  const level = levelOf('rc-a', { roomShapes: 'cavern', roomCount: 20 });
  const open = level.connections.find((c) => c.via.kind === 'open')!;
  const zone = level.rooms.find((r) => r.id === open.a)!;
  const other = level.rooms.find((r) => r.id === open.b)!;
  const filter = roomFloorFilter(level, zone.id);
  const zoneCells = shapeCells(zone.shape);
  for (const p of zoneCells) expect(filter.has(pointKey(p))).toBe(true);
  // le sol continue au-delà de la limite (≤ 2 cases dans la zone voisine), pas plus
  const otherIn = shapeCells(other.shape).filter((p) => filter.has(pointKey(p)));
  expect(otherIn.length).toBeGreaterThan(0);
  for (const p of otherIn) {
    const d = Math.min(...zoneCells.map((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y)));
    expect(d).toBeLessThanOrEqual(2);
  }
  const page = roomPages(level, 'a4', 5, true).find((p) => p.label === t('page.room', { n: zone.id }))!;
  expect(page).toBeDefined();
  const b = zone.shape.rect;
  expect(page.view.x).toBeLessThanOrEqual(b.x);
  expect(page.view.y).toBeLessThanOrEqual(b.y);
  expect(page.view.x + page.view.w).toBeGreaterThanOrEqual(b.x + b.w);
  expect(page.view.y + page.view.h).toBeGreaterThanOrEqual(b.y + b.h);
  const svg = renderLevel(level, 'rc-a', normalizeRender({ style: 'plain' }), { view: page.view, floorFilter: page.floorFilter! });
  expect(svg).toContain(`data-zones="${Math.min(zone.id, other.id)}-${Math.max(zone.id, other.id)}"`);
  const labels = [...svg.matchAll(/<text [^>]*>(\d+)<\/text>/g)].map((m) => Number(m[1]));
  expect(labels).toContain(zone.id);
  expect(labels).not.toContain(other.id);
  expect(filter.has(pointKey(shapeLabelCell(zone.shape)))).toBe(true);
});

test('modes rect/varied : rendu identique (empreintes regression)', () => {
  // Empreintes relevées sur le code d'avant la tâche (85729c8) : formes variées (rondes, grandes) et rect, pages masquées.
  const out: string[] = [];
  const cases = [
    ['formes', { roomShapes: 'varied', roomCount: 20, roundRooms: 2 }],
    ['grandes', { roomShapes: 'varied', roomCount: 16, bigRooms: 2, bigRoomSize: 'xlarge' }],
    ['rect', { roomShapes: 'rect', roomCount: 16, bigRooms: 1 }],
  ] as const;
  for (const [seed, o] of cases) {
    const lv = levelOf(seed, o);
    for (const style of STYLE_IDS) out.push(`${seed} ${style} ${fp(renderLevel(lv, seed, normalizeRender({ style, grid: 'square' })))}`);
    const pg = roomPages(lv, 'a4', 10, true)[2]!;
    out.push(`${seed} page ${fp(renderLevel(lv, seed, normalizeRender({ style: 'ink-woven' }), { view: pg.view, floorFilter: pg.floorFilter! }))}`);
  }
  expect(out).toEqual([
    'formes ink-woven 71a44e3d88d46d4a2f4bb4d062cd91d7',
    'formes ink-chaotic 036cfd3df1ff037279db1484ee501755',
    'formes plain a644f443874be70a6952213cfb7fe525',
    'formes blueprint 910d786f39d429fd8141540eb86f7d07',
    'formes page a248007a555f6675f4506e15bfe3e64e',
    'grandes ink-woven 7b8dbeb79b4730ce7c919d3f45b05e70',
    'grandes ink-chaotic 4142180f598fb94bb8d5519b69c35591',
    'grandes plain 18af15b59593fc02fea9782ff922a1f4',
    'grandes blueprint 639a6c2803982ba52f904dc7566ed35f',
    'grandes page 1b232b1e7bbfc79e1e7e7ed23c213890',
    'rect ink-woven 6e653e25fdfc168cb46a2bf9dce30f20',
    'rect ink-chaotic 7df8cc006b41948a2fbdb9d917df2cde',
    'rect plain a5719f214959b53ec42d94a7f01ba8f0',
    'rect blueprint 2b4e9c2aea949fc6c7688df9050535a6',
    'rect page 73acdd12c9a7284388a366363d10127b',
  ]);
});

test('performance : Caverne rooms=46, renderLevel < 300 ms en Node', () => {
  const level = levelOf('perf', { roomShapes: 'cavern', roomCount: 46 });
  renderLevel(level, 'perf', normalizeRender({})); // échauffement
  let best = Infinity;
  for (const style of STYLE_IDS) {
    const t0 = performance.now();
    renderLevel(level, 'perf', normalizeRender({ style }));
    best = Math.min(best, performance.now() - t0);
    expect(performance.now() - t0).toBeLessThan(300);
  }
  expect(best).toBeLessThan(300);
});

/** Premier niveau Grottes (graines passage0…) qui a un emplacement de boyau de largeur 2. */
function wideSlotLevel(): { level: Level; seed: string; door: Door } {
  for (let i = 0; i < 50; i++) {
    const seed = `passage${i}`;
    const level = levelOf(seed, { roomShapes: 'caves', roomCount: 14 });
    const door = level.doors.find((d) => d.passage && !d.outside && d.passage.width === 2);
    if (door) return { level, seed, door };
  }
  throw new Error('aucun emplacement de largeur 2');
}
const withKind = (level: Level, id: number, kind: DoorKind): Level =>
  ({ ...level, doors: level.doors.map((d) => (d.id === id ? { ...d, kind } : d)) });

/** Abscisses (le long de la ligne de porte) où les murs coupent la droite médiane d'une rangée de l'emplacement. */
function wallCrossings(g: RenderGeometry, d: Door, row: number): number[] {
  const h = d.orientation === 'h';
  const along = (p: Point) => (h ? p.x : p.y), across = (p: Point) => (h ? p.y : p.x);
  const line = across(d.at) + row + 0.5;
  const lo = along(d.at) - 0.5, hi = along(d.at) + d.passage!.width + 0.5;
  const out: number[] = [];
  for (const lp of g.contours) {
    for (let i = 0; i < lp.length; i++) {
      const a = lp[i]!, b = lp[(i + 1) % lp.length]!;
      if ((across(a) - line) * (across(b) - line) >= 0) continue;
      const t = (line - across(a)) / (across(b) - across(a));
      const x = along(a) + t * (along(b) - along(a));
      if (x > lo && x < hi) out.push(Math.round(x * 100) / 100);
    }
  }
  return out.sort((u, v) => u - v);
}

/** Nombres du premier groupe `<g class="<cls>" transform="translate(x y)…">` : translation et abscisses locales du tracé. */
function groupAt(svg: string, cls: string, at: Point): string | null {
  const re = new RegExp(`<g class="${cls}"[^>]* transform="translate\\(${at.x} ${at.y}\\)[^"]*"[^>]*>`);
  const m = re.exec(svg);
  if (!m) return null;
  const end = svg.indexOf('</g>', m.index);
  return svg.slice(m.index, end);
}
function plankXs(group: string): number[] {
  const xs: number[] = [];
  for (const m of group.matchAll(/ d="([^"]*)"/g)) {
    const nums = m[1]!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    for (let i = 0; i < nums.length; i += 2) xs.push(nums[i]!);
  }
  return xs;
}

test('passage largeur 2 : porte + barricade couvrent exactement les 2 cases ; les deux bords touchent le contour', () => {
  const { level, seed, door } = wideSlotLevel();
  const ax = door.orientation === 'h' ? { x: 1, y: 0 } : { x: 0, y: 1 };
  const g = buildGeometry(withKind(level, door.id, 'locked'));
  const start = door.orientation === 'h' ? door.at.x : door.at.y;
  // jambages : les murs coupent la rangée de l'emplacement exactement aux deux bords du passage
  expect(wallCrossings(g, door, 0)).toEqual([start, start + 2]);
  for (const style of STYLE_IDS) {
    const wall = { ink: 0.3, plain: 0.15 }[style.startsWith('ink') ? 'ink' : 'plain'];
    const svg = renderLevel(withKind(level, door.id, 'locked'), seed, normalizeRender({ style }));
    // porte sur la première case, barricade sur la seconde
    expect(svg).toMatch(new RegExp(`<g class="door door-locked" transform="translate\\(${door.at.x} ${door.at.y}\\)"`));
    const bar = groupAt(svg, 'barricade', { x: door.at.x + ax.x, y: door.at.y + ax.y });
    expect(bar, style).not.toBeNull();
    // planches d'une paroi à l'autre : bouts cachés sous le montant de la porte et sous le mur d'en face
    const xs = plankXs(bar!);
    expect(Math.min(...xs)).toBeLessThan(0);
    expect(Math.min(...xs)).toBeGreaterThan(-wall / 2);
    expect(Math.max(...xs)).toBeGreaterThan(1);
    expect(Math.max(...xs)).toBeLessThan(1 + wall / 2);
    // barricade sous les murs (ses bouts y disparaissent), porte par-dessus
    expect(svg.indexOf('class="barricade"')).toBeLessThan(svg.indexOf('class="walls"'));
  }
});

test('jambages : autour d’une porte de passage de grotte, les sommets du contour sont sur les bords de case', () => {
  let checked = 0;
  for (const seed of ['passage0', 'passage1', 'passage2']) {
    for (const mode of ['caves', 'cavern'] as const) {
      // toutes les portes de passage posées (normales) : chacune a ses jambages droits
      const base = levelOf(seed, { roomShapes: mode, roomCount: 14 });
      const level: Level = { ...base, doors: base.doors.map((d) => (d.passage ? { ...d, kind: 'normal' as const } : d)) };
      const g = buildGeometry(level);
      for (const d of level.doors) {
        if (!d.passage || !g.organic.has(pointKey(d.at))) continue;
        const start = d.orientation === 'h' ? d.at.x : d.at.y;
        // rangée de la porte : exactement les deux parois du passage
        expect(wallCrossings(g, d, 0), `${seed} ${mode} ${d.id}`).toEqual([start, start + d.passage.width]);
        // rangées voisines (jambages sur une case de part et d'autre) : murs sur des bords de case, à la
        // simplification du tracé près (un sommet de début de jambage peut être fondu, écart ≤ 0,03)
        for (const row of [-1, 1]) {
          for (const x of wallCrossings(g, d, row)) expect(Math.abs(x - Math.round(x)), `${seed} ${mode} ${d.id} rangée ${row}`).toBeLessThanOrEqual(0.03);
        }
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(10);
});

test('emplacement vide : contour lissé inchangé (aucun jambage) ; porte posée : jambages droits', () => {
  for (const seed of ['passage0', 'passage1', 'passage2']) {
    for (const mode of ['caves', 'cavern'] as const) {
      const level = levelOf(seed, { roomShapes: mode, roomCount: 14 });
      // sans les emplacements vides (porte extérieure gardée, vide elle aussi) : même contour
      const bare: Level = { ...level, doors: level.doors.filter((d) => !d.passage || d.outside) };
      expect(level.doors.filter((d) => d.passage).every((d) => d.kind === 'none')).toBe(true);
      const g = buildGeometry(level);
      expect(g.contours).toEqual(buildGeometry(bare).contours);
      // une porte posée sur un emplacement de boyau : le contour change, et la rangée de la porte est coupée aux parois
      const slot = level.doors.find((d) => d.passage && !d.outside && g.organic.has(pointKey(d.at)))!;
      const start = slot.orientation === 'h' ? slot.at.x : slot.at.y;
      const posed = buildGeometry(withKind(level, slot.id, 'normal'));
      expect(posed.contours).not.toEqual(g.contours);
      expect(wallCrossings(posed, slot, 0)).toEqual([start, start + slot.passage!.width]);
    }
  }
});

/** Toutes les portes de passage (porte extérieure comprise) posées avec le type `kind`. */
const allPassages = (level: Level, kind: DoorKind): Level =>
  ({ ...level, doors: level.doors.map((d) => (d.passage ? { ...d, kind } : d)) });
const cellsOf = (d: Door): Point[] => Array.from({ length: d.passage?.width ?? 1 }, (_, k) =>
  (d.orientation === 'h' ? { x: d.at.x + k, y: d.at.y } : { x: d.at.x, y: d.at.y + k }));

test('page de salle masquée : emplacement de largeur 2 coupé par le masque (pg-0, porte 11, salle 7) entièrement dessiné et fermé', () => {
  const level = withKind(levelOf('pg-0', { roomShapes: 'caves', roomCount: 12 }), 11, 'locked');
  const door = level.doors.find((d) => d.id === 11)!;
  expect(door.passage).toEqual({ width: 2 });
  const filter = roomFloorFilter(level, 7);
  // le masque garde le passage entier (ses deux cases), pas seulement la case de la porte
  for (const c of cellsOf(door)) expect(filter.has(pointKey(c)), pointKey(c)).toBe(true);
  const g = buildGeometry(level, filter);
  const start = door.orientation === 'h' ? door.at.x : door.at.y;
  expect(wallCrossings(g, door, 0)).toEqual([start, start + 2]);
  const page = roomPages(level, 'a4', 5, true).find((p) => p.label === t('page.room', { n: 7 }))!;
  const svg = renderLevel(level, 'pg-0', normalizeRender({ style: 'plain' }), { view: page.view, floorFilter: page.floorFilter! });
  expect(svg).toContain(`<g class="door door-locked" transform="translate(${door.at.x} ${door.at.y})"`);
  const ax = door.orientation === 'h' ? { x: 1, y: 0 } : { x: 0, y: 1 };
  expect(groupAt(svg, 'barricade', { x: door.at.x + ax.x, y: door.at.y + ax.y })).not.toBeNull();
  // filtre qui coupe le passage (une seule de ses cases) : ni porte, ni planches, ni jambages (règle unique)
  for (const keep of [0, 1]) {
    const cut = new Set(filter);
    cut.delete(pointKey(cellsOf(door)[1 - keep]!));
    const s = renderLevel(level, 'pg-0', normalizeRender({ style: 'plain' }), { floorFilter: cut });
    expect(s).not.toMatch(new RegExp(`<g class="door[^"]*" transform="translate\\(${door.at.x} ${door.at.y}\\)"`));
    expect(s).not.toContain('class="barricade"');
  }
});

test('pages masquées : toute porte ou barricade de passage dessinée touche le contour des deux côtés ; un passage partiellement hors page n’est pas dessiné', () => {
  let drawn = 0;
  for (const seed of ['pg-0', 'pg-1', 'pg-2', 'pg-3']) {
    for (const mode of ['caves', 'cavern', 'mixed'] as const) {
      const base = levelOf(seed, { roomShapes: mode, roomCount: 12 });
      for (const kind of ['locked', 'barricade'] as const) {
        const level = allPassages(base, kind);
        for (const room of level.rooms) {
          const filter = roomFloorFilter(level, room.id);
          const g = buildGeometry(level, filter);
          const svg = renderLevel(level, seed, normalizeRender({ style: 'plain' }), { floorFilter: filter });
          for (const d of level.doors) {
            if (!d.passage) continue;
            const cells = cellsOf(d);
            const whole = cells.every((c) => filter.has(pointKey(c)));
            const doorG = new RegExp(`<g class="door[^"]*" transform="translate\\(${d.at.x} ${d.at.y}\\)"`).test(svg);
            const bar = groupAt(svg, 'barricade', kind === 'barricade' ? d.at : cells[1] ?? { x: NaN, y: NaN });
            if (!whole) {
              // rien de ce passage : ni porte, ni planches
              expect(bar, `${seed} ${mode} salle ${room.id} porte ${d.id}`).toBeNull();
              expect(doorG, `${seed} ${mode} salle ${room.id} porte ${d.id}`).toBe(false);
              continue;
            }
            // locked : la porte (et ses planches au-delà de la première case) ; barricade : les planches
            expect(kind === 'locked' ? doorG : bar !== null, `${seed} ${mode} salle ${room.id} porte ${d.id}`).toBe(true);
            if (!g.organic.has(pointKey(d.at))) continue; // couloir taillé : murs droits de 3a
            const start = d.orientation === 'h' ? d.at.x : d.at.y;
            expect(wallCrossings(g, d, 0), `${seed} ${mode} salle ${room.id} porte ${d.id}`).toEqual([start, start + d.passage.width]);
            drawn++;
          }
        }
      }
    }
  }
  expect(drawn).toBeGreaterThan(100);
});
