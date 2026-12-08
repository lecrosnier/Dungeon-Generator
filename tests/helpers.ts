import { Rng } from '../src/core/rng';
import { normalizeParams } from '../src/core/params';
import type { GenerationParams } from '../src/core/model';
import { KindChooser } from '../src/gen/connectionKind';
import { growLayout, workAreaSide, type Draft } from '../src/gen/layout';

/** Plan intermédiaire (croissance seule) pour une seed et des réglages donnés. */
export function draftFor(seed: string, overrides: Partial<GenerationParams>): Draft {
  const params = normalizeParams({ seed, ...overrides });
  const rng = new Rng(seed).fork('layout');
  const planned = params.roomCount - 1 + Math.round(params.loopRate * params.roomCount);
  const target = params.corridorCount === 'auto' ? null : params.corridorCount;
  const kinds = new KindChooser(rng.fork('kinds'), params, planned, target);
  return growLayout(rng, params, workAreaSide(params.roomCount), kinds);
}

/** Choix des types en mode auto, indépendant de la croissance du plan `d`. */
export function kindsFor(d: Draft): KindChooser {
  return new KindChooser(new Rng('kinds'), normalizeParams({ seed: 'kinds' }), d.connections.length, null);
}
