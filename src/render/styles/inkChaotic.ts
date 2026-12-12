import { debrisFactor, debrisSvg } from '../parts/debris';
import { chaoticHatchD, rockCells } from '../parts/hatching';
import { rockToneSvg } from '../parts/rockTone';
import type { RenderStyle } from './index';

/** Hachures : traits légèrement plus clairs que les murs, comme sur le prototype. */
export const HATCH_INK = '#111111';

/** Encre chaotique : paquets de traits en désordre sur une bande de roche de 1 à 2 cases. */
export const inkChaotic: RenderStyle = {
  id: 'ink-chaotic',
  palette: { ink: '#000000', paper: '#ffffff', rock: '#c9c9c9', grid: '#444444' },
  wall: { width: 0.3, jitter: 0.09 },
  decorStroke: 0.06,
  layers(ctx) {
    const cells = rockCells(ctx.geom, 'ink-chaotic', ctx.rng.fork('rock'));
    const tone = ctx.options.rockTone ? rockToneSvg(cells) : '';
    const d = chaoticHatchD(cells, ctx.rng.fork('hatch'));
    const hatch = d ? `<path class="hatch" d="${d}" fill="none" stroke="${HATCH_INK}" stroke-width="0.055" stroke-linecap="round"/>` : '';
    return tone + hatch;
  },
  overlay(ctx) {
    return ctx.options.state === 'bare' ? '' : debrisSvg(ctx.level, ctx.geom, ctx.rng.fork('debris'), HATCH_INK, debrisFactor(ctx.options.state));
  },
};
