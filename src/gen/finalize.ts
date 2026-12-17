import type { Connection, Corridor, Door, Dungeon, GenerationParams, GenerationWarning, Level, Room } from '../core/model';
import { GENERATOR_VERSION } from '../core/version';
import { adjacency } from './graph';
import type { Draft, DraftDoor } from './layout';

/** Transforme un plan intermédiaire en modèle final : profondeur, numérotation et identifiants (§5.5, étape 5). */
export function finalize(draft: Draft, params: GenerationParams, warnings: GenerationWarning[]): Dungeon {
  const n = draft.rooms.length;
  // Parcours en largeur depuis l'entrée (clé 0), voisins par clé croissante.
  const adj = adjacency(n, draft.connections);
  const depthByKey: number[] = new Array<number>(n).fill(-1);
  const order: number[] = [0];
  depthByKey[0] = 0;
  for (let head = 0; head < order.length; head++) {
    const u = order[head] as number;
    for (const v of adj[u] ?? []) {
      if (depthByKey[v] === -1) {
        depthByKey[v] = (depthByKey[u] as number) + 1;
        order.push(v);
      }
    }
  }
  if (order.length !== n) throw new Error('finalize: salle inaccessible depuis l\'entrée');

  const idByKey: number[] = new Array<number>(n).fill(0);
  order.forEach((key, i) => (idByKey[key] = i + 1));
  const bigKeys = new Set(draft.bigRooms ?? []);
  const rooms: Room[] = order.map((key, i) => {
    const r = draft.rooms[key];
    if (!r) throw new Error(`finalize: salle ${key} absente`);
    const room: Room = { id: i + 1, shape: r.shape, role: r.isEntrance ? 'entrance' : 'normal', depth: depthByKey[key] as number };
    if (bigKeys.has(key)) room.big = true;
    if (r.gallery) room.gallery = true;
    if (r.court) room.court = true;
    if (r.stairs) room.stairs = true;
    return room;
  });

  const doors: Door[] = [];
  const corridors: Corridor[] = [];
  const connections: Connection[] = [];
  const addDoor = (d: DraftDoor | undefined): number => {
    if (!d) throw new Error('finalize: porte manquante');
    const door: Door = { id: doors.length + 1, at: d.at, orientation: d.orientation, kind: d.forced ?? 'normal' };
    if (d.outside) door.outside = true;
    if (d.forced) door.forced = d.forced;
    doors.push(door);
    return door.id;
  };
  for (const c of draft.connections) {
    const a = idByKey[c.a] as number;
    const b = idByKey[c.b] as number;
    const id = connections.length + 1;
    if (c.kind === 'direct') {
      connections.push({ id, a, b, via: { kind: 'direct', door: addDoor(c.doors[0]) }, isLoop: c.isLoop });
    } else if (c.kind === 'open') {
      connections.push({ id, a, b, via: { kind: 'open' }, isLoop: c.isLoop });
    } else {
      if (!c.corridor) throw new Error('finalize: couloir manquant');
      const corridor: Corridor = { id: corridors.length + 1, cells: c.corridor };
      if (c.corridorStyle) corridor.style = c.corridorStyle;
      corridors.push(corridor);
      if (c.kind === 'tunnel') {
        connections.push({ id, a, b, via: { kind: 'tunnel', corridor: corridor.id }, isLoop: c.isLoop });
      } else if (c.kind === 'gallery') {
        connections.push({ id, a, b, via: { kind: 'gallery', corridor: corridor.id, door: addDoor(c.doors[0]) }, isLoop: c.isLoop });
      } else {
        const doorA = addDoor(c.doors[0]);
        const doorB = addDoor(c.doors[1]);
        connections.push({ id, a, b, via: { kind: 'corridor', corridor: corridor.id, doors: [doorA, doorB] }, isLoop: c.isLoop });
      }
    }
  }
  // La porte extérieure prend l'identifiant qui suit les portes des connexions (aucune hors du rez-de-chaussée).
  if (draft.entranceDoor.outside) addDoor(draft.entranceDoor);

  const level: Level = { index: 0, bounds: draft.bounds, rooms, corridors, doors, connections };
  if (draft.features) level.features = draft.features.map((f) => ({ kind: f.kind, rect: { ...f.rect } }));
  if (draft.building) {
    level.building = { bands: draft.building.bands.map((b) => ({ ...b })), side: draft.building.side, origin: { x: draft.bounds.x, y: draft.bounds.y } };
  }
  return { generatorVersion: GENERATOR_VERSION, params, levels: [level], warnings };
}
