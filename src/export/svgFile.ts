import { commonFrame, levelImageSvg, type LevelFile } from './levels';
import type { ExportContext } from './pdf';

/** Un SVG par niveau, du plus haut au plus bas, 100 px par case, police embarquée, tous sur le cadre commun. */
export function exportSvg(ctx: ExportContext): LevelFile[] {
  const frame = commonFrame(ctx);
  return ctx.levels.map((e) => ({ floor: e.floor, blob: new Blob([levelImageSvg(e, frame, 100)], { type: 'image/svg+xml' }) }));
}
