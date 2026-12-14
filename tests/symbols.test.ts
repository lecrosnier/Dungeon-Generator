import { describe, expect, test } from 'vitest';
import { Rng } from '../src/core/rng';
import { PROP_FOOTPRINT } from '../src/decor/place';
import { SYMBOLS } from '../src/render/decor/symbols';
import { STYLE_IDS } from '../src/render/options';
import { getStyle } from '../src/render/styles';

/** Objets de l'étape 5b (spec 5b §5) : empreinte `w × h` à la rotation 0, variante plus petite. */
const NEW_PROPS: Record<string, { w: number; h: number; smaller?: string }> = {
  'torture-rack': { w: 1, h: 2 },
  brazier: { w: 1, h: 1 },
  desk: { w: 2, h: 1 },
  well: { w: 1, h: 1 },
  boulder: { w: 1, h: 1 },
  nest: { w: 2, h: 2, smaller: 'bones' },
  mushrooms: { w: 1, h: 1 },
  chasm: { w: 2, h: 2, smaller: 'boulder' },
  crystals: { w: 1, h: 1 },
  pew: { w: 3, h: 1 },
  bed: { w: 1, h: 2, smaller: 'bedroll' },
  bookshelf: { w: 2, h: 1 },
  firepit: { w: 1, h: 1 },
  cage: { w: 1, h: 1 },
  totem: { w: 1, h: 1 },
  cauldron: { w: 1, h: 1 },
  'summoning-circle': { w: 3, h: 3, smaller: 'candles' },
  telescope: { w: 1, h: 1 },
  minecart: { w: 1, h: 1 },
  ore: { w: 1, h: 1 },
  'tool-rack': { w: 2, h: 1 },
  tree: { w: 1, h: 1 },
  fountain: { w: 2, h: 2, smaller: 'urn' },
  'round-table': { w: 3, h: 3, smaller: 'table' },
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
