import { debrisFactor, debrisSvg } from '../parts/debris';
import { rockCells, wovenHatchD } from '../parts/hatching';
import { rockToneSvg } from '../parts/rockTone';
import { HATCH_INK } from './inkChaotic';
import type { RenderStyle } from './index';

/** Encre tissée : tuiles de traits parallèles jointives, roche pleine entre les salles, bord extérieur irrégulier. */
export const inkWoven: RenderStyle = {
  id: 'ink-woven',
  palette: { ink: '#000000', paper: '#ffffff', rock: '#c9c9c9', grid: '#444444' },
  wall: { width: 0.3, jitter: 0.09 },
  decorStroke: 0.06,
  layers(ctx) {
    const cells = rockCells(ctx.geom, 'ink-woven', ctx.rng.fork('rock'));
    const tone = ctx.options.rockTone ? rockToneSvg(cells) : '';
    const d = wovenHatchD(cells, ctx.seed, ctx.rng.fork('hatch'));
    const hatch = d ? `<path class="hatch" d="${d}" fill="none" stroke="${HATCH_INK}" stroke-width="0.085" stroke-linecap="round"/>` : '';
    return tone + hatch;
  },
  overlay(ctx) {
    return ctx.options.state === 'bare' ? '' : debrisSvg(ctx.level, ctx.geom, ctx.rng.fork('debris'), HATCH_INK, debrisFactor(ctx.options.state));
  },
};
