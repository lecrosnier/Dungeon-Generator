import { describe, expect, test } from 'vitest';
import { DEFAULT_RENDER, normalizeRender, renderFromQuery, renderToQuery, STYLE_IDS, type RenderOptions } from '../src/render/options';

describe('options de rendu', () => {
  test('défauts', () => {
    expect(renderFromQuery('')).toEqual({ style: 'ink-woven', rockTone: false, grid: 'square', gridLine: 'dots', zoneBounds: 'discreet', theme: 'none', state: 'active', decor: true, environment: 'underground' });
  });
  test('ordre des styles', () => {
    expect(STYLE_IDS).toEqual(['ink-woven', 'ink-chaotic', 'plain', 'blueprint']);
  });
  test('aller-retour', () => {
    for (const style of STYLE_IDS) for (const grid of ['none', 'square', 'hex'] as const) {
      for (const zoneBounds of ['discreet', 'marked'] as const) {
        const o = { style, rockTone: true, grid, gridLine: 'dashes' as const, zoneBounds, theme: 'none' as const, state: 'active' as const, decor: true, environment: 'underground' as const };
        expect(renderFromQuery(renderToQuery(o))).toEqual(o);
      }
    }
  });
  test.each([['style=foo', 'style', 'ink-woven'], ['rock=2', 'rockTone', false], ['grid=tri', 'grid', 'square'], ['gline=x', 'gridLine', 'dots'], ['zb=2', 'zoneBounds', 'discreet'], ['zb=1', 'zoneBounds', 'marked']])(
    'URL trafiquée %s', (q, key, v) => { expect(renderFromQuery(q)[key as keyof RenderOptions]).toBe(v); });
  test('limites de zone discrètes : clé zb absente (liens de 3a inchangés) ; marquées : zb=1', () => {
    expect(renderToQuery(normalizeRender({}))).toBe('style=ink-woven&rock=0&grid=square&gline=dots');
    expect(renderToQuery(normalizeRender({ zoneBounds: 'marked' }))).toBe('style=ink-woven&rock=0&grid=square&gline=dots&zb=1');
  });
});

describe('thème et état (5a)', () => {
  test('défauts omis de l\'URL', () => {
    const q = renderToQuery(DEFAULT_RENDER);
    expect(q).not.toMatch(/th=|et=/);
    expect(DEFAULT_RENDER.theme).toBe('none');
    expect(DEFAULT_RENDER.state).toBe('active');
  });
  test('aller-retour', () => {
    const o = normalizeRender({ theme: 'sewer', state: 'ruined' });
    expect(renderToQuery(o)).toContain('th=sewer');
    expect(renderToQuery(o)).toContain('et=ruined');
    expect(renderFromQuery(renderToQuery(o))).toEqual(o);
  });
  test('aller-retour th= pour les 12 thèmes (5b)', () => {
    const ids = ['castle', 'crypt', 'sewer', 'cave', 'temple', 'dwarf', 'goblin', 'dragon', 'wizard', 'mine', 'elven', 'flotilla'] as const;
    for (const theme of ids) {
      const o = normalizeRender({ theme });
      expect(renderToQuery(o)).toContain(`th=${theme}`);
      expect(renderFromQuery(renderToQuery(o)).theme).toBe(theme);
    }
    expect(renderFromQuery('th=cavern').theme).toBe('none');
  });
  test('anciens liens et décor', () => {
    expect(renderFromQuery('et=bare')).toMatchObject({ state: 'active', decor: false });
    expect(renderFromQuery('et=classic')).toMatchObject({ state: 'active', decor: true });
    expect(renderFromQuery('th=flotilla&et=blockade')).toMatchObject({ theme: 'flotilla', state: 'active', decor: true });
    expect(renderFromQuery('et=xyz')).toMatchObject({ state: 'active', decor: true });
    expect(renderToQuery(DEFAULT_RENDER)).not.toMatch(/et=|dec=/);
    const o = normalizeRender({ state: 'flooded', decor: false });
    const q = renderToQuery(o);
    expect(q).toContain('et=flooded');
    expect(q).toContain('dec=0');
    expect(renderFromQuery(q)).toEqual(o);
  });
  test('valeurs inconnues', () => {
    const o = renderFromQuery('th=foo&et=x');
    expect(o.theme).toBe('none');
    expect(o.state).toBe('active');
  });
});
