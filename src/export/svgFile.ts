import { renderLevel } from '../render/svg';
import type { ExportContext } from './pdf';

/** SVG du cadre complet, 100 px par case, police des numéros embarquée. */
export function exportSvg(ctx: ExportContext): Blob {
  const svg = renderLevel(ctx.level, ctx.params.seed, ctx.render, { pxPerCell: 100, embedFont: true, retouches: ctx.retouches });
  return new Blob([svg], { type: 'image/svg+xml' });
}
