import type { Point, Rect } from './geometry';

export type RoomRole = 'entrance' | 'normal';
/** Forme d'une salle, dans son rectangle englobant `rect` (en cases). Seul `rect` est produit pour l'instant. */
export type RoomShape =
  | { kind: 'rect'; rect: Rect }
  | { kind: 'round'; rect: Rect } // carré d×d, d ∈ {5,7,9}
  | { kind: 'octagon'; rect: Rect; cut: number } // carré, coins retirés en escalier de `cut` cases
  | { kind: 'ell'; rect: Rect; notch: Rect } // encoche retirée dans un coin
  | { kind: 'cross'; rect: Rect; notch: { w: number; h: number } }; // quatre encoches de coin
export type DoorKind = 'normal';

export type EntrancePosition = 'edge-n' | 'edge-s' | 'edge-e' | 'edge-w' | 'edge-any' | 'center';

export interface GenerationParams {
  seed: string;
  roomCount: number;
  connectionPreference: 'corridor' | 'direct';
  corridorCount: 'auto' | number;
  entrance: EntrancePosition;
  loopRate: number;
}

export type GenerationWarning =
  | { code: 'rooms-short'; placed: number; requested: number }
  | { code: 'corridors-off'; actual: number; target: number };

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
