import type { Rect } from '../core/geometry';
import { buildGeometry } from '../render/geometry';
import type { RenderOptions } from '../render/options';
import { frameMargin } from '../render/parts/exterior';
import { renderLevel } from '../render/svg';
import type { ExportContext, ExportLevel } from './pdf';

/** Un fichier par niveau (images, plans vectoriels), du plus haut au plus bas. */
export interface LevelFile {
  floor: number;
  blob: Blob;
}

/** Cadre complet d'un niveau, élargi pour le sol extérieur d'un bâtiment, comme le rendu. */
function levelFrame(e: ExportLevel): Rect {
  return buildGeometry(e.level, undefined, frameMargin(e.level, e.render)).frame;
}

/**
 * Cadre commun des images d'un donjon (spec multi-niveaux §11) : le rectangle qui englobe tous les niveaux dans le
 * repère commun ; avec un seul niveau, son cadre.
 */
export function commonFrame(ctx: ExportContext): Rect {
  const frames = ctx.levels.map(levelFrame);
  const x0 = Math.min(...frames.map((r) => r.x)), y0 = Math.min(...frames.map((r) => r.y));
  const x1 = Math.max(...frames.map((r) => r.x + r.w)), y1 = Math.max(...frames.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * SVG d'un niveau dessiné sur le cadre `frame` (papier, roche et sol extérieur le couvrent en entier), police des
 * numéros embarquée (images et plans vectoriels).
 */
export function levelImageSvg(e: ExportLevel, frame: Rect, pxPerCell: number, render: RenderOptions = e.render): string {
  return renderLevel(e.level, e.params.seed, render, { frame, pxPerCell, embedFont: true, retouches: e.retouches, stairs: e.stairs });
}
