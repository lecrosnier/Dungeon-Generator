import { f } from '../fmt';
import { rockToneSvg } from '../parts/rockTone';
import type { RenderGeometry } from '../geometry';
import { rockCellsAt, type RenderStyle } from './index';

/** Sobre : sol blanc, murs fins, bande de roche d'une case en aplat gris clair. */
export const plainStyle: RenderStyle = {
  id: 'plain',
  palette: { ink: '#000000', paper: '#ffffff', rock: '#e4e4e4', grid: '#555555' },
  wall: { width: 0.15, jitter: 0 },
  decorStroke: 0.05,
  layers(ctx) {
    const { geom } = ctx;
    const band = rockCellsAt(geom, 1);
    if (ctx.options.rockTone) return rockToneSvg(band);
    if (geom.organic.size > 0) return organicBand(geom, band, this.palette.rock);
    let d = '';
    for (const { x, y } of band) d += `M${f(x)} ${f(y)}h1v1h-1z`;
    return d ? `<path class="rock-band" d="${d}" fill="${this.palette.rock}"/>` : '';
  },
};

/**
 * Plan avec grottes (3b §6) : la bande suit le contour lissé (trait de 2 cases le long des murs, recouvert
 * côté sol) ; les cases de bande loin des grottes restent des carrés (salles et couloirs taillés).
 */
function organicBand(geom: RenderGeometry, band: readonly { x: number; y: number }[], rock: string): string {
  let d = '';
  for (const { x, y } of band) {
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (geom.organic.has(`${x + dx},${y + dy}`)) { near = true; break; }
    if (!near) d += `M${f(x)} ${f(y)}h1v1h-1z`;
  }
  const walls = geom.contours.map((lp) => `M${lp.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}Z`).join('');
  return (d ? `<path class="rock-band" d="${d}" fill="${rock}"/>` : '')
    + `<path class="rock-band" d="${walls}" fill="none" stroke="${rock}" stroke-width="2" stroke-linejoin="round"/>`;
}
