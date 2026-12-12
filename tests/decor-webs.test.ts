import { describe, expect, test } from 'vitest';
import { pointKey, type Rect } from '../src/core/geometry';
import type { GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeCells } from '../src/core/shapes';
import { THEME_IDS } from '../src/decor/ids';
import { labelCells } from '../src/decor/label';
import { chooseLair, filterWebs, strandAt, strandInside, webLayout, webZones } from '../src/decor/webs';
import { roomFloorFilter, roomPages } from '../src/export/pages';
import { generate } from '../src/gen/generate';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, STYLE_IDS } from '../src/render/options';
import { decorLayout } from '../src/render/parts/decor';
import { renderLevel } from '../src/render/svg';
import { levelOf } from './helpers';

const SHAPES: readonly GenerationParams['roomShapes'][] = ['rect', 'varied', 'caves', 'cavern', 'mixed'];

/** Niveau de salles rectangulaires de profondeurs données, sans liaison. */
function roomsOf(rects: Rect[], depths: number[]): Level {
  const level = levelOf(rects, [], []);
  level.rooms.forEach((r, i) => { r.depth = depths[i]!; });
  return level;
}

const plans = new Map<number, { level: Level; seed: string; partial: Set<string> }>();
/** Plan de test n° `i` (mis en cache : la génération domine la durée des tests). */
function planOf(i: number) {
  const known = plans.get(i);
  if (known) return known;
  const params = normalizeParams({ seed: `w${i}`, roomCount: 4 + (i % 30), roomShapes: SHAPES[i % SHAPES.length]! });
  const level = generate(params).levels[0]!;
  const plan = { level, seed: params.seed, partial: new Set(buildGeometry(level).partialCells.map(pointKey)) };
  plans.set(i, plan);
  return plan;
}

describe('repaire', () => {
  test('la plus profonde des salles dont le petit côté fait au moins 6 cases', () => {
    const level = roomsOf([
      { x: 0, y: 0, w: 6, h: 6 }, // profondeur 2
      { x: 10, y: 0, w: 5, h: 12 }, // trop étroite, plus profonde
      { x: 20, y: 0, w: 8, h: 6 }, // profondeur 3
    ], [2, 9, 3]);
    expect(chooseLair(level)!.id).toBe(2);
  });

  test('égalité de profondeur : le plus petit id', () => {
    const level = roomsOf([{ x: 0, y: 0, w: 4, h: 4 }, { x: 10, y: 0, w: 7, h: 6 }, { x: 20, y: 0, w: 6, h: 9 }], [5, 3, 3]);
    expect(chooseLair(level)!.id).toBe(1);
  });

  test('aucune salle assez large : la plus grande en aire, puis le plus petit id', () => {
    expect(chooseLair(roomsOf([{ x: 0, y: 0, w: 3, h: 3 }, { x: 10, y: 0, w: 5, h: 9 }, { x: 20, y: 0, w: 4, h: 5 }], [9, 1, 4]))!.id).toBe(1);
    expect(chooseLair(roomsOf([{ x: 0, y: 0, w: 3, h: 3 }, { x: 10, y: 0, w: 4, h: 5 }, { x: 20, y: 0, w: 5, h: 4 }], [0, 1, 2]))!.id).toBe(1);
  });

  test('niveau sans salle : pas de repaire', () => {
    const empty = roomsOf([], []);
    expect(chooseLair(empty)).toBeNull();
    expect(webLayout(empty, 's', new Set())).toEqual({ lair: null, sheets: [] });
  });
});

describe('zones envahies', () => {
  test('les salles reliées au repaire et les couloirs qui y mènent sont toujours envahis', () => {
    for (let i = 0; i < 60; i++) {
      const { level, seed } = planOf(i);
      const z = webZones(level, seed);
      expect(z.lair).toBe(chooseLair(level)!.id);
      expect(z.rooms).not.toContain(z.lair);
      const silky = new Set(z.rooms);
      for (const c of level.connections) {
        if (c.a !== z.lair && c.b !== z.lair) continue;
        expect(silky.has(c.a === z.lair ? c.b : c.a), `w${i} : liaison ${c.id}`).toBe(true);
        if ('corridor' in c.via) expect(z.corridors, `w${i} : couloir ${c.via.corridor}`).toContain(c.via.corridor);
      }
      // couloir entre deux salles envahies : toujours ; entre deux salles épargnées : jamais
      for (const c of level.connections) {
        if (!('corridor' in c.via)) continue;
        const ends = [c.a, c.b].filter((e) => silky.has(e) || e === z.lair).length;
        if (ends === 2) expect(z.corridors).toContain(c.via.corridor);
        const others = level.connections.filter((o) => 'corridor' in o.via && o.via.corridor === (c.via as { corridor: number }).corridor);
        if (others.every((o) => !silky.has(o.a) && !silky.has(o.b) && o.a !== z.lair && o.b !== z.lair)) {
          expect(z.corridors).not.toContain(c.via.corridor);
        }
      }
    }
  }, 30_000);

  test('environ une salle sur quatre envahie loin du repaire', () => {
    let far = 0, picked = 0;
    for (let i = 0; i < 100; i++) {
      const { level, seed } = planOf(i);
      const z = webZones(level, seed);
      const linked = new Set(level.connections.flatMap((c) => (c.a === z.lair ? [c.b] : c.b === z.lair ? [c.a] : [])));
      for (const r of level.rooms) {
        if (r.id === z.lair || linked.has(r.id)) continue;
        far++;
        if (z.rooms.includes(r.id)) picked++;
      }
    }
    expect(picked / far).toBeGreaterThan(0.18);
    expect(picked / far).toBeLessThan(0.32);
  }, 30_000);

  test('changer de thème ne change pas les toiles', () => {
    const { level, seed } = planOf(7);
    const geom = buildGeometry(level);
    const of = (theme: (typeof THEME_IDS)[number] | 'none') =>
      decorLayout(level, normalizeRender({ theme, state: 'webs' }), seed, { pillars: [], functionOverrides: new Map(), geom }).webs;
    const none = of('none');
    expect(none!.sheets.length).toBeGreaterThan(0);
    for (const theme of THEME_IDS) expect(of(theme), theme).toEqual(none);
  });
});

describe('dessin des toiles', () => {
  test('toutes formes : nappes sur des cases entières de leur zone, fils dans la zone, cocons hors du cartouche', () => {
    let lairCocoons = 0, sheets = 0;
    for (let i = 0; i < 100; i++) {
      const { level, seed, partial } = planOf(i);
      const layout = webLayout(level, seed, partial);
      const lairRoom = level.rooms.find((r) => r.id === layout.lair!.roomId)!;
      for (const s of layout.sheets) {
        sheets++;
        const zone = s.zone === 'room'
          ? shapeCells(level.rooms.find((r) => r.id === s.id)!.shape)
          : level.corridors.find((c) => c.id === s.id)!.cells;
        const zoneKeys = new Set(zone.map(pointKey));
        const Z = new Set(s.cells.map(pointKey));
        for (const k of Z) {
          expect(zoneKeys.has(k), `w${i} ${s.zone} ${s.id} : ${k} hors zone`).toBe(true);
          expect(partial.has(k), `w${i} ${s.zone} ${s.id} : ${k} partielle`).toBe(false);
        }
        expect(s.cells.length).toBe(zone.filter((c) => !partial.has(pointKey(c))).length);
        // le voile et les fils couvrent toute la zone, cases partielles comprises (salles rondes, octogones)
        expect(s.wash.map(pointKey).sort()).toEqual([...zoneKeys].sort());
        const W = new Set(s.wash.map(pointKey));
        for (const t of s.threads) {
          expect(strandInside(t, W), `w${i} fil hors zone`).toBe(true);
          const L = Math.hypot(t[4]! - t[0]!, t[5]! - t[1]!);
          expect(L).toBeGreaterThanOrEqual(1.5);
          expect(L).toBeLessThanOrEqual(5);
        }
        if (s.zone === 'corridor') expect(s.cocoons).toEqual([]);
        else {
          expect(s.cocoons.length).toBeLessThanOrEqual(3);
          const room = level.rooms.find((r) => r.id === s.id)!;
          const label = labelCells(room);
          for (const c of s.cocoons) expect(label.has(`${Math.floor(c.x)},${Math.floor(c.y)}`), `w${i} cocon sur le cartouche`).toBe(false);
          const eligible = s.cells.filter((c) => !label.has(pointKey(c))).length;
          expect(s.cocoons.length, `w${i} salle ${s.id} : cocons`).toBeGreaterThanOrEqual(Math.min(1, eligible));
        }
      }
      const label = labelCells(lairRoom);
      const lair = layout.lair!;
      expect(lair.orb.length).toBeGreaterThan(14 * 9 * 0.8);
      expect(lair.cocoons.length).toBeLessThanOrEqual(5);
      // au moins 3 cocons dès que 3 cases entières, hors du cartouche et du tiers central, le permettent
      const [cx, cy, ex, ey] = lair.orb[0]!;
      const R = Math.hypot(ex! - cx!, ey! - cy!);
      const eligible = shapeCells(lairRoom.shape).filter((c) => !partial.has(pointKey(c)) && !label.has(pointKey(c))
        && Math.hypot(c.x + 0.5 - cx!, c.y + 0.5 - cy!) >= R * 0.6).length;
      expect(lair.cocoons.length, `w${i} : cocons du repaire`).toBeGreaterThanOrEqual(Math.min(3, eligible));
      lairCocoons += lair.cocoons.length;
      const roomKeys = new Set(shapeCells(lairRoom.shape).map(pointKey));
      for (const c of lair.cocoons) {
        const k = `${Math.floor(c.x)},${Math.floor(c.y)}`;
        expect(label.has(k), `w${i} cocon du repaire sur le cartouche`).toBe(false);
        expect(roomKeys.has(k) && !partial.has(k)).toBe(true);
      }
    }
    expect(sheets).toBeGreaterThan(200);
    expect(lairCocoons).toBeGreaterThanOrEqual(100 * 3 * 0.9);
  }, 30_000);

  test('page par salle : aucune toile hors du filtre, et les mêmes toiles que le plan sur ses cases', () => {
    let shown = 0;
    for (const i of [1, 2, 3, 4, 8]) {
      const { level, seed, partial } = planOf(i);
      const full = webLayout(level, seed, partial);
      for (const page of roomPages(level, 'a4', 10, true)) {
        const filter = page.floorFilter;
        if (!filter) continue;
        const geom = buildGeometry(level, filter);
        const part = decorLayout(level, normalizeRender({ state: 'webs' }), seed, { pillars: [], functionOverrides: new Map(), geom, floorFilter: filter }).webs!;
        expect(part).toEqual(filterWebs(full, filter));
        const inside = (x: number, y: number) => filter.has(`${Math.floor(x)},${Math.floor(y)}`);
        for (const s of part.sheets) {
          shown++;
          for (const c of s.cells) expect(filter.has(pointKey(c))).toBe(true);
          for (const t of [...s.threads, ...s.links]) for (let k = 1; k < 8; k++) expect(inside(...strandAt(t, k / 8))).toBe(true);
          for (const w of s.fans) expect(filter.has(pointKey(w.cell))).toBe(true);
          for (const c of s.cocoons) expect(inside(c.x, c.y)).toBe(true);
        }
        if (part.lair) for (const c of part.lair.cells) expect(filter.has(pointKey(c))).toBe(true);
      }
    }
    expect(shown).toBeGreaterThan(0);
  });

  test('le repaire apparaît sur la page de sa salle', () => {
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const { level, seed, partial } = planOf(i);
      const full = webLayout(level, seed, partial);
      const filter = roomFloorFilter(level, full.lair!.roomId);
      const page = decorLayout(level, normalizeRender({ state: 'webs' }), seed,
        { pillars: [], functionOverrides: new Map(), geom: buildGeometry(level, filter), floorFilter: filter }).webs!;
      expect(page.lair, `w${i}`).toEqual(full.lair);
    }
  });

  test('éventails seulement contre la roche : aucun dans un angle qui touche une zone voisine', () => {
    // salle 0 (4×4) collée à la salle 1 (6×6, repaire) par une limite ouverte de caverne : la salle 0 est envahie
    const level = levelOf([{ x: 0, y: 0, w: 4, h: 4 }, { x: 4, y: 0, w: 6, h: 6 }], [], []);
    level.connections.push({ id: 0, a: 0, b: 1, via: { kind: 'open' }, isLoop: false });
    let rockFans = 0;
    for (let k = 0; k < 20; k++) {
      const sheet = webLayout(level, `f${k}`, new Set()).sheets.find((s) => s.zone === 'room' && s.id === 0)!;
      for (const w of sheet.fans) {
        // premier fil d'un éventail : un rayon qui part du coin
        const [x] = w.strands[0]!;
        expect(x, `f${k} : éventail contre la salle voisine`).not.toBe(4);
        rockFans++;
      }
    }
    expect(rockFans).toBeGreaterThan(20);
  });

  test('déterminisme : même graine, même SVG ; Thème = Aucun dessine repaire et nappes', () => {
    for (const shape of SHAPES) {
      const params = normalizeParams({ seed: `d-${shape}`, roomCount: 14, roomShapes: shape });
      const level = generate(params).levels[0]!;
      for (const style of STYLE_IDS) {
        const a = renderLevel(level, params.seed, normalizeRender({ state: 'webs', style }));
        expect(renderLevel(level, params.seed, normalizeRender({ state: 'webs', style }))).toBe(a);
        expect(a).toContain('<g class="webs"');
        expect(a).toContain('webs-lair-clip');
        expect(a).toContain('<ellipse');
        expect(a.split('\n').find((l) => l.includes('class="webs"'))).not.toMatch(/\d\.\d{3}/);
      }
    }
  });

  test('Plan bleu : encre et papier de la palette', () => {
    const { level, seed } = planOf(1);
    const svg = renderLevel(level, seed, normalizeRender({ state: 'webs', style: 'blueprint' }));
    const line = svg.split('\n').find((l) => l.includes('class="webs"'))!;
    expect(line).toContain('stroke="#1b3f7a"');
    expect(line).not.toMatch(/#000000|#1b1b1b/);
  });
});
