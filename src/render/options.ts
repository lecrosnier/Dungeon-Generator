export type StyleId = 'ink-chaotic' | 'ink-woven' | 'plain' | 'blueprint';
export type GridKind = 'none' | 'square' | 'hex';
export type GridLine = 'dots' | 'dashes';
export interface RenderOptions {
  style: StyleId;
  rockTone: boolean;
  grid: GridKind;
  gridLine: GridLine;
}

export const STYLE_IDS: readonly StyleId[] = ['ink-woven', 'ink-chaotic', 'plain', 'blueprint'];
const GRIDS: readonly GridKind[] = ['none', 'square', 'hex'];
const GRID_LINES: readonly GridLine[] = ['dots', 'dashes'];

export const DEFAULT_RENDER: RenderOptions = { style: 'ink-woven', rockTone: false, grid: 'square', gridLine: 'dots' };

export function normalizeRender(p: Partial<RenderOptions>): RenderOptions {
  return {
    style: STYLE_IDS.find((s) => s === p.style) ?? DEFAULT_RENDER.style,
    rockTone: typeof p.rockTone === 'boolean' ? p.rockTone : DEFAULT_RENDER.rockTone,
    grid: GRIDS.find((g) => g === p.grid) ?? DEFAULT_RENDER.grid,
    gridLine: GRID_LINES.find((g) => g === p.gridLine) ?? DEFAULT_RENDER.gridLine,
  };
}

export function renderToQuery(o: RenderOptions): string {
  const q = new URLSearchParams();
  q.set('style', o.style);
  q.set('rock', o.rockTone ? '1' : '0');
  q.set('grid', o.grid);
  q.set('gline', o.gridLine);
  return q.toString();
}

export function renderFromQuery(q: string): RenderOptions {
  const sp = new URLSearchParams(q);
  const rock = sp.get('rock');
  return normalizeRender({
    style: sp.get('style') as StyleId,
    rockTone: rock === '1' ? true : rock === '0' ? false : undefined,
    grid: sp.get('grid') as GridKind,
    gridLine: sp.get('gline') as GridLine,
  });
}
