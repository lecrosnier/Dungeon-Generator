import type { RenderStyle } from './index';

/** Plan bleu : tout le non-sol en bleu uni, sol blanc ; ignore l'option roche grisée. */
export const blueprintStyle: RenderStyle = {
  id: 'blueprint',
  palette: { ink: '#1b3f7a', paper: '#ffffff', rock: '#3d6fb6', grid: '#9db9e0' },
  wall: { width: 0.15, jitter: 0 },
  decorStroke: 0.05,
  layers(ctx) {
    const { x, y, w, h } = ctx.geom.frame;
    return `<rect class="rock" x="${x}" y="${y}" width="${w}" height="${h}" fill="${this.palette.rock}"/>`;
  },
};
