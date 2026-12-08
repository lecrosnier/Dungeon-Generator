import type { Point, Rect } from './geometry';

export type RoomRole = 'entrance' | 'normal';
export type RoomShape = { kind: 'rect'; rect: Rect };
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
