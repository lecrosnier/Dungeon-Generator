import type { StateId, ThemeId } from '../decor/ids';
import type { Band } from '../gen/building/footprint';
import { t } from '../i18n';
import type { Environment } from '../render/options';
import type { Point, Rect, Side } from './geometry';
import type { GenerationParams } from './model';

/**
 * Escalier entre deux niveaux voisins (`lower === upper - 1`). `at` : zones 3×3 réservées dans le repère commun
 * (deux zones en miroir pour l'escalier d'honneur), à la même position sur les deux niveaux. Le mot « passage »
 * désigne déjà les ouvertures de grotte : d'où `Stairway`.
 */
export interface Stairway {
  id: string;
  upper: number;
  lower: number;
  at: Rect[];
  /**
   * L'extrémité du niveau intérieur (le plus proche du rez-de-chaussée, `innerFloor`) a été posée dans son plan
   * existant, qui n'a pas été régénéré depuis : elle n'est pas une ancre de sa génération (spec §5.3, §5.5).
   */
  placed?: true;
  /**
   * Colimaçon d'une Tour de sorcier (spec §6.1 bis) : fixé à la création de l'escalier d'après la forme de son niveau
   * du haut (`stairKind`), jamais recalculé ensuite (§7) ; ses extrémités générées sont des pièces rondes dédiées.
   */
  spiral?: true;
}

/** Zones gardées d'un escalier retiré (une ou deux zones), et s'il était un colimaçon. */
export interface KeptZones {
  at: Rect[];
  spiral?: true;
}

/** Niveau intérieur d'un escalier : celui qui existait quand l'escalier a été créé en ajoutant l'autre. */
export function innerFloor(s: Stairway): number {
  return s.upper <= 0 ? s.upper : s.lower;
}

/**
 * Contour figé d'un niveau contraint par son voisin : bandes d'un bâtiment (`origin` : position, dans le repère
 * commun, du coin (0,0) du plan orienté) ou rectangle de zone d'une grotte. `side` d'une zone : bord d'entrée d'un
 * niveau symétrique tiré dans la zone (hors du rez-de-chaussée), figé quand le contour est écrit (§6.1) ; absent
 * (lien d'avant), il suit le rez-de-chaussée actuel.
 */
export type FrozenContour =
  | { kind: 'bands'; bands: Band[]; side: Side; origin: Point }
  | { kind: 'zone'; rect: Rect; side?: Side };

export interface LevelSpec {
  /** 0 : rez-de-chaussée ; > 0 : étages ; < 0 : sous-sols. */
  floor: number;
  params: GenerationParams;
  /** Réglages d'ambiance propres au niveau ; les autres options de rendu sont communes. */
  ambiance: { theme: ThemeId | 'none'; state: StateId; decor: boolean; environment: Environment };
  /** Retouches (`pil`, `dk`, `fn`) du niveau, en fragment de requête opaque : leur lecture demande le niveau généré. */
  retouchesQuery: string;
  contour?: FrozenContour;
  /**
   * Zones d'escaliers retirés qui étaient des ancres de sa génération : gardées comme ancres pour que son plan ne
   * bouge pas quand on retire un voisin (une zone ou deux par escalier) ; effacées à sa prochaine relance ou au
   * prochain changement de son tracé.
   */
  kept?: KeptZones[];
}

/** Nombre maximal de niveaux d'une pile. */
export const MAX_LEVELS = 5;

/** Niveaux triés du plus haut au plus bas. */
export interface DungeonStack {
  levels: LevelSpec[];
  stairways: Stairway[];
}

export function levelName(floor: number): string {
  if (floor === 0) return t('level.ground');
  return floor > 0 ? t('level.upper', { n: floor }) : t('level.lower', { n: -floor });
}

/** Marque des clés de lien d'un niveau : `` (rez-de-chaussée), `e1`, `s2`… */
export function floorKey(floor: number): '' | `e${number}` | `s${number}` {
  if (floor === 0) return '';
  return floor > 0 ? `e${floor}` : `s${-floor}`;
}

/** Réattribue les lettres A, B, C… aux escaliers, de haut en bas. */
export function stairLetters(stack: DungeonStack): void {
  [...stack.stairways]
    .sort((a, b) => b.upper - a.upper)
    .forEach((s, i) => {
      s.id = String.fromCharCode(65 + i);
    });
}
