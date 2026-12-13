import { describe, expect, test } from 'vitest';
import { rectCells, type Rect } from '../src/core/geometry';
import type { GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { NO_RETOUCHES } from '../src/core/retouches';
import { hashString } from '../src/core/rng';
import { assignFunctions } from '../src/decor/assign';
import type { ThemeId } from '../src/decor/ids';
import { functionMenu, roomNames } from '../src/decor/names';
import { placeDecor } from '../src/decor/place';
import { rubbleProps } from '../src/decor/states';
import { getTheme } from '../src/decor/themes';
import { waterCells } from '../src/decor/water';
import { chooseLair, webZones } from '../src/decor/webs';
import { legendLines } from '../src/export/legend';
import { roomPages } from '../src/export/pages';
import { generate } from '../src/gen/generate';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, STYLE_IDS } from '../src/render/options';
import { renderLevel } from '../src/render/svg';

const fp = (s: string): string => hashString(s).map((n) => n.toString(16).padStart(8, '0')).join('');

const symLevel = (seed: string, extra: Partial<GenerationParams> = {}): Level =>
  generate(normalizeParams({ seed, symmetric: true, roomCount: 18, loopRate: 0.2, ...extra })).levels[0]!;

/** Premier plan symétrique (seeds `prefix-0`, `prefix-1`…) qui vérifie `ok`. */
function findLevel(prefix: string, extra: Partial<GenerationParams>, ok: (lv: Level) => boolean): { seed: string; level: Level } {
  for (let i = 0; i < 200; i++) {
    const seed = `${prefix}-${i}`;
    const level = symLevel(seed, extra);
    if (ok(level)) return { seed, level };
  }
  throw new Error(`aucun plan pour ${prefix}`);
}

const has = (kind: string) => (lv: Level) => (lv.features ?? []).some((f) => f.kind === kind);
const stair = findLevel('feat-stair', {}, has('stairwell'));
const solid = findLevel('feat-solid', { footprint: 'cross' }, has('solid'));
const court = findLevel('feat-court', { footprint: 'u', roomCount: 20 }, has('void'));

// Gel du rendu des plans non symétriques (calculé à la base 1449c4c, avant le dessin des vides et le décor des
// galeries) : thème, état, aperçu interactif, dans les 4 styles. Rendus à thème Château et Temple mis à jour avec la
// règle `wall-row` (§6 bis) : relevé des objets, seules les casernes et les cellules de moines changent (thème
// Aucun et égouts inchangés).
test('plans non symétriques : SVG inchangé (empreintes figées à 1449c4c)', () => {
  const out: string[] = [];
  for (const [seed, extra] of [['sym-svg-a', { roomCount: 14 }], ['sym-svg-v', { roomCount: 18, roomShapes: 'varied', bigRooms: 1 }]] as const) {
    const lv = generate(normalizeParams({ seed, ...extra })).levels[0]!;
    expect(lv.features).toBeUndefined();
    for (const [style, theme, state] of [['ink-woven', 'castle', 'ruined'], ['ink-chaotic', 'temple', 'webs'], ['plain', 'sewer', 'classic'], ['blueprint', 'none', 'ruined']] as const) {
      out.push(`${seed}/${style}/${theme}/${state} ${fp(renderLevel(lv, seed, normalizeRender({ style, theme, state }), { interactive: true }))}`);
    }
  }
  expect(out).toEqual([
    'sym-svg-a/ink-woven/castle/ruined 2590401f656a72a5fe5b46c7d3e56bbd',
    'sym-svg-a/ink-chaotic/temple/webs 186af7f4a56216ba3e431ffe376ea1ce',
    'sym-svg-a/plain/sewer/classic b39af82ea59899533fbedf3a6febb57b',
    'sym-svg-a/blueprint/none/ruined 6ab7486b3432cad53bf79bf951b4b1c0',
    'sym-svg-v/ink-woven/castle/ruined e5796a14cca5d149a216562dab731b2c',
    'sym-svg-v/ink-chaotic/temple/webs 88ca261fee3cf32ff267d2f70bd7a3c6',
    'sym-svg-v/plain/sewer/classic 60a2d67f184551381e972c4945c32057',
    'sym-svg-v/blueprint/none/ruined fd3826159c6a6fa1396c65d325c2c168',
  ]);
});

describe('vides dessinés (spec §5.4, §6)', () => {
  const within = (r: Rect, fr: Rect) => r.x >= fr.x && r.y >= fr.y && r.x + r.w <= fr.x + fr.w && r.y + r.h <= fr.y + fr.h;

  test.each(STYLE_IDS)('%s : une cage ou un massif dessiné par feature, dans le cadre, 2 décimales au plus', (style) => {
    for (const { seed, level } of [stair, solid, court]) {
      const svg = renderLevel(level, seed, normalizeRender({ style }));
      const fr = buildGeometry(level).frame;
      const feats = level.features ?? [];
      for (const kind of ['stairwell', 'solid'] as const) {
        const want = feats.filter((f) => f.kind === kind);
        const drawn = [...svg.matchAll(new RegExp(`<g class="feature ${kind}" data-rect="([-\\d]+) ([-\\d]+) (\\d+) (\\d+)"`, 'g'))]
          .map((m) => ({ x: +m[1]!, y: +m[2]!, w: +m[3]!, h: +m[4]! }));
        expect(drawn, `${seed} ${kind}`).toEqual(want.map((f) => f.rect));
        for (const r of drawn) expect(within(r, fr)).toBe(true);
      }
      // un vide sans explication ne dessine rien
      expect(svg).not.toContain('feature void');
      // nombres des vides dessinés (les hachures encrées ont déjà leur 0.085 de trait)
      for (const m of svg.matchAll(/<g class="feature [^"]*".*?<\/g><\/g>|<g class="feature solid".*?<\/g>/g)) expect(m[0]).not.toMatch(/\d\.\d{3,}/);
      // après le sol, avant les murs
      if (feats.some((f) => f.kind !== 'void')) {
        expect(svg.indexOf('class="feature')).toBeGreaterThan(svg.indexOf('class="floor"'));
        expect(svg.indexOf('class="feature')).toBeLessThan(svg.indexOf('class="walls"'));
      }
    }
  });

  test('cage : marches et flèche ; massif : bloc d\'encre, trait clair hachuré en Plan bleu', () => {
    const ink = renderLevel(stair.level, stair.seed, normalizeRender({ style: 'ink-woven' }));
    expect(ink).toMatch(/class="feature stairwell"[^>]*>.*class="steps".*class="arrow"/);
    const blocks = renderLevel(solid.level, solid.seed, normalizeRender({ style: 'plain' }));
    expect(blocks).toMatch(/class="feature solid"[^>]*><rect [^>]*fill="#000000"/);
    const blue = renderLevel(solid.level, solid.seed, normalizeRender({ style: 'blueprint' }));
    expect(blue).toMatch(/class="feature solid"[^>]*><rect [^>]*fill="none" stroke="#9db9e0"/);
    expect(blue).toMatch(/class="feature solid"[^>]*><rect [^>]*\/><path [^>]*stroke="#9db9e0"/);
  });

  test('vides sans explication et cour : roche pleine (distance 1 au sol partout, leur mur compris)', () => {
    for (const { level } of [stair, solid, court]) {
      const geom = buildGeometry(level);
      const b = level.bounds;
      for (const f of level.features ?? []) {
        for (const c of rectCells(f.rect)) expect(geom.dist(c.x, c.y), `${f.kind} ${c.x},${c.y}`).toBe(1);
        // mur d'une case autour du vide, dans le cadre du bâtiment : roche (ou sol d'une porte, jamais dans un vide)
        for (const c of rectCells({ x: f.rect.x - 1, y: f.rect.y - 1, w: f.rect.w + 2, h: f.rect.h + 2 })) {
          if (c.x < b.x || c.y < b.y || c.x >= b.x + b.w || c.y >= b.y + b.h) continue;
          expect(geom.dist(c.x, c.y), `mur ${f.kind} ${c.x},${c.y}`).toBeLessThanOrEqual(1);
        }
        // hors du cadre du bâtiment, rien n'est forcé : la roche s'estompe
        for (const c of rectCells({ x: f.rect.x - 1, y: f.rect.y - 1, w: f.rect.w + 2, h: f.rect.h + 2 })) {
          if (c.x >= b.x && c.y >= b.y && c.x < b.x + b.w && c.y < b.y + b.h) continue;
          expect(geom.dist(c.x, c.y), `dehors ${f.kind} ${c.x},${c.y}`).toBeGreaterThanOrEqual(2);
        }
      }
    }
    expect((court.level.features ?? []).filter((f) => f.kind === 'void').length).toBeGreaterThanOrEqual(2);
  });
});

describe('galeries : décor et noms (spec §6)', () => {
  const themes: ThemeId[] = ['castle', 'temple', 'sewer', 'dwarf'];
  const levels = ['rect', 't', 'cross', 'u'].map((footprint, i) => ({ seed: `gal-${i}`, level: symLevel(`gal-${i}`, { footprint: footprint as GenerationParams['footprint'], roomCount: 12 + 6 * i }) }));
  const galleries = (lv: Level) => lv.rooms.filter((r) => r.gallery).map((r) => r.id);

  test('aucune fonction ni décor de recette ; pas de menu ; la grande salle attire G et F', () => {
    for (const { seed, level } of levels) {
      const gal = galleries(level);
      expect(gal.length).toBeGreaterThan(0);
      for (const id of themes) {
        const theme = getTheme(id);
        const fns = assignFunctions(level, theme, seed);
        expect(fns.size, `${seed} ${id}`).toBe(level.rooms.length - gal.length);
        for (const g of gal) expect(fns.has(g)).toBe(false);
        // une retouche sur une galerie est ignorée
        expect(assignFunctions(level, theme, seed, new Map([[gal[0]!, theme.functions[0]!.id]])).has(gal[0]!)).toBe(false);
        const water = waterCells(level, theme, fns, seed);
        const props = placeDecor(level, theme, fns, [], water, seed);
        for (const p of props) expect(gal, `${seed} ${id} ${p.prop}`).not.toContain(p.roomId);
        for (const g of gal) expect(functionMenu(level, theme, seed, NO_RETOUCHES, g)).toBeNull();
        const hall = level.rooms.find((r) => r.big)!;
        const place = theme.functions.find((f) => f.id === fns.get(hall.id))!.place;
        expect(place.includes('G') || place.includes('F'), `${seed} ${id}`).toBe(true);
      }
    }
  });

  test('égouts : les galeries sont inondées comme des couloirs', () => {
    const { seed, level } = levels[0]!;
    const theme = getTheme('sewer');
    const water = waterCells(level, theme, assignFunctions(level, theme, seed), seed);
    for (const r of level.rooms.filter((x) => x.gallery)) for (const c of rectCells(r.shape.rect)) expect(water.has(`${c.x},${c.y}`)).toBe(true);
  });

  test('nommées « Galerie » : noms, légende, titres de pages, info-bulle ; pas de zone de menu', () => {
    for (const { seed, level } of levels) {
      const gal = galleries(level);
      for (const theme of ['none', 'castle'] as const) {
        const names = roomNames(level, seed, theme, NO_RETOUCHES);
        for (const g of gal) expect(names.get(g)).toBe('Galerie');
        const pages = roomPages(level, 'a4', 10, false, names);
        for (const g of gal) expect(pages.some((p) => p.label.startsWith(`Salle ${g} — Galerie`))).toBe(true);
        const svg = renderLevel(level, seed, normalizeRender({ style: 'plain', theme }), { interactive: true });
        for (const g of gal) {
          expect(svg).not.toContain(`data-label-room="${g}"`);
          expect(svg).toMatch(new RegExp(`data-room="${g}"[^>]*><title>${g}\\. Galerie — `));
        }
        if (theme === 'castle') {
          const lines = legendLines(level, names);
          for (const g of gal) expect(lines).toContain(`${g}. Galerie`);
          for (const r of level.rooms.filter((x) => !x.gallery)) expect(svg).toContain(`data-label-room="${r.id}"`);
        }
      }
    }
  });

  test('états : gravats et toiles dans les galeries ; jamais de repaire dans une galerie', () => {
    let rubble = 0, webs = 0;
    for (const { seed, level } of levels) {
      const gal = galleries(level);
      rubble += rubbleProps(level, new Set(), seed).filter((p) => gal.includes(p.roomId)).length;
      for (let k = 0; k < 6; k++) webs += webZones(level, `${seed}-${k}`).rooms.filter((id) => gal.includes(id)).length;
      expect(gal).not.toContain(chooseLair(level)!.id);
    }
    expect(rubble).toBeGreaterThan(0);
    expect(webs).toBeGreaterThan(0);
    // un niveau de seules galeries garde un repaire
    const only = { ...levels[0]!.level, rooms: levels[0]!.level.rooms.filter((r) => r.gallery) };
    expect(chooseLair(only)?.gallery).toBe(true);
  });
});
