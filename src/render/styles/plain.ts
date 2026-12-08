import { f } from '../fmt';
import { rockToneSvg } from '../parts/rockTone';
import { rockCellsAt, type RenderStyle } from './index';

/** Sobre : sol blanc, murs fins, bande de roche d'une case en aplat gris clair. */
export const plainStyle: RenderStyle = {
  id: 'plain',
  palette: { ink: '#000000', paper: '#ffffff', rock: '#e4e4e4', grid: '#555555' },
  wall: { width: 0.15, jitter: 0 },
  layers(ctx) {
    const band = rockCellsAt(ctx.geom, 1);
    if (ctx.options.rockTone) return rockToneSvg(band);
    let d = '';
    for (const { x, y } of band) d += `M${f(x)} ${f(y)}h1v1h-1z`;
    return d ? `<path class="rock-band" d="${d}" fill="${this.palette.rock}"/>` : '';
  },
};
