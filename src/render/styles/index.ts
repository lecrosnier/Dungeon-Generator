import type { Level } from '../../core/model';
import type { Rng } from '../../core/rng';
import type { RenderGeometry } from '../geometry';
import type { RenderOptions, StyleId } from '../options';
import { blueprintStyle } from './blueprint';
import { inkChaotic } from './inkChaotic';
import { inkWoven } from './inkWoven';
import { plainStyle } from './plain';

export interface StyleContext {
  level: Level;
  geom: RenderGeometry;
  options: RenderOptions;
  seed: string;
  rng: Rng;
}

export interface StylePalette {
  ink: string;
  paper: string;
  rock: string;
  grid: string;
}

export interface RenderStyle {
  id: StyleId;
  palette: StylePalette;
  /** Murs : épaisseur et amplitude du décalage des sommets (en cases). */
  wall: { width: number; jitter: number };
  /** Épaisseur du trait des objets du décor (5a), en cases. */
  decorStroke: number;
  /** Calques sous le sol (roche grisée, hachures, aplats…). */
  layers(ctx: StyleContext): string;
  /** Dessiné après la grille, avant les murs (débris) ; lit `options.state` (rien sans décor). */
  overlay?(ctx: StyleContext): string;
}

/** Cases de roche à la distance donnée du sol, dans le cadre. */
export function rockCellsAt(geom: RenderGeometry, d: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const { x, y, w, h } = geom.frame;
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (geom.dist(i, j) === d) out.push({ x: i, y: j });
  return out;
}

const STYLES: Record<StyleId, RenderStyle> = {
  'ink-woven': inkWoven,
  'ink-chaotic': inkChaotic,
  plain: plainStyle,
  blueprint: blueprintStyle,
};

export function getStyle(id: StyleId): RenderStyle {
  return STYLES[id];
}
