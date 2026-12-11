import type { GenerationParams } from '../core/model';
import type { Rng } from '../core/rng';

export type ConnectionKind = 'corridor' | 'direct';
/** Liaisons d'un plan intermédiaire : celles des donjons taillés, plus boyau, zones ouvertes et galerie (3b). */
export type DraftLinkKind = ConnectionKind | 'tunnel' | 'open' | 'gallery';

const AUTO_CORRIDOR_PROBABILITY = { corridor: 0.75, direct: 0.25 } as const;
/**
 * Avec une cible, les couloirs sont posés en priorité : ils échouent plus souvent que les connexions
 * directes quand la zone se remplit (repli en direct), et un retard pris en fin de croissance ne se rattrape pas.
 */
const CORRIDOR_FRONT_LOAD = 2;

/**
 * Choisit le type de chaque connexion, en mode auto ou pour viser un nombre de couloirs.
 * Avec une cible, la croissance (arbre) vise `cible − boucles prévues` couloirs, car une boucle relie
 * des salles éloignées et n'est presque jamais directe ; `beginLoops` passe ensuite à la cible entière.
 */
export class KindChooser {
  private readonly rng: Rng;
  private readonly params: GenerationParams;
  private readonly corridorTarget: number | null;
  /** Connexions et couloirs visés pour la phase en cours. */
  private phaseConnections: number;
  private phaseTarget: number | null;
  private phaseStart = 0;
  private recorded = 0;
  private corridors = 0;

  constructor(
    rng: Rng,
    params: GenerationParams,
    plannedConnections: number,
    corridorTarget: number | null,
    plannedLoops = 0,
  ) {
    this.rng = rng;
    this.params = params;
    this.corridorTarget = corridorTarget;
    this.phaseConnections = plannedConnections - plannedLoops;
    this.phaseTarget = corridorTarget === null ? null : Math.max(0, corridorTarget - plannedLoops);
  }

  get corridorsPlaced(): number {
    return this.corridors;
  }

  /** Couloirs manquants pour atteindre la cible (négatif si dépassée) ; null en mode auto. */
  get corridorsNeeded(): number | null {
    return this.corridorTarget === null ? null : this.corridorTarget - this.corridors;
  }

  /** Passe à la phase des boucles : `loops` connexions prévues, la cible entière à compléter. */
  beginLoops(loops: number): void {
    this.phaseStart = this.recorded;
    this.phaseConnections = loops;
    this.phaseTarget = this.corridorTarget;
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
    if (this.phaseTarget === null) return AUTO_CORRIDOR_PROBABILITY[this.params.connectionPreference];
    const remainingCorridors = this.phaseTarget - this.corridors;
    const remainingConnections = this.phaseConnections - (this.recorded - this.phaseStart);
    if (remainingConnections <= 0) return remainingCorridors > 0 ? 1 : 0;
    return Math.min(1, Math.max(0, (remainingCorridors * CORRIDOR_FRONT_LOAD) / remainingConnections));
  }
}
