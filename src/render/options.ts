import { STATE_IDS, THEME_IDS, type StateId, type ThemeId } from '../decor/ids';

export type StyleId = 'ink-chaotic' | 'ink-woven' | 'plain' | 'blueprint';
export type GridKind = 'none' | 'square' | 'hex';
export type GridLine = 'dots' | 'dashes';
/** Limites de zone (3b §6) : discrètes (défaut) ou marquées, plus visibles mais plus légères que les murs. */
export type ZoneBounds = 'discreet' | 'marked';
/**
 * Environnement d'un plan symétrique (spec style symétrique §6 bis) : souterrain (roche, rendu habituel), herbe,
 * dallage ou terre battue autour du bâtiment ; ignoré pour les autres plans.
 */
export type Environment = 'underground' | 'grass' | 'paving' | 'dirt';
export interface RenderOptions {
  style: StyleId;
  rockTone: boolean;
  grid: GridKind;
  gridLine: GridLine;
  zoneBounds: ZoneBounds;
  /** Thème de décor (5a) ; `none` : aucun décor. */
  theme: ThemeId | 'none';
  state: StateId;
  /** Décor (objets, toiles, effets d'état) ; décoché : plan nu, seule l'eau propre au lieu reste. */
  decor: boolean;
  /** Sol autour d'un bâtiment (plans symétriques seulement). */
  environment: Environment;
}

export const STYLE_IDS: readonly StyleId[] = ['ink-woven', 'ink-chaotic', 'plain', 'blueprint'];
const GRIDS: readonly GridKind[] = ['none', 'square', 'hex'];
const GRID_LINES: readonly GridLine[] = ['dots', 'dashes'];
export const ZONE_BOUNDS: readonly ZoneBounds[] = ['discreet', 'marked'];
export const ENVIRONMENTS: readonly Environment[] = ['underground', 'grass', 'paving', 'dirt'];
/** Valeurs du lien (`env=`) ; le souterrain est omis. */
const ENV_KEYS: Record<Exclude<Environment, 'underground'>, string> = { grass: 'herbe', paving: 'dallage', dirt: 'terre' };

export const DEFAULT_RENDER: RenderOptions = { style: 'ink-woven', rockTone: false, grid: 'square', gridLine: 'dots', zoneBounds: 'discreet', theme: 'none', state: 'active', decor: true, environment: 'underground' };

export function normalizeRender(p: Partial<RenderOptions>): RenderOptions {
  return {
    style: STYLE_IDS.find((s) => s === p.style) ?? DEFAULT_RENDER.style,
    rockTone: typeof p.rockTone === 'boolean' ? p.rockTone : DEFAULT_RENDER.rockTone,
    grid: GRIDS.find((g) => g === p.grid) ?? DEFAULT_RENDER.grid,
    gridLine: GRID_LINES.find((g) => g === p.gridLine) ?? DEFAULT_RENDER.gridLine,
    zoneBounds: p.zoneBounds === 'marked' ? 'marked' : 'discreet',
    theme: THEME_IDS.find((x) => x === p.theme) ?? 'none',
    state: STATE_IDS.find((x) => x === p.state) ?? 'active',
    decor: typeof p.decor === 'boolean' ? p.decor : DEFAULT_RENDER.decor,
    environment: ENVIRONMENTS.find((x) => x === p.environment) ?? 'underground',
  };
}

export function renderToQuery(o: RenderOptions): string {
  const q = new URLSearchParams();
  q.set('style', o.style);
  q.set('rock', o.rockTone ? '1' : '0');
  q.set('grid', o.grid);
  q.set('gline', o.gridLine);
  // omise à sa valeur par défaut : les liens de 3a restent inchangés
  if (o.zoneBounds === 'marked') q.set('zb', '1');
  // omis à leurs valeurs par défaut : les liens existants restent inchangés
  if (o.theme !== 'none') q.set('th', o.theme);
  if (o.state !== 'active') q.set('et', o.state);
  if (!o.decor) q.set('dec', '0');
  if (o.environment !== 'underground') q.set('env', ENV_KEYS[o.environment]);
  return q.toString();
}

export function renderFromQuery(q: string): RenderOptions {
  const sp = new URLSearchParams(q);
  const rock = sp.get('rock');
  const env = sp.get('env');
  const et = sp.get('et');
  return normalizeRender({
    style: sp.get('style') as StyleId,
    rockTone: rock === '1' ? true : rock === '0' ? false : undefined,
    grid: sp.get('grid') as GridKind,
    gridLine: sp.get('gline') as GridLine,
    zoneBounds: sp.get('zb') === '1' ? 'marked' : 'discreet',
    theme: sp.get('th') as ThemeId,
    // anciens liens : `bare` devient En activité sans décor, `classic` et `blockade` (Sous blocus, retiré) En activité
    state: et as StateId,
    decor: et === 'bare' || sp.get('dec') === '0' ? false : undefined,
    environment: (Object.keys(ENV_KEYS) as (keyof typeof ENV_KEYS)[]).find((k) => ENV_KEYS[k] === env),
  });
}
