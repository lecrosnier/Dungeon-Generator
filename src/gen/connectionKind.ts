import type { GenerationParams } from '../core/model';
import type { Rng } from '../core/rng';

export type ConnectionKind = 'corridor' | 'direct';

const AUTO_CORRIDOR_PROBABILITY = { corridor: 0.75, direct: 0.25 } as const;

/** Choisit le type de chaque connexion, en mode auto ou pour viser un nombre de couloirs. */
export class KindChooser {
  private readonly rng: Rng;
  private readonly params: GenerationParams;
  private readonly plannedConnections: number;
  private readonly corridorTarget: number | null;
  private recorded = 0;
  private corridors = 0;

  constructor(rng: Rng, params: GenerationParams, plannedConnections: number, corridorTarget: number | null) {
    this.rng = rng;
    this.params = params;
    this.plannedConnections = plannedConnections;
    this.corridorTarget = corridorTarget;
  }

  get corridorsPlaced(): number {
    return this.corridors;
  }

  /** [type voulu, type de repli]. */
  next(): [ConnectionKind, ConnectionKind] {
    const want: ConnectionKind = this.rng.chance(this.corridorProbability()) ? 'corridor' : 'direct';
    return [want, want === 'corridor' ? 'direct' : 'corridor'];
  }

  record(kind: ConnectionKind): void {
    this.recorded++;
    if (kind === 'corridor') this.corridors++;
  }

  private corridorProbability(): number {
    if (this.corridorTarget === null) return AUTO_CORRIDOR_PROBABILITY[this.params.connectionPreference];
    const remainingCorridors = this.corridorTarget - this.corridors;
    const remainingConnections = this.plannedConnections - this.recorded;
    if (remainingConnections <= 0) return remainingCorridors > 0 ? 1 : 0;
    return Math.min(1, Math.max(0, remainingCorridors / remainingConnections));
  }
}
