import type { GenerationParams } from '../core/model';
import type { Rng } from '../core/rng';
import type { Draft } from './layout';
import type { LevelConstraints } from './level';

/**
 * Génération de secours d'un niveau (spec multi-niveaux §5.4) : une salle sur chaque zone imposée, d'autres salles
 * dans le contour, le tout relié par des couloirs ; réussit toujours. Plan dans le repère commun.
 */
export function fallbackLevel(_params: GenerationParams, _c: LevelConstraints, _rng: Rng): Draft {
  throw new Error('fallback: non implémenté');
}
