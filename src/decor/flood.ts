import { pointKey, type Point } from '../core/geometry';
import type { Level } from '../core/model';
import { shapeCells } from '../core/shapes';
import { floorOwners } from './openings';

/** Palier d'eau de l'état Inondé : 0 sec, 1 flaques, 2 eau peu profonde, 3 noyé. */
export type FloodTier = 0 | 1 | 2 | 3;

/** Paliers de l'état Inondé : un par salle (`rooms`, par id) et un par couloir ou boyau (`corridors`, par id). */
export interface FloodLevels {
  rooms: Map<number, FloodTier>;
  corridors: Map<number, FloodTier>;
}

/**
 * Seuils des paliers 1, 2 et 3, en part de la distance moyenne de la salle la plus éloignée (valeurs de départ,
 * spec lieux et états §7 : flaques près de l'entrée, eau peu profonde, salles noyées au fond).
 */
const TIER_STEPS: readonly [number, number, number] = [0.15, 0.42, 0.7];

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Distance de marche (en cases, par le sol) de chaque case depuis l'entrée : porte extérieure et salle d'entrée. */
function walkDistances(level: Level, floor: ReadonlyMap<string, number>): Map<string, number> {
  let start: Point[] = [
    ...level.doors.filter((d) => d.outside).map((d) => d.at),
    ...level.rooms.filter((r) => r.role === 'entrance').flatMap((r) => shapeCells(r.shape)),
  ];
  if (start.length === 0 && level.rooms.length > 0) {
    const first = [...level.rooms].sort((a, b) => a.depth - b.depth || a.id - b.id)[0]!;
    start = shapeCells(first.shape);
  }
  const dist = new Map<string, number>(start.map((c) => [pointKey(c), 0]));
  const queue = [...start];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]!;
    const d = dist.get(pointKey(c))!;
    for (const [dx, dy] of N4) {
      const q = { x: c.x + dx, y: c.y + dy }, k = pointKey(q);
      if (!floor.has(k) || dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push(q);
    }
  }
  return dist;
}

/**
 * Paliers de l'état Inondé (spec lieux et états §7 « Eau ») : la profondeur suit la distance de marche depuis
 * l'entrée. Chaque salle et chaque couloir prend la distance moyenne de ses cases, rapportée à celle de la salle
 * la plus éloignée (`t`, de 0 à 1 ; au-delà pour un couloir plus loin encore), puis le palier des seuils
 * `TIER_STEPS` : le niveau est uniforme dans une salle, les paliers croissent avec la distance, l'entrée est sèche
 * et les salles du fond sont noyées. La cour d'un U, hors du souterrain, reste sèche. Aucun tirage ; le
 * placement l'ignore (spec §11 point 4).
 */
export function floodLevels(level: Level): FloodLevels {
  const floor = floorOwners(level);
  const dist = walkDistances(level, floor);
  const mean = (cells: readonly Point[]) => cells.reduce((s, c) => s + (dist.get(pointKey(c)) ?? 0), 0) / Math.max(1, cells.length);
  const rooms = level.rooms.filter((r) => !r.court).map((r) => [r.id, mean(shapeCells(r.shape))] as const);
  const corridors = level.corridors.map((c) => [c.id, mean(c.cells)] as const);
  const far = Math.max(1e-9, ...rooms.map(([, d]) => d));
  const tier = (d: number): FloodTier => {
    const t = d / far;
    return t >= TIER_STEPS[2] ? 3 : t >= TIER_STEPS[1] ? 2 : t >= TIER_STEPS[0] ? 1 : 0;
  };
  const out: FloodLevels = { rooms: new Map(), corridors: new Map() };
  for (const r of level.rooms) if (r.court) out.rooms.set(r.id, 0);
  for (const [id, d] of rooms) out.rooms.set(id, tier(d));
  for (const [id, d] of corridors) out.corridors.set(id, tier(d));
  return out;
}

/**
 * Cases mouillées de l'état Inondé, avec leur palier (1 à 3) : les cases d'une salle ou d'un couloir prennent
 * son palier (une case de plusieurs couloirs, le plus bas) ; une porte, le plus bas des paliers des cases qui la
 * touchent. Les cases de `exclude` (eau propre au lieu, déjà dessinée) n'en font pas partie.
 */
export function floodCells(level: Level, levels: FloodLevels, exclude: ReadonlySet<string>): Map<string, 1 | 2 | 3> {
  const tiers = new Map<string, FloodTier>();
  for (const r of level.rooms) {
    const t = levels.rooms.get(r.id) ?? 0;
    for (const c of shapeCells(r.shape)) tiers.set(pointKey(c), t);
  }
  const inRoom = new Set(tiers.keys());
  for (const cor of level.corridors) {
    const t = levels.corridors.get(cor.id) ?? 0;
    for (const c of cor.cells) {
      const k = pointKey(c), prev = tiers.get(k);
      if (inRoom.has(k)) continue;
      tiers.set(k, prev === undefined ? t : (Math.min(prev, t) as FloodTier));
    }
  }
  for (const d of level.doors) {
    const k = pointKey(d.at);
    if (tiers.has(k)) continue;
    const around = N4.map(([dx, dy]) => tiers.get(`${d.at.x + dx},${d.at.y + dy}`)).filter((t): t is FloodTier => t !== undefined);
    tiers.set(k, around.length > 0 ? (Math.min(...around) as FloodTier) : 0);
  }
  const out = new Map<string, 1 | 2 | 3>();
  for (const [k, t] of tiers) if (t > 0 && !exclude.has(k)) out.set(k, t as 1 | 2 | 3);
  return out;
}
