import type { GenerationParams, RoomShape } from '../core/model';
import type { Rng } from '../core/rng';
import { makeBigShape } from '../core/shapes';
import type { DraftRoom } from './layout';

/** Genres des grandes salles taillées du mode Variées (et du Mixte), équiprobables (3b §5.7). */
const BIG_VARIED_KINDS = ['rect', 'round', 'octagon', 'cross'] as const;
/** Grande grotte des modes de grotte (3b §5.7, forme 5.1 à l'échelle) : rayon moyen et nombre de cases minimal. */
const BIG_CAVE_RADIUS = { large: [6, 7], xlarge: [8, 10] } as const;
export const BIG_CAVE_MIN_CELLS = { large: 100, xlarge: 170 } as const;
/** Part finale de la croissance sur laquelle les grandes salles sont tentées. */
const BIG_SPAN = 1 / 3;

/**
 * Grandes salles (3b §5.7), sur le sous-flux `fork('big')` de la tentative de croissance : n'est créé que si
 * des grandes salles sont demandées, pour que `big=0` ne change aucun plan.
 *
 * Règle de placement (choix du plan) : les grandes salles sont tentées sur les ⌈1/3 × nombre de salles⌉
 * dernières salles de la croissance (au moins autant que de grandes salles demandées), une tentative par
 * salle tant que le quota n'est pas atteint ; chacune est rattachée à la salle posée la plus profonde qui
 * accepte un enfant. Un échec laisse la place à une salle normale.
 */
export class BigRoomPlanner {
  private readonly rng: Rng;
  private readonly requested: number;
  private readonly start: number;
  private readonly size: 'large' | 'xlarge';
  private count = 0;
  /** Dernier indice de salle pour lequel une grande salle a été proposée. */
  private asked = -1;

  constructor(rng: Rng, params: GenerationParams) {
    this.rng = rng;
    this.requested = params.bigRooms;
    this.size = params.bigRoomSize;
    const span = Math.max(Math.ceil(params.roomCount * BIG_SPAN), this.requested);
    this.start = params.roomCount - span;
  }

  /** La croissance demande, avant chaque nouvelle salle (`placedCount` = indice de la salle), si elle doit être grande. */
  wantsBig(placedCount: number): boolean {
    if (this.count >= this.requested || placedCount < Math.max(1, this.start) || placedCount <= this.asked) return false;
    this.asked = placedCount;
    return true;
  }

  /** Salle la plus profonde parmi les candidates (égalité → plus petite clé). */
  pickParent(candidates: readonly DraftRoom[], depthOf: (key: number) => number): DraftRoom {
    let best: DraftRoom | undefined;
    for (const r of candidates) {
      if (!best || depthOf(r.key) > depthOf(best.key) || (depthOf(r.key) === depthOf(best.key) && r.key < best.key)) best = r;
    }
    if (!best) throw new Error('pickParent: aucune salle candidate');
    return best;
  }

  /** Forme d'un essai, en (0,0) : rectangle en mode Rectangulaires ; en Variées, rect/ronde/octogone/croix équiprobables. */
  shape(mode: 'rect' | 'varied'): RoomShape {
    const kind = mode === 'rect' ? 'rect' : this.rng.pick(BIG_VARIED_KINDS);
    return makeBigShape(kind, this.rng, this.size);
  }

  /** Rayon moyen d'une grande grotte (un tirage) : 6–7 cases (grande), 8–10 (très grande). */
  caveRadius(): number {
    const [lo, hi] = BIG_CAVE_RADIUS[this.size];
    return lo + (hi - lo) * this.rng.next();
  }

  /** Nombre de cases minimal d'une grande grotte de la taille demandée. */
  get caveMinCells(): number {
    return BIG_CAVE_MIN_CELLS[this.size];
  }

  /** Enregistre une grande salle posée. */
  accept(): void {
    this.count++;
  }

  placed(): number {
    return this.count;
  }

  /** Flux des tirages de placement des grandes salles (côté, porte, couloir, type de connexion). */
  get stream(): Rng {
    return this.rng;
  }
}
