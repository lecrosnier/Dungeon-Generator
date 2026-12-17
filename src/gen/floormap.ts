import type { Point, Rect } from '../core/geometry';
import { N4 } from './constants';

const EMPTY = 0;
const FLOOR = 1;
const DOOR = 2;

/** Carte d'occupation d'un niveau ; encode la règle d'une case de mur entre deux espaces. */
export class FloorMap {
  readonly bounds: Rect;
  private cells: Uint8Array;

  /**
   * `floorIn` : rectangles hors desquels aucun sol ne se pose (emprise d'un bâtiment) ; les portes, elles, peuvent
   * tomber entre deux (mur entre deux bandes). Absent : toute la carte.
   */
  constructor(bounds: Rect, cells?: Uint8Array, private readonly floorIn?: readonly Rect[]) {
    this.bounds = bounds;
    this.cells = cells ?? new Uint8Array(bounds.w * bounds.h);
  }

  private get(x: number, y: number): number {
    const b = this.bounds;
    if (x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) return EMPTY;
    return this.cells[(y - b.y) * b.w + (x - b.x)] ?? EMPTY;
  }

  private set(p: Point, v: number): void {
    const b = this.bounds;
    if (p.x < b.x || p.y < b.y || p.x >= b.x + b.w || p.y >= b.y + b.h) {
      throw new RangeError(`Point hors limites : ${p.x},${p.y}`);
    }
    this.cells[(p.y - b.y) * b.w + (p.x - b.x)] = v;
  }

  isFloor(p: Point): boolean {
    return this.get(p.x, p.y) === FLOOR;
  }

  isDoor(p: Point): boolean {
    return this.get(p.x, p.y) === DOOR;
  }

  /**
   * Règle unique de pose d'une porte : case vide, jamais une porte, et aucune case 4-voisine
   * qui soit une porte ou du sol, hors les cases `linked` (les deux espaces que la porte relie).
   */
  canPlaceDoor(at: Point, linked: readonly Point[]): boolean {
    if (this.get(at.x, at.y) !== EMPTY) return false;
    for (const n of N4) {
      const q = { x: at.x + n.x, y: at.y + n.y };
      if (linked.some((l) => l.x === q.x && l.y === q.y)) continue;
      if (this.get(q.x, q.y) !== EMPTY) return false;
    }
    return true;
  }

  canPlace(floor: readonly Point[], ownDoors: readonly Point[]): boolean {
    const b = this.bounds;
    for (const d of ownDoors) {
      if (this.get(d.x, d.y) === FLOOR) return false;
    }
    for (const p of floor) {
      if (p.x < b.x + 1 || p.y < b.y + 1 || p.x > b.x + b.w - 2 || p.y > b.y + b.h - 2) return false;
      if (this.get(p.x, p.y) !== EMPTY) return false;
      if (this.floorIn && !this.floorIn.some((r) => p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h)) return false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx !== 0 || dy !== 0) && this.get(p.x + dx, p.y + dy) === FLOOR) return false;
        }
      }
      for (const n of N4) {
        const q = { x: p.x + n.x, y: p.y + n.y };
        if (this.get(q.x, q.y) === DOOR && !ownDoors.some((d) => d.x === q.x && d.y === q.y)) {
          return false;
        }
      }
    }
    return true;
  }

  place(floor: readonly Point[], doors: readonly Point[]): void {
    for (const p of floor) this.set(p, FLOOR);
    for (const d of doors) this.set(d, DOOR);
  }

  clone(): FloorMap {
    return new FloorMap(this.bounds, this.cells.slice(), this.floorIn);
  }
}
