import { pointKey, rectCells, rectInside, type Point, type Rect } from '../core/geometry';
import type { Connection, Door, Level, Room } from '../core/model';
import type { Retouches } from '../core/retouches';
import { Rng } from '../core/rng';
import { buildGeometry } from '../render/geometry';
import type { RenderOptions } from '../render/options';
import type { StairDecor } from '../render/parts/decor';
import { assignFunctions } from './assign';
import { floorOwners } from './openings';
import { RoomPlacer, type PlacedProp } from './place';
import { webLayout } from './webs';
import { flotilla } from './themes/flotilla';
import type { RoomFunction } from './types';

export const SECRET_STORE: RoomFunction = {
  id: 'secret-store', place: [], repeat: false, recipe: [
    { prop: 'chest', rule: 'wall', count: [2, 3], fixedCount: true },
  ],
};

interface SecretStore {
  store: Room;
  door: Door;
  closed: PlacedProp;
  open: PlacedProp;
}

export interface SecretStores {
  level: Level;
  stores: readonly SecretStore[];
  functions: ReadonlyMap<number, string>;
}

const NEIGHBORS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;

/** Emprise du réduit, à une case du magasin pour y poser la porte. */
function extension(rack: PlacedProp): { rect: Rect; at: Point; orientation: Door['orientation']; open: PlacedProp } {
  const { x, y, w, h, rot } = rack;
  const open = { ...rack, prop: 'slid-rack', w: rot % 180 === 0 ? 1 : w, h: rot % 180 === 0 ? h : 1 };
  switch (rot) {
    case 0: return { rect: { x, y: y - 4, w: 3, h: 3 }, at: { x: x + 1, y: y - 1 }, orientation: 'h', open };
    case 90: return { rect: { x: x + w + 1, y, w: 3, h: 3 }, at: { x: x + w, y: y + 1 }, orientation: 'v', open };
    case 180: return { rect: { x, y: y + h + 1, w: 3, h: 3 }, at: { x: x + 1, y: y + h }, orientation: 'h', open };
    case 270: return { rect: { x: x - 4, y, w: 3, h: 3 }, at: { x: x - 1, y: y + 1 }, orientation: 'v', open };
  }
}

/**
 * Calcule les réserves sur le plan public, dans un sous-flux indépendant de l'état.
 * L'extension entière est ajoutée au plan MJ, le plan joueur garde sa géométrie d'origine.
 */
export function secretStores(level: Level, seed: string, render: RenderOptions, retouches: Retouches, stairs?: StairDecor): SecretStores | undefined {
  if (render.theme !== 'flotilla' || !render.decor) return;
  const functions = assignFunctions(level, flotilla, seed, retouches.functions, stairs?.downRooms);
  const shops = level.rooms.filter(r => functions.get(r.id) === 'false-store' && r.shape.kind === 'rect');
  if (shops.length === 0) return;
  const owners = floorOwners(level);
  const blocked = new Set([...(stairs?.keepFree ?? []), ...(level.features?.flatMap(f => rectCells(f.rect).map(pointKey)) ?? [])]);
  const partial = new Set(buildGeometry(level).partialCells.map(pointKey));
  const webs = webLayout(level, seed, partial);
  const cocoons = new Set([...(webs.lair?.cocoons ?? []), ...webs.sheets.flatMap(s => s.cocoons)]
    .map(c => pointKey({ x: Math.floor(c.x), y: Math.floor(c.y) })));
  const rng = new Rng(seed).fork('decor').fork('secret-stores');
  const stores: SecretStore[] = [];
  const connections: Connection[] = [];
  let roomId = Math.max(0, ...level.rooms.map(r => r.id));
  let doorId = Math.max(0, ...level.doors.map(d => d.id));
  let edgeId = Math.max(0, ...level.connections.map(c => c.id));

  for (const shop of shops) {
    const placer = new RoomPlacer(level, shop, rng.fork(`room-${shop.id}`), partial, owners,
      retouches.pillars.includes(shop.id), new Set(), undefined, blocked, { cocoons });
    for (const c of placer.wallCandidates('false-rack')) {
      const closed = { ...c, prop: 'false-rack', roomId: shop.id };
      const { rect, at, orientation, open } = extension(closed);
      if (!rectInside(rect, level.bounds) || owners.has(pointKey(at)) || blocked.has(pointKey(at))) continue;
      const cells = rectCells(rect);
      // Une seule porte, aucun contact de la réserve avec le reste du sol.
      if (cells.some(p => blocked.has(pointKey(p)) || owners.has(pointKey(p))
        || NEIGHBORS.some(([dx, dy]) => owners.has(pointKey({ x: p.x + dx, y: p.y + dy }))))) continue;
      if (NEIGHBORS.filter(([dx, dy]) => owners.has(pointKey({ x: at.x + dx, y: at.y + dy }))).length !== 1) continue;
      if (!placer.tryPlace('false-rack', c)) continue;
      const store: Room = { id: ++roomId, shape: { kind: 'rect', rect }, role: 'normal', depth: shop.depth + 1 };
      const door: Door = { id: ++doorId, at, orientation, kind: 'secret', forced: 'secret' };
      stores.push({ store, door, open, closed });
      connections.push({ id: ++edgeId, a: shop.id, b: store.id, via: { kind: 'direct', door: door.id }, isLoop: false });
      for (const p of cells) owners.set(pointKey(p), store.id);
      owners.set(pointKey(at), -1);
      functions.set(store.id, SECRET_STORE.id);
      break;
    }
  }

  if (stores.length === 0) return;
  return {
    stores, functions, level: {
      ...level,
      rooms: [...level.rooms, ...stores.map(s => s.store)],
      doors: [...level.doors, ...stores.map(s => s.door)],
      connections: [...level.connections, ...connections],
    },
  };
}
