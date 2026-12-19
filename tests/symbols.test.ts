import { describe, expect, test } from 'vitest';
import { Rng } from '../src/core/rng';
import { PROP_FOOTPRINT } from '../src/decor/place';
import { crackSvg, MARKS, railSvg, rockfallSvg, SYMBOLS } from '../src/render/decor/symbols';
import { STYLE_IDS } from '../src/render/options';
import { getStyle } from '../src/render/styles';

/** Objets de l'étape 5b (spec 5b §5) : empreinte `w × h` à la rotation 0, variante plus petite. */
const NEW_PROPS: Record<string, { w: number; h: number; smaller?: string }> = {
  'torture-rack': { w: 1, h: 2 },
  brazier: { w: 1, h: 1 },
  desk: { w: 2, h: 1 },
  well: { w: 1, h: 1 },
  boulder: { w: 1, h: 1 },
  nest: { w: 2, h: 2, smaller: 'nest-small' },
  mushrooms: { w: 1, h: 1 },
  chasm: { w: 2, h: 2, smaller: 'chasm-small' },
  crystals: { w: 1, h: 1 },
  pew: { w: 3, h: 1 },
  bed: { w: 1, h: 2, smaller: 'bedroll' },
  bookshelf: { w: 2, h: 1 },
  firepit: { w: 1, h: 1 },
  cage: { w: 1, h: 1 },
  totem: { w: 1, h: 1 },
  cauldron: { w: 1, h: 1 },
  'summoning-circle': { w: 3, h: 3, smaller: 'summoning-circle-small' },
  'summoning-circle-small': { w: 1, h: 1 },
  'cell-bars-small': { w: 1, h: 1 },
  telescope: { w: 1, h: 1 },
  minecart: { w: 1, h: 1 },
  ore: { w: 1, h: 1 },
  'tool-rack': { w: 2, h: 1 },
  tree: { w: 1, h: 1 },
  fountain: { w: 2, h: 2, smaller: 'urn' },
  'round-table': { w: 3, h: 3, smaller: 'round-table-small' },
  'nest-small': { w: 1, h: 1 },
  'chasm-small': { w: 1, h: 1 },
  'coffin-niche': { w: 1, h: 1 },
  'table-small': { w: 1, h: 1 },
  'pennant-small': { w: 1, h: 1 },
  'leaflet-table-small': { w: 1, h: 1 },
  'round-table-small': { w: 1, h: 1 },
  'moored-boat-small': { w: 2, h: 1, smaller: 'bollard' },
  bollard: { w: 1, h: 1 },
};

/** Boîte englobante des coordonnées d'un SVG de symbole (tracés, cercles et ellipses ; hors épaisseur du trait). */
function bbox(svg: string): { x0: number; y0: number; x1: number; y1: number } {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x: number, y: number) => {
    b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x);
    b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
  };
  for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) {
    const n = (d!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    expect(n.length % 2).toBe(0);
    for (let i = 0; i < n.length; i += 2) add(n[i]!, n[i + 1]!);
  }
  const num = (tag: string, a: string) => Number(new RegExp(` ${a}="([^"]*)"`).exec(tag)![1]);
  for (const [tag] of svg.matchAll(/<(circle|ellipse)[^>]*>/g)) {
    const cx = num(tag, 'cx'), cy = num(tag, 'cy');
    const rx = tag.startsWith('<circle') ? num(tag, 'r') : num(tag, 'rx');
    const ry = tag.startsWith('<circle') ? num(tag, 'r') : num(tag, 'ry');
    add(cx - rx, cy - ry);
    add(cx + rx, cy + ry);
  }
  return b;
}

describe('objets de l\'étape 5b', () => {
  test('empreintes et variantes plus petites (spec 5b §5)', () => {
    for (const [id, fp] of Object.entries(NEW_PROPS)) {
      expect(PROP_FOOTPRINT[id], id).toEqual(fp);
      if (fp.smaller) expect(PROP_FOOTPRINT[fp.smaller], fp.smaller).toBeDefined();
    }
  });

  test('symboles : 4 styles, 4 rotations, nombres à 2 décimales, dans l\'empreinte', () => {
    const X = 3, Y = 4;
    for (const [id, fp] of Object.entries(NEW_PROPS)) {
      const draw = SYMBOLS[id];
      expect(draw, id).toBeTypeOf('function');
      for (const styleId of STYLE_IDS) {
        const style = getStyle(styleId);
        for (const rot of [0, 90, 180, 270] as const) {
          const [w, h] = rot % 180 === 0 ? [fp.w, fp.h] : [fp.h, fp.w];
          const rng = style.wall.jitter > 0 ? new Rng(`${id}-${rot}`) : null;
          const svg = draw!({ prop: id, x: X, y: Y, w, h, rot, roomId: 0 }, style.palette.ink, style.palette.paper, style.decorStroke, rng);
          const tag = `${id} ${styleId} ${rot}`;
          expect(svg, tag).toMatch(/^<g [^>]*>.*<\/g>$/);
          expect(svg, tag).not.toContain('NaN');
          expect(svg, tag).not.toMatch(/\d\.\d{3}/);
          const b = bbox(svg);
          expect(b.x0, tag).toBeGreaterThanOrEqual(X - 0.05);
          expect(b.y0, tag).toBeGreaterThanOrEqual(Y - 0.05);
          expect(b.x1, tag).toBeLessThanOrEqual(X + w + 0.05);
          expect(b.y1, tag).toBeLessThanOrEqual(Y + h + 0.05);
        }
      }
    }
  });
});

describe('stocks pleins, restes et éclairage éteint (lieux et états)', () => {
  const VARIANTS = Object.keys(PROP_FOOTPRINT).filter((id) => /-(full|remnant)$/.test(id));

  test('symboles : 4 styles, 4 rotations, nombres à 2 décimales, dans l\'empreinte', () => {
    expect(VARIANTS).toContain('ore-full');
    expect(VARIANTS).toContain('ore-remnant');
    const X = 3, Y = 4;
    for (const id of VARIANTS) {
      const fp = PROP_FOOTPRINT[id]!;
      const draw = SYMBOLS[id];
      expect(draw, id).toBeTypeOf('function');
      for (const styleId of STYLE_IDS) {
        const style = getStyle(styleId);
        for (const rot of [0, 90, 180, 270] as const) {
          const [w, h] = rot % 180 === 0 ? [fp.w, fp.h] : [fp.h, fp.w];
          const rng = style.wall.jitter > 0 ? new Rng(`${id}-${rot}`) : null;
          const svg = draw!({ prop: id, x: X, y: Y, w, h, rot, roomId: 0 }, style.palette.ink, style.palette.paper, style.decorStroke, rng);
          const tag = `${id} ${styleId} ${rot}`;
          expect(svg, tag).toMatch(/^<g [^>]*>.*<\/g>$/);
          expect(svg, tag).not.toContain('NaN');
          expect(svg, tag).not.toMatch(/\d\.\d{3}/);
          const b = bbox(svg);
          expect(b.x0, tag).toBeGreaterThanOrEqual(X - 0.05);
          expect(b.y0, tag).toBeGreaterThanOrEqual(Y - 0.05);
          expect(b.x1, tag).toBeLessThanOrEqual(X + w + 0.05);
          expect(b.y1, tag).toBeLessThanOrEqual(Y + h + 0.05);
        }
      }
    }
  });

  test('éclairage éteint : même symbole sans flamme ; allumé par défaut', () => {
    for (const styleId of STYLE_IDS) {
      const style = getStyle(styleId);
      for (const id of ['brazier', 'firepit']) {
        const p = { prop: id, x: 3, y: 4, w: 1, h: 1, rot: 0 as const, roomId: 0 };
        const rng = () => (style.wall.jitter > 0 ? new Rng(id) : null);
        const args = [style.palette.ink, style.palette.paper, style.decorStroke] as const;
        const lit = SYMBOLS[id]!({ ...p, lit: true }, ...args, rng());
        const dflt = SYMBOLS[id]!(p, ...args, rng());
        const unlit = SYMBOLS[id]!({ ...p, lit: false }, ...args, rng());
        expect(lit, `${id} ${styleId}`).toBe(dflt);
        expect(unlit, `${id} ${styleId}`).not.toBe(lit);
        // la flamme est le seul tracé à l'encre à 0.55 d'opacité
        expect(lit).toContain('fill-opacity="0.55"');
        expect(unlit).not.toContain('fill-opacity="0.55"');
        expect(lit.startsWith(unlit.slice(0, unlit.length - 4))).toBe(true);
      }
      const c = { prop: 'candles', x: 3, y: 4, w: 1, h: 1, rot: 0 as const, roomId: 0 };
      expect(SYMBOLS.candles!({ ...c, lit: false }, style.palette.ink, style.palette.paper, style.decorStroke, null))
        .not.toBe(SYMBOLS.candles!(c, style.palette.ink, style.palette.paper, style.decorStroke, null));
    }
  });
});

describe('ajouts d\'état (lieux et états §8)', () => {
  const NEW = ['loot', 'campfire', 'fur-bedroll', 'flotsam', ...Object.keys(PROP_FOOTPRINT).filter((id) => id.endsWith('-broken'))];

  test('objets et variantes cassées : 4 styles, 4 rotations, nombres à 2 décimales, dans l\'empreinte', () => {
    for (const id of ['bed', 'bookshelf', 'desk', 'minecart', 'pew', 'shelf', 'tool-rack', 'weapon-rack']) {
      const { w, h } = PROP_FOOTPRINT[id]!;
      expect(PROP_FOOTPRINT[`${id}-broken`], id).toEqual({ w, h });
    }
    const X = 3, Y = 4;
    for (const id of NEW) {
      const fp = PROP_FOOTPRINT[id]!;
      expect(SYMBOLS[id], id).toBeTypeOf('function');
      for (const styleId of STYLE_IDS) {
        const style = getStyle(styleId);
        for (const rot of [0, 90, 180, 270] as const) {
          const [w, h] = rot % 180 === 0 ? [fp.w, fp.h] : [fp.h, fp.w];
          const rng = style.wall.jitter > 0 ? new Rng(`${id}-${rot}`) : null;
          const svg = SYMBOLS[id]!({ prop: id, x: X, y: Y, w, h, rot, roomId: 0, lit: true }, style.palette.ink, style.palette.paper, style.decorStroke, rng);
          const tag = `${id} ${styleId} ${rot}`;
          expect(svg, tag).not.toContain('NaN');
          expect(svg, tag).not.toMatch(/\d\.\d{3}/);
          const b = bbox(svg);
          expect(b.x0, tag).toBeGreaterThanOrEqual(X - 0.05);
          expect(b.y0, tag).toBeGreaterThanOrEqual(Y - 0.05);
          expect(b.x1, tag).toBeLessThanOrEqual(X + w + 0.05);
          expect(b.y1, tag).toBeLessThanOrEqual(Y + h + 0.05);
        }
      }
    }
  });

  test('marques : torche et barricade lisibles au plan entier, appuyées sur leur côté, tracé tremblé à l\'encre', () => {
    for (const styleId of STYLE_IDS) {
      const style = getStyle(styleId);
      const inked = style.wall.jitter > 0;
      for (const dir of ['n', 'e', 's', 'w'] as const) {
        for (const kind of ['torch', 'barricade'] as const) {
          const m = { kind, at: { x: 3, y: 4 }, dir };
          const svg = MARKS[kind](m, style.palette.ink, style.palette.paper, style.decorStroke, inked ? new Rng('m') : null);
          const tag = `${kind} ${styleId} ${dir}`;
          expect(svg, tag).not.toContain('NaN');
          expect(svg, tag).not.toMatch(/\d\.\d{3}/);
          const b = bbox(svg);
          const across = dir === 'n' || dir === 's' ? b.x1 - b.x0 : b.y1 - b.y0;
          const depth = dir === 'n' || dir === 's' ? b.y1 - b.y0 : b.x1 - b.x0;
          // torche : plus d'une demi-case ; barricade : plus large que la porte
          expect(across, tag).toBeGreaterThan(kind === 'torch' ? 0.5 : 1.3);
          expect(depth, tag).toBeGreaterThan(0.5);
          // appuyée sur le côté `dir` de sa case
          if (dir === 'n') expect(b.y0, tag).toBeLessThan(4.05);
          if (dir === 's') expect(b.y1, tag).toBeGreaterThan(4.95);
          if (dir === 'w') expect(b.x0, tag).toBeLessThan(3.05);
          if (dir === 'e') expect(b.x1, tag).toBeGreaterThan(3.95);
        }
      }
      // tracé tremblé : deux tirages différents, deux dessins différents dans les styles encrés
      const m = { kind: 'torch' as const, at: { x: 3, y: 4 }, dir: 'n' as const };
      const a = MARKS.torch(m, style.palette.ink, style.palette.paper, style.decorStroke, inked ? new Rng('a') : null);
      const c = MARKS.torch(m, style.palette.ink, style.palette.paper, style.decorStroke, inked ? new Rng('c') : null);
      expect(a === c, styleId).toBe(!inked);
    }
  });

  test('rails, éboulis et fissures : nombres à 2 décimales, dans leurs cases', () => {
    for (const styleId of STYLE_IDS) {
      const style = getStyle(styleId);
      const rng = style.wall.jitter > 0 ? new Rng('r') : null;
      for (const horizontal of [true, false]) {
        const cells = [0, 1, 2].map((k) => (horizontal ? { x: 3 + k, y: 4 } : { x: 3, y: 4 + k }));
        const rail = railSvg({ roomId: 0, cells, horizontal }, style.palette.ink, style.palette.paper, style.decorStroke, rng);
        const b = bbox(rail);
        expect(rail).not.toMatch(/\d\.\d{3}/);
        expect(b.x0).toBeGreaterThanOrEqual(2.95);
        expect(b.x1).toBeLessThanOrEqual((horizontal ? 6 : 4) + 0.05);
        expect(b.y1).toBeLessThanOrEqual((horizontal ? 5 : 7) + 0.05);
        for (const back of horizontal ? (['n', 's'] as const) : (['w', 'e'] as const)) {
          const rf = rockfallSvg({ corridorId: 0, cells, back }, style.palette.ink, style.palette.paper, style.decorStroke, new Rng('st'), rng);
          expect(rf).not.toMatch(/\d\.\d{3}/);
          const r = bbox(rf);
          // le passage le long de l'autre paroi reste clair : rien au-delà de 0,8 case de la paroi d'appui
          if (back === 'n') expect(r.y1).toBeLessThan(4.8);
          if (back === 's') expect(r.y0).toBeGreaterThan(4.2);
          if (back === 'w') expect(r.x1).toBeLessThan(3.8);
          if (back === 'e') expect(r.x0).toBeGreaterThan(3.2);
        }
      }
      expect(crackSvg([{ x: 1, y: 1, d: 'M1.5 1.5L1.6 1.7' }], style.palette.ink, style.decorStroke)).toContain('M1.5 1.5L1.6 1.7');
    }
  });
});

describe('objets d\'appoint des grandes bibliothèques', () => {
  const LIBRARY_PROPS = ['lectern', 'library-ladder', 'book-pile', 'globe'];

  test('empreintes 1×1 ; symboles : 4 styles, 4 rotations, nombres à 2 décimales, dans l\'empreinte', () => {
    const X = 3, Y = 4;
    for (const id of LIBRARY_PROPS) {
      expect(PROP_FOOTPRINT[id], id).toEqual({ w: 1, h: 1 });
      const draw = SYMBOLS[id];
      expect(draw, id).toBeTypeOf('function');
      for (const styleId of STYLE_IDS) {
        const style = getStyle(styleId);
        for (const rot of [0, 90, 180, 270] as const) {
          const rng = style.wall.jitter > 0 ? new Rng(`${id}-${rot}`) : null;
          const svg = draw!({ prop: id, x: X, y: Y, w: 1, h: 1, rot, roomId: 0 }, style.palette.ink, style.palette.paper, style.decorStroke, rng);
          const tag = `${id} ${styleId} ${rot}`;
          expect(svg, tag).toMatch(/^<g [^>]*>.*<\/g>$/);
          expect(svg, tag).not.toContain('NaN');
          expect(svg, tag).not.toMatch(/\d\.\d{3}/);
          const b = bbox(svg);
          expect(b.x0, tag).toBeGreaterThanOrEqual(X - 0.05);
          expect(b.y0, tag).toBeGreaterThanOrEqual(Y - 0.05);
          expect(b.x1, tag).toBeLessThanOrEqual(X + 1 + 0.05);
          expect(b.y1, tag).toBeLessThanOrEqual(Y + 1 + 0.05);
        }
      }
    }
  });
});
