import type { Point, Rect } from './geometry';

export type RoomRole = 'entrance' | 'normal';
/** Forme d'une salle, dans son rectangle englobant `rect` (en cases). */
export type RoomShape =
  | { kind: 'rect'; rect: Rect }
  | { kind: 'round'; rect: Rect } // carré d×d, d ∈ {5,7,9}
  | { kind: 'octagon'; rect: Rect; cut: number } // carré, coins retirés en escalier de `cut` cases
  | { kind: 'ell'; rect: Rect; notch: Rect } // encoche retirée dans un coin
  | { kind: 'cross'; rect: Rect; notch: { w: number; h: number } }; // quatre encoches de coin
export type DoorKind = 'normal' | 'locked' | 'secret' | 'portcullis' | 'arch';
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
  /** Formes des salles : rectangles seuls, ou formes variées (§5.1). */
  roomShapes: 'rect' | 'varied';
  /** Salles rondes : auto (0 en rect, tirage en varied) ou nombre imposé (§5.4). */
  roundRooms: 'auto' | number;
  /** Types de portes, tirés après le plan (§7.2). */
  doorMix: DoorMix;
}

export type GenerationWarning =
  | { code: 'rooms-short'; placed: number; requested: number }
  | { code: 'corridors-off'; actual: number; target: number }
  | { code: 'round-short'; placed: number; requested: number }
  | { code: 'secret-short'; placed: number; requested: number };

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
}

export interface Room {
  id: number;
  shape: RoomShape;
  role: RoomRole;
  depth: number;
}

export interface Corridor {
  id: number;
  cells: Point[];
}

export interface Door {
  id: number;
  at: Point;
  orientation: 'h' | 'v';
  kind: DoorKind;
  outside?: true;
}

export interface Connection {
  id: number;
  a: number;
  b: number;
  via:
    | { kind: 'direct'; door: number }
    | { kind: 'corridor'; corridor: number; doors: [number, number] };
  isLoop: boolean;
}
