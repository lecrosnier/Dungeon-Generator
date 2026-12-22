import { describe, expect, test } from 'vitest';
import { pointKey } from '../src/core/geometry';
import { normalizeParams } from '../src/core/params';
import type { Retouches } from '../src/core/retouches';
import { shapeCells } from '../src/core/shapes';
import { THEME_IDS, type StateId } from '../src/decor/ids';
import { roomOpenings } from '../src/decor/openings';
import { PROP_FOOTPRINT } from '../src/decor/place';
import { getTheme } from '../src/decor/themes';
import { roomPages } from '../src/export/pages';
import { generate } from '../src/gen/generate';
import { SYMBOLS } from '../src/render/decor/symbols';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, STYLE_IDS, type RenderOptions } from '../src/render/options';
import { decorLayout, decorSvg } from '../src/render/parts/decor';
import { labelsSvg } from '../src/render/parts/labels';
import { roomHasPillars } from '../src/render/parts/pillars';
import { getStyle } from '../src/render/styles';
import { renderLevel } from '../src/render/svg';

const params = normalizeParams({ seed: 'decor', roomCount: 20, roomShapes: 'varied' });
const level = generate(params).levels[0]!;
const seed = params.seed;
const pillars = level.rooms.filter((r) => roomHasPillars(r, level)).map((r) => r.id).filter((id) => id % 2 === 0);
const retouches: Retouches = { pillars, doors: new Map(), functions: new Map() };
const render = (o: Partial<RenderOptions>, floorFilter?: ReadonlySet<string>) =>
  renderLevel(level, seed, normalizeRender(o), { retouches, floorFilter });
/** Retire les lignes du décor, des toiles et de l'eau (une partie du rendu par ligne). */
const withoutDecor = (svg: string) =>
  svg.split('\n').filter((l) => !/class="(decor|webs|water|flood|cracks|rails|rockfall|marks)"/.test(l)).join('\n');

test('th=crypt ajoute le décor, th=sewer ajoute l\'eau', () => {
  expect(render({ theme: 'none' })).not.toContain('class="decor"');
  expect(render({ theme: 'crypt' })).toContain('<g class="decor"');
  const sewer = render({ theme: 'sewer' });
  expect(sewer).toContain('<g class="water"');
  expect(render({ theme: 'crypt' })).not.toContain('class="water"');
});

test('ordre de dessin : limites de zone, eau, débris, piliers, décor, barricades, murs', () => {
  const svg = render({ theme: 'sewer', style: 'ink-woven' });
  const at = (s: string) => svg.indexOf(s);
  expect(at('class="water"')).toBeGreaterThan(at('class="floor"'));
  expect(at('class="water"')).toBeLessThan(at('class="debris"'));
  expect(at('class="debris"')).toBeLessThan(at('class="pillars"'));
  expect(at('class="pillars"')).toBeLessThan(at('class="decor"'));
  expect(at('class="decor"')).toBeLessThan(at('class="walls"'));
});

test('Décor décoché : ni débris, ni objets, ni toiles ; l\'eau du lieu reste', () => {
  for (const theme of ['none', ...THEME_IDS] as const) {
    for (const state of ['active', 'ruined', 'webs'] as const) {
      const svg = render({ theme, state, decor: false, style: 'ink-woven' });
      expect(svg).not.toContain('class="debris"');
      expect(svg).not.toContain('class="decor"');
      expect(svg).not.toContain('class="webs"');
    }
    if (theme === 'none') expect(render({ theme, decor: false })).not.toContain('class="water"');
  }
  expect(['sewer', 'cave', 'elven'].some((theme) => render({ theme: theme as 'sewer', decor: false }).includes('class="water"'))).toBe(true);
  expect(render({ decor: false, style: 'ink-chaotic' })).not.toContain('class="debris"');
  expect(render({ state: 'active', style: 'ink-woven' })).toContain('class="debris"');
});

test('À l\'abandon : débris deux fois plus nombreux (environ)', () => {
  const count = (state: StateId) => {
    const debris = /<g class="debris"[^>]*>(.*?)<\/g>/.exec(render({ state, style: 'ink-woven' }))![1]!;
    return (debris.match(/<circle/g) ?? []).length;
  };
  const active = count('active'), ruined = count('ruined');
  expect(ruined).toBeGreaterThan(active * 1.6);
  expect(ruined).toBeLessThan(active * 2.4);
});

test('décor et eau découpés au sol ; aucun objet hors d\'une case de sol', () => {
  for (const theme of THEME_IDS) {
    const svg = render({ theme });
    expect(svg).toMatch(/<clipPath id="decor-clip"><path d="[^"]+"\/><\/clipPath>/);
    expect(svg).toMatch(/<g class="decor" clip-path="url\(#decor-clip\)"/);
    if (theme === 'sewer') expect(svg).toMatch(/<g class="water" clip-path="url\(#decor-clip\)"/);
    const geom = buildGeometry(level);
    const { props } = decorLayout(level, normalizeRender({ theme }), seed, { pillars, functionOverrides: new Map(), geom });
    expect(props.length).toBeGreaterThan(0);
    for (const p of props) {
      expect(geom.isFloor(Math.floor(p.x + p.w / 2), Math.floor(p.y + p.h / 2)), `${theme} ${p.prop}`).toBe(true);
    }
  }
});

test('tirages isolés : sans décor ni eau, le SVG est celui de Thème = Aucun', () => {
  for (const style of STYLE_IDS) {
    for (const state of ['active', 'ruined', 'webs'] as const) {
      // sans thème, À l'abandon et Toiles dessinent déjà leurs gravats et leurs toiles (spec §6.3)
      const none = withoutDecor(render({ style, state, theme: 'none' }));
      const palette = getStyle(style).palette;
      for (const theme of THEME_IDS) {
        // seuls les numéros déplacés par les travées d'une grande bibliothèque changent de place
        const { labels } = decorLayout(level, normalizeRender({ style, state, theme }), seed, { pillars, functionOverrides: new Map(), geom: buildGeometry(level) });
        const expected = labels.size === 0 ? none : none.replace(labelsSvg(level, palette), labelsSvg(level, palette, undefined, labels));
        expect(withoutDecor(render({ style, state, theme })), `${style}/${state}/${theme}`).toBe(expected);
      }
    }
  }
}, 20_000); // tous les thèmes × 4 styles × 3 états

test('couverture : chaque objet du catalogue et des recettes a un symbole', () => {
  const used = new Set(THEME_IDS.flatMap((t) => getTheme(t).functions.flatMap((f) => f.recipe.map((r) => r.prop))));
  for (const id of [...Object.keys(PROP_FOOTPRINT), ...used]) expect(SYMBOLS[id], id).toBeTypeOf('function');
});

test('symboles : nombres à 2 décimales, rendu à toutes les rotations, sans remplissage noir en Plan bleu', () => {
  const bp = getStyle('blueprint').palette;
  for (const [id, draw] of Object.entries(SYMBOLS)) {
    const fp = PROP_FOOTPRINT[id]!;
    for (const rot of [0, 90, 180, 270] as const) {
      const [w, h] = rot % 180 === 0 ? [fp.w, fp.h] : [fp.h, fp.w];
      const svg = draw({ prop: id, x: 3, y: 4, w, h, rot, roomId: 0 }, bp.ink, bp.paper, 0.05, null);
      expect(svg.length, id).toBeGreaterThan(0);
      expect(svg, id).not.toMatch(/\d\.\d{3}/);
      expect(svg, id).not.toMatch(/#000|black/);
    }
  }
});

test('déterminisme : même requête, même SVG', () => {
  for (const theme of THEME_IDS) expect(render({ theme })).toBe(render({ theme }));
});

test('page par salle : seuls les objets et l\'eau des cases filtrées', () => {
  const page = roomPages(level, 'a4', 10, true).find((p) => p.floorFilter)!;
  const filter = page.floorFilter!;
  let shown = 0;
  for (const theme of THEME_IDS) {
    const opts = normalizeRender({ theme });
    const geom = buildGeometry(level, filter);
    const full = decorLayout(level, opts, seed, { pillars, functionOverrides: new Map(), geom: buildGeometry(level) });
    const part = decorLayout(level, opts, seed, { pillars, functionOverrides: new Map(), geom, floorFilter: filter });
    const inFilter = (p: { x: number; y: number; w: number; h: number }) => {
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (!filter.has(pointKey({ x, y }))) return false;
      return true;
    };
    expect(part.props).toEqual(full.props.filter(inFilter));
    shown += part.props.length;
    expect([...part.water].sort()).toEqual([...full.water].filter((k) => filter.has(k)).sort());
    const style = getStyle('ink-woven');
    const svg = decorSvg(level, opts, seed, { pillars, functionOverrides: new Map(), palette: style.palette, style, geom, floorFilter: filter });
    expect(svg.props === '').toBe(part.props.length === 0);
  }
  expect(shown).toBeGreaterThan(0);
});

test('Thème = Aucun, État = Classique : chaînes vides', () => {
  const style = getStyle('plain');
  const geom = buildGeometry(level);
  expect(decorSvg(level, normalizeRender({}), seed, { pillars, functionOverrides: new Map(), palette: style.palette, style, geom }))
    .toEqual({ water: '', props: '', labels: new Map() });
});

describe('états À l\'abandon et Toiles d\'araignées', () => {
  const p12 = normalizeParams({ seed: 'theme', roomCount: 12, roomShapes: 'varied' });
  const lv12 = generate(p12).levels[0]!;
  const layout = (theme: RenderOptions['theme'], state: StateId, lv = lv12, s = p12.seed) =>
    decorLayout(lv, normalizeRender({ theme, state }), s, { pillars: [], functionOverrides: new Map(), geom: buildGeometry(lv) });
  const render12 = (o: Partial<RenderOptions>) => renderLevel(lv12, p12.seed, normalizeRender(o));

  test('À l\'abandon : des objets renversés et des gravats', () => {
    const { props } = layout('dwarf', 'ruined');
    expect(props.some((p) => p.tilt !== undefined && p.tilt !== 0)).toBe(true);
    expect(props.some((p) => p.prop === 'rubble')).toBe(true);
    // environ 60 % des objets retirables gardés (spec lieux et états §7) : moins d'objets qu'en activité
    const active = layout('dwarf', 'active').props;
    expect(props.filter((p) => p.prop !== 'rubble').length).toBeLessThan(active.length);
    expect(render12({ theme: 'dwarf', state: 'ruined' })).toMatch(/<g transform="rotate\(-?\d+(\.\d+)? [\d.]+ [\d.]+\)">/);
  });

  test('aucun gravat sur une ouverture, sa voisine, le cartouche ou une case partielle', () => {
    for (const [lv, s] of [[lv12, p12.seed], [level, seed]] as const) {
      const { props } = layout('none', 'ruined', lv, s);
      const rubble = props.filter((p) => p.prop === 'rubble');
      expect(rubble.length).toBeGreaterThan(0);
      const partial = new Set(buildGeometry(lv).partialCells.map(pointKey));
      const forbidden = new Set<string>();
      for (const room of lv.rooms) {
        for (const o of roomOpenings(lv, room.id)) {
          for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) forbidden.add(pointKey({ x: o.x + dx, y: o.y + dy }));
        }
      }
      for (const r of rubble) {
        expect(forbidden.has(pointKey(r)), pointKey(r)).toBe(false);
        expect(partial.has(pointKey(r)), pointKey(r)).toBe(false);
        const room = lv.rooms.find((q) => q.id === r.roomId)!;
        expect(shapeCells(room.shape).some((c) => c.x === r.x && c.y === r.y)).toBe(true);
      }
    }
  });

  test('Toiles : <g class="webs"> avant les objets', () => {
    const svg = render12({ theme: 'crypt', state: 'webs' });
    expect(svg).toContain('<g class="webs" clip-path="url(#decor-clip)"');
    expect(svg.indexOf('class="webs"')).toBeLessThan(svg.indexOf('class="decor"'));
    expect(svg.indexOf('class="decor"')).toBeLessThan(svg.indexOf('class="walls"'));
    expect(render12({ theme: 'crypt', state: 'active' })).not.toContain('class="webs"');
    expect(layout('crypt', 'active').webs).toBeNull();
  });

  test('Thème = Aucun : gravats et toiles sur le plan nu, sans objet', () => {
    const ruined = layout('none', 'ruined');
    expect(ruined.props.length).toBeGreaterThan(0);
    expect(ruined.props.every((p) => p.prop === 'rubble')).toBe(true);
    expect(ruined.water.size).toBe(0);
    const webs = layout('none', 'webs');
    expect(webs.props).toEqual([]);
    expect(webs.webs!.lair).not.toBeNull();
    expect(webs.webs!.sheets.length).toBeGreaterThan(0);
    expect(render12({ state: 'webs' })).toContain('<g class="webs"');
    expect(render12({ state: 'ruined' })).toContain('<g class="decor"');
  });

  test('déterminisme et isolation : les toiles ne changent pas les objets', () => {
    for (const state of ['ruined', 'webs'] as const) {
      for (const theme of ['none', ...THEME_IDS] as const) expect(render12({ theme, state })).toBe(render12({ theme, state }));
    }
    // les toiles ne dépendent pas des objets du thème
    expect(layout('dwarf', 'webs').webs).toEqual(layout('none', 'webs').webs);
  });
});

describe('Inondé : eau en paliers', () => {
  const p12 = normalizeParams({ seed: 'theme', roomCount: 12, roomShapes: 'varied' });
  const lv12 = generate(p12).levels[0]!;
  const render12 = (o: Partial<RenderOptions>, floorFilter?: ReadonlySet<string>) =>
    renderLevel(lv12, p12.seed, normalizeRender(o), { floorFilter });

  test('eau de l\'état sous les objets, contours lissés, objets à demi immergés et pâlis', () => {
    for (const style of STYLE_IDS) {
      const svg = render12({ theme: 'mine', state: 'flooded', style });
      const flood = /<g class="flood" clip-path="url\(#decor-clip\)">(.*?)<\/g>/.exec(svg);
      expect(flood, style).not.toBeNull();
      expect(svg.indexOf('class="flood"')).toBeLessThan(svg.indexOf('class="decor"'));
      // contours arrondis (courbes), et pas d'aplat case par case
      expect(flood![1]).toMatch(/<path d="M[^"]*Q[^"]*"[^>]*fill-opacity/);
      expect(flood![1]).not.toMatch(/h1\.06v1\.06/);
      expect(flood![1]).not.toMatch(/\d\.\d{3}/);
      expect(/<g class="decor"[^>]*>(.*?)<\/g>\n/.exec(svg)![1]).not.toMatch(/\d\.\d{3}/);
      // à demi immergés : moitié noyée découpée, ligne de flottaison ; noyés : pâlis
      expect(svg).toMatch(/<clipPath id="decor-sub-\d+">/);
      expect(svg).toContain('class="waterline"');
    }
    expect(render12({ theme: 'mine', state: 'flooded' })).toBe(render12({ theme: 'mine', state: 'flooded' }));
    expect(render12({ theme: 'mine', state: 'active' })).not.toContain('class="flood"');
    // sans thème : l'eau seule, sans objet
    const none = render12({ state: 'flooded' });
    expect(none).toContain('class="flood"');
    expect(none).not.toContain('class="decor"');
    expect(render12({ state: 'flooded', decor: false })).not.toContain('class="flood"');
  });

  test('égouts : l\'eau du lieu reste dessinée une fois, l\'eau de l\'état à côté', () => {
    const svg = render12({ theme: 'sewer', state: 'flooded' });
    expect(svg).toContain('<g class="water"');
    expect(svg).toContain('<g class="flood"');
    const water = /<g class="water"[^>]*>(.*?)<\/g>/.exec(svg)![1]!;
    const active = /<g class="water"[^>]*>(.*?)<\/g>/.exec(render12({ theme: 'sewer', state: 'active' }))![1]!;
    expect(water).toBe(active);
  });

  test('page par salle : l\'eau d\'une autre salle n\'apparaît pas', () => {
    const opts = normalizeRender({ theme: 'mine', state: 'flooded' });
    const full = decorLayout(lv12, opts, p12.seed, { pillars: [], functionOverrides: new Map(), geom: buildGeometry(lv12) });
    let shown = 0;
    for (const room of lv12.rooms) {
      const filter = new Set(shapeCells(room.shape).map(pointKey));
      const geom = buildGeometry(lv12, filter);
      const part = decorLayout(lv12, opts, p12.seed, { pillars: [], functionOverrides: new Map(), geom, floorFilter: filter });
      expect([...part.flood]).toEqual([...full.flood].filter(([k]) => filter.has(k)));
      const style = getStyle('ink-woven');
      const svg = decorSvg(lv12, opts, p12.seed, { pillars: [], functionOverrides: new Map(), palette: style.palette, style, geom, floorFilter: filter });
      expect(svg.water.includes('class="flood"'), `salle ${room.id}`).toBe(part.flood.size > 0);
      if (part.flood.size > 0) shown++;
    }
    expect(shown).toBeGreaterThan(0);
  });
});
