import type { Band } from '../gen/building/footprint';
import type { Point, Rect, Side } from './geometry';

export type RoomRole = 'entrance' | 'normal';
/** Forme d'une salle, dans son rectangle englobant `rect` (en cases). */
export type RoomShape =
  | { kind: 'rect'; rect: Rect }
  | { kind: 'round'; rect: Rect } // carré d×d, d ∈ {7,9}
  | { kind: 'octagon'; rect: Rect; cut: number } // carré, coins retirés en escalier de `cut` cases
  | { kind: 'ell'; rect: Rect; notch: Rect } // encoche retirée dans un coin
  | { kind: 'cross'; rect: Rect; notch: { w: number; h: number } } // quatre encoches de coin
  | { kind: 'cave'; rect: Rect; cells: Point[] }; // grotte ou zone : cases absolues triées (y, x), 4-connexes
/** Genres de forme taillée (tous sauf la grotte). */
export type CarvedShapeKind = Exclude<RoomShape['kind'], 'cave'>;
/**
 * Types de portes. `barricade` (passage scellé, sans porte) et `none` (emplacement de passage vide)
 * ne servent qu'aux emplacements de passage (3b §7).
 */
export type DoorKind = 'normal' | 'locked' | 'secret' | 'portcullis' | 'arch' | 'barricade' | 'none';
/** Pourcentages (entiers 0–100, somme ≤ 100) de portes intérieures de chaque type ; le reste est normal (§7.2). */
export type DoorMix = { locked: number; secret: number; portcullis: number; arch: number };

export type EntrancePosition = 'edge-n' | 'edge-s' | 'edge-e' | 'edge-w' | 'edge-any' | 'center';

export interface GenerationParams {
  seed: string;
  roomCount: number;
  connectionPreference: 'corridor' | 'direct';
  corridorCount: 'auto' | number;
  entrance: EntrancePosition;
  loopRate: number;
  /** Formes des salles : rectangles seuls, formes variées (§5.1), ou modes de grotte (3b §5). */
  roomShapes: 'rect' | 'varied' | 'caves' | 'cavern' | 'mixed';
  /** Salles rondes : auto (0 en rect, tirage en varied) ou nombre imposé (§5.4). */
  roundRooms: 'auto' | number;
  /** Types de portes, tirés après le plan (§7.2). */
  doorMix: DoorMix;
  /** Part (0–100) des boyaux et couloirs qui reçoivent une porte de passage (3b §7.3). */
  passageDoors: number;
  /** Nombre de grandes salles (0–3) et leur taille (3b §5.7). */
  bigRooms: number;
  bigRoomSize: 'large' | 'xlarge';
  /** Plan symétrique (bâtiment) ; ignoré hors modes rect et varied. */
  symmetric: boolean;
  /** Emprise du bâtiment symétrique ; `auto` : tirée au hasard. */
  footprint: Footprint;
}

export type Footprint = 'auto' | 'rect' | 't' | 'cross' | 'u';

/** Modes de grotte (3b §5) : Grottes, Caverne, Mixte. */
export const CAVE_MODES: ReadonlySet<GenerationParams['roomShapes']> = new Set(['caves', 'cavern', 'mixed']);

export type GenerationWarning =
  | { code: 'rooms-short'; placed: number; requested: number }
  | { code: 'corridors-off'; actual: number; target: number }
  | { code: 'round-short'; placed: number; requested: number }
  | { code: 'secret-short'; placed: number; requested: number }
  | { code: 'big-short'; placed: number; requested: number }
  /** Niveau d'une pile produit par la génération de secours : ses escaliers n'ont pas pu être respectés autrement. */
  | { code: 'stair-fallback' };

export interface Dungeon {
  generatorVersion: number;
  params: GenerationParams;
  levels: Level[];
  warnings: GenerationWarning[];
}

export interface Level {
  index: number;
  bounds: Rect;
  rooms: Room[];
  corridors: Corridor[];
  doors: Door[];
  connections: Connection[];
  /**
   * Vides d'un plan symétrique, sans sol : massif plein (dessiné), `void` (vide sans explication : rien de
   * dessiné, roche pleine) ; absent pour les autres plans. Les cages d'escalier sont des
   * salles (`Room.stairs`).
   */
  features?: { kind: 'solid' | 'void'; rect: Rect }[];
  /**
   * Plan symétrique : bandes de l'emprise (repère canonique), bord d'entrée et position, dans le repère du niveau,
   * du coin (0,0) du plan orienté ; de quoi figer son contour (`contourOf`). Absent pour les autres plans.
   */
  building?: { bands: Band[]; side: Side; origin: Point };
}

export interface Room {
  id: number;
  shape: RoomShape;
  role: RoomRole;
  depth: number;
  /** Grande salle (5a) ; absent pour les salles ordinaires. */
  big?: true;
  /** Galerie d'un plan symétrique (traitée comme une salle) ; absent sinon. */
  gallery?: true;
  /**
   * Cour d'une emprise en U (spec style symétrique §6 ter) : salle d'entrée, nommée « Cour », sans fonction de
   * thème, hors de `roomCount` ; sol extérieur hors du souterrain ; absent sinon.
   */
  court?: true;
  /**
   * Cage d'escalier d'un plan symétrique (spec §6 bis) : petite salle à une porte, escalier dessiné dedans, sans
   * fonction de thème, hors de `roomCount` ; absent sinon.
   */
  stairs?: true;
}

export interface Corridor {
  id: number;
  cells: Point[];
  /** `cave` : boyau sinueux de 1 à 2 cases de large ; absent : couloir ou galerie taillés. */
  style?: 'cave';
}

export interface Door {
  id: number;
  at: Point;
  orientation: 'h' | 'v';
  kind: DoorKind;
  outside?: true;
  /** Type imposé par le plan (porte d'une pièce secrète d'un plan symétrique) : le tirage des types le garde. */
  forced?: 'secret';
  /** Emplacement de passage (3b §7) et largeur du passage ; absent pour une porte de salle. */
  passage?: { width: number };
}

export interface Connection {
  id: number;
  a: number;
  b: number;
  via:
    | { kind: 'direct'; door: number }
    | { kind: 'corridor'; corridor: number; doors: [number, number] }
    /** Deux zones contiguës d'une même grotte ou caverne, sans mur ni porte. */
    | { kind: 'open' }
    /** Boyau (corridor `cave`) qui touche directement ses deux salles. */
    | { kind: 'tunnel'; corridor: number }
    /** Galerie taillée : porte de salle côté salle taillée, débouche librement côté grotte. */
    | { kind: 'gallery'; corridor: number; door: number };
  isLoop: boolean;
}
