import { describe, expect, test } from 'vitest';
import { renderFromQuery, renderToQuery, STYLE_IDS, type RenderOptions } from '../src/render/options';

describe('options de rendu', () => {
  test('défauts', () => {
    expect(renderFromQuery('')).toEqual({ style: 'ink-woven', rockTone: false, grid: 'square', gridLine: 'dots' });
  });
  test('ordre des styles', () => {
    expect(STYLE_IDS).toEqual(['ink-woven', 'ink-chaotic', 'plain', 'blueprint']);
  });
  test('aller-retour', () => {
    for (const style of STYLE_IDS) for (const grid of ['none', 'square', 'hex'] as const) {
      const o = { style, rockTone: true, grid, gridLine: 'dashes' as const };
      expect(renderFromQuery(renderToQuery(o))).toEqual(o);
    }
  });
  test.each([['style=foo', 'style', 'ink-woven'], ['rock=2', 'rockTone', false], ['grid=tri', 'grid', 'square'], ['gline=x', 'gridLine', 'dots']])(
    'URL trafiquée %s', (q, key, v) => { expect(renderFromQuery(q)[key as keyof RenderOptions]).toBe(v); });
});
