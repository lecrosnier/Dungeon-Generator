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
const stair = findLevel('feat-stair', {}, (lv) => lv.rooms.some((r) => r.stairs));
const solid = findLevel('feat-solid', { footprint: 'cross' }, has('solid'));
const court = findLevel('feat-court', { footprint: 'u', roomCount: 20 }, has('void'));

// Gel du rendu des plans non symétriques (calculé à la base 1449c4c, avant le dessin des vides et le décor des
// galeries) : thème, état, aperçu interactif, dans les 4 styles. Rendus à thème Château et Temple mis à jour avec la
// règle `wall-row` (§6 bis) : relevé des objets, seules les casernes et les cellules de moines changent (thème
// Aucun et égouts inchangés). Rendus Château « À l'abandon » mis à jour avec les rangées en désordre (§6 ter) :
// relevé des objets, seules les casernes changent (salle 10 de sym-svg-a ; 2, 13 et 17 de sym-svg-v), et sur 32
// plans × 11 thèmes, seules des salles dont la recette a un élément `wall-row`.
// Rendus à thème mis à jour avec les états (lieux et états, tâche 2) ; ceux sans thème sont inchangés.
// Tous mis à jour avec les ajouts d'état (tâche 3) : fissures, éboulis et variantes cassées à l'abandon (sans thème
// compris), os des salles envahies, torches murales en activité. Égouts en activité mis à jour avec les braseros
// allumés (tâche 4).
// Le Château et le Temple intègrent les accès au mobilier et les réservations pour les cocons.
test('plans non symétriques : rendus de référence', () => {
  const out: string[] = [];
  for (const [seed, extra] of [['sym-svg-a', { roomCount: 14 }], ['sym-svg-v', { roomCount: 18, roomShapes: 'varied', bigRooms: 1 }]] as const) {
    const lv = generate(normalizeParams({ seed, ...extra })).levels[0]!;
    expect(lv.features).toBeUndefined();
    for (const [style, theme, state] of [['ink-woven', 'castle', 'ruined'], ['ink-chaotic', 'temple', 'webs'], ['plain', 'sewer', 'active'], ['blueprint', 'none', 'ruined']] as const) {
      out.push(`${seed}/${style}/${theme}/${state} ${fp(renderLevel(lv, seed, normalizeRender({ style, theme, state }), { interactive: true }))}`);
    }
  }
  expect(out).toEqual([
    'sym-svg-a/ink-woven/castle/ruined fab5d8862ffbe23d3374feef5133811e',
    'sym-svg-a/ink-chaotic/temple/webs dfe438b298132035dbe8c0a1d81b5bbc',
    'sym-svg-a/plain/sewer/active b53a102312384ac926157731d4ea7172',
    'sym-svg-a/blueprint/none/ruined 91841023df4495a1e9bb105df56c1c03',
    'sym-svg-v/ink-woven/castle/ruined c127fb28ec1abd15567227487fb15923',
    'sym-svg-v/ink-chaotic/temple/webs bec6916b478982dc96bbdfdbc7934d01',
    'sym-svg-v/plain/sewer/active 9efba8e8b719000e66009de14a0c7177',
    'sym-svg-v/blueprint/none/ruined f27be36d46a749e5bbe4cfbe4b2e8a11',
  ]);
});

describe('vides dessinés (spec §5.4, §6)', () => {
  const within = (r: Rect, fr: Rect) => r.x >= fr.x && r.y >= fr.y && r.x + r.w <= fr.x + fr.w && r.y + r.h <= fr.y + fr.h;

  test.each(STYLE_IDS)('%s : un massif dessiné par feature, un escalier par cage, dans le cadre, 2 décimales au plus', (style) => {
    for (const { seed, level } of [stair, solid, court]) {
      const svg = renderLevel(level, seed, normalizeRender({ style }));
      const fr = buildGeometry(level).frame;
      const feats = level.features ?? [];
      for (const kind of ['solid'] as const) {
        const want = feats.filter((f) => f.kind === kind);
        const drawn = [...svg.matchAll(new RegExp(`<g class="feature ${kind}" data-rect="([-\\d]+) ([-\\d]+) (\\d+) (\\d+)"`, 'g'))]
          .map((m) => ({ x: +m[1]!, y: +m[2]!, w: +m[3]!, h: +m[4]! }));
        expect(drawn, `${seed} ${kind}`).toEqual(want.map((f) => f.rect));
        for (const r of drawn) expect(within(r, fr)).toBe(true);
      }
      // un vide sans explication ne dessine rien ; plus de feature `stairwell`
      expect(svg).not.toContain('feature void');
      expect(svg).not.toContain('feature stairwell');
      // escalier dessiné dans chaque cage, sur son rectangle
      const cages = level.rooms.filter((r) => r.stairs);
      const steps = [...svg.matchAll(/<g class="stairs" data-room="(\d+)" data-rect="([-\d]+) ([-\d]+) (\d+) (\d+)"/g)];
      expect(steps.map((m) => +m[1]!), seed).toEqual(cages.map((r) => r.id));
      for (const [i, m] of steps.entries()) expect({ x: +m[2]!, y: +m[3]!, w: +m[4]!, h: +m[5]! }).toEqual(cages[i]!.shape.rect);
      for (const m of svg.matchAll(/<g class="stairs".*?<\/g><\/g>/g)) expect(m[0]).not.toMatch(/\d\.\d{3,}/);
      // nombres des vides dessinés (les hachures encrées ont déjà leur 0.085 de trait)
      for (const m of svg.matchAll(/<g class="feature [^"]*".*?<\/g><\/g>|<g class="feature solid".*?<\/g>/g)) expect(m[0]).not.toMatch(/\d\.\d{3,}/);
      // après le sol, avant les murs
      for (const cls of ['class="feature', 'class="stairs"']) {
        if (!svg.includes(cls)) continue;
        expect(svg.indexOf(cls)).toBeGreaterThan(svg.indexOf('class="floor"'));
        expect(svg.indexOf(cls)).toBeLessThan(svg.indexOf('class="walls"'));
      }
    }
  });

  test('cage : marches et flèche ; massif : bloc d\'encre, trait clair hachuré en Plan bleu', () => {
    const ink = renderLevel(stair.level, stair.seed, normalizeRender({ style: 'ink-woven' }));
    expect(ink).toMatch(/class="stairs"[^>]*>.*class="steps".*class="arrow"/);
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
    // la cour du U est une salle (§6 ter), plus un vide
    expect(court.level.rooms[0]!.court).toBe(true);
  });
});

describe('galeries : décor et noms (spec §6)', () => {
  const themes: ThemeId[] = ['castle', 'temple', 'sewer', 'dwarf'];
  const levels = ['rect', 't', 'cross', 'cross'].map((footprint, i) => ({ seed: `gal-${i}`, level: symLevel(`gal-${i}`, { footprint: footprint as GenerationParams['footprint'], roomCount: 12 + 6 * i }) }));
  const galleries = (lv: Level) => lv.rooms.filter((r) => r.gallery).map((r) => r.id);

  test('aucune fonction ni décor de recette ; pas de menu ; la grande salle attire G et F', () => {
    for (const { seed, level } of levels) {
      const gal = galleries(level);
      expect(gal.length).toBeGreaterThan(0);
      for (const id of themes) {
        const theme = getTheme(id);
        const fns = assignFunctions(level, theme, seed);
        expect(fns.size, `${seed} ${id}`).toBe(level.rooms.filter((r) => !r.stairs).length - gal.length);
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
          for (const r of level.rooms.filter((x) => !x.gallery && !x.stairs)) expect(svg).toContain(`data-label-room="${r.id}"`);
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

describe('cour du U : salle d\'entrée (spec §6 ter)', () => {
  const themes: ThemeId[] = ['castle', 'temple', 'sewer', 'dwarf'];
  const levels = [14, 20, 26, 32].map((roomCount, i) => ({ seed: `cour-${i}`, level: symLevel(`cour-${i}`, { footprint: 'u', roomCount }) }));

  test('salle d\'entrée n° 1, sans fonction, décor de recette, eau ni menu ; jamais repaire', () => {
    for (const { seed, level } of levels) {
      const court = level.rooms[0]!;
      expect(court.court, seed).toBe(true);
      expect(level.rooms.filter((r) => r.court)).toHaveLength(1);
      for (const id of themes) {
        const theme = getTheme(id);
        const fns = assignFunctions(level, theme, seed);
        expect(fns.has(court.id), `${seed} ${id}`).toBe(false);
        expect(fns.size).toBe(level.rooms.filter((r) => !r.stairs && !r.gallery && !r.court).length);
        expect(assignFunctions(level, theme, seed, new Map([[court.id, theme.functions[0]!.id]])).has(court.id)).toBe(false);
        expect(functionMenu(level, theme, seed, NO_RETOUCHES, court.id)).toBeNull();
        const water = waterCells(level, theme, fns, seed);
        for (const c of rectCells(court.shape.rect)) expect(water.has(`${c.x},${c.y}`), `${seed} ${id}`).toBe(false);
        for (const p of placeDecor(level, theme, fns, [], water, seed)) expect(p.roomId).not.toBe(court.id);
      }
      expect(chooseLair(level)!.id).not.toBe(court.id);
    }
  });

  test('nommée « Cour » : noms, légende, pages, info-bulle ; pas de zone de clic sur le numéro', () => {
    for (const { seed, level } of levels) {
      const id = level.rooms[0]!.id;
      for (const theme of ['none', 'castle'] as const) {
        const names = roomNames(level, seed, theme, NO_RETOUCHES);
        expect(names.get(id)).toBe('Cour');
        const pages = roomPages(level, 'a4', 10, false, names);
        expect(pages.some((p) => p.label.startsWith(`Salle ${id} — Cour`))).toBe(true);
        const svg = renderLevel(level, seed, normalizeRender({ style: 'plain', theme }), { interactive: true });
        expect(svg).not.toContain(`data-label-room="${id}"`);
        expect(svg).toMatch(new RegExp(`data-room="${id}"[^>]*><title>${id}\\. Cour — `));
        expect(legendLines(level, names)).toContain(`${id}. Cour`);
      }
    }
  });
});

describe('cages d\'escalier : salles (spec §6 bis)', () => {
  const themes: ThemeId[] = ['castle', 'crypt', 'sewer', 'dwarf'];
  const levels = Array.from({ length: 6 }, (_, i) => findLevel(`stairs-${i}`, { roomCount: 14 + 3 * i }, (lv) => lv.rooms.some((r) => r.stairs)));
  const cages = (lv: Level) => lv.rooms.filter((r) => r.stairs).map((r) => r.id);

  test('ni fonction, ni décor, ni eau de recette, ni menu', () => {
    for (const { seed, level } of levels) {
      for (const id of themes) {
        const theme = getTheme(id);
        const fns = assignFunctions(level, theme, seed);
        for (const c of cages(level)) {
          expect(fns.has(c), `${seed} ${id}`).toBe(false);
          expect(functionMenu(level, theme, seed, NO_RETOUCHES, c)).toBeNull();
        }
        const water = waterCells(level, theme, fns, seed);
        const props = placeDecor(level, theme, fns, [], water, seed);
        for (const p of props) expect(cages(level), `${seed} ${id} ${p.prop}`).not.toContain(p.roomId);
        // pas inondée en égouts : l'escalier reste lisible
        for (const r of level.rooms.filter((x) => x.stairs)) for (const c of rectCells(r.shape.rect)) expect(water.has(`${c.x},${c.y}`)).toBe(false);
      }
    }
  });

  test('pas de gravats dans les cages d\'escalier', () => {
    for (const { seed, level } of levels) {
      for (const p of rubbleProps(level, new Set(), seed)) expect(cages(level), `${seed} ${p.prop}`).not.toContain(p.roomId);
    }
  });

  test('nommées « Escalier » : noms, légende, pages, info-bulle ; numérotées, pas de zone de menu', () => {
    for (const { seed, level } of levels) {
      for (const theme of ['none', 'castle'] as const) {
        const names = roomNames(level, seed, theme, NO_RETOUCHES);
        for (const c of cages(level)) expect(names.get(c)).toBe('Escalier');
        const pages = roomPages(level, 'a4', 10, false, names);
        for (const c of cages(level)) expect(pages.some((p) => p.label.startsWith(`Salle ${c} — Escalier`))).toBe(true);
        const svg = renderLevel(level, seed, normalizeRender({ style: 'plain', theme }), { interactive: true });
        for (const c of cages(level)) {
          expect(svg).not.toContain(`data-label-room="${c}"`);
          expect(svg).toMatch(new RegExp(`data-room="${c}"[^>]*><title>${c}\\. Escalier — `));
        }
        const lines = legendLines(level, names);
        for (const c of cages(level)) expect(lines).toContain(`${c}. Escalier`);
      }
    }
  });

  test('jamais repaire des toiles', () => {
    for (const { level } of levels) expect(cages(level)).not.toContain(chooseLair(level)!.id);
  });

  test('page de la salle : l\'escalier y est dessiné', () => {
    const { seed, level } = levels[0]!;
    const c = level.rooms.find((r) => r.stairs)!;
    const pages = roomPages(level, 'a4', 10, true, roomNames(level, seed, 'none', NO_RETOUCHES));
    const page = pages.find((p) => p.label.startsWith(`Salle ${c.id} `))!;
    const svg = renderLevel(level, seed, normalizeRender({ style: 'plain' }), { view: page.view, floorFilter: page.floorFilter! });
    expect(svg).toContain(`<g class="stairs" data-room="${c.id}"`);
  });
});
