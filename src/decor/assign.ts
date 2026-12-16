import { pointKey, type Rect } from '../core/geometry';
import type { Level, Room } from '../core/model';
import { Rng } from '../core/rng';
import { shapeCells } from '../core/shapes';
import { floorOwners } from './openings';
import type { Placement, RoomFunction, Theme } from './types';

const PASSES: readonly Placement[] = ['G', 'F', 'E', 'P'];

interface Info {
  room: Room;
  area: number;
}

/** Liste retenue (spec §5.1) : les N premières, puis les fonctions répétables en boucle. */
function pickList(theme: Theme, n: number): RoomFunction[] {
  const all = theme.functions;
  if (n <= all.length) return all.slice(0, n);
  const out = [...all];
  const repeatable = all.filter((f) => f.repeat);
  if (repeatable.length === 0) throw new Error(`Thème ${theme.id} : aucune fonction répétable pour ${n} salles`);
  for (let i = 0; out.length < n; i++) out.push(repeatable[i % repeatable.length]!);
  return out;
}

/** Meilleur candidat selon un comparateur (négatif : a avant b) ; égalité totale ⇒ plus petite id. */
function best(pool: readonly Info[], cmp: (a: Info, b: Info) => number): Info {
  return pool.reduce((a, b) => {
    const c = cmp(a, b);
    return c < 0 || (c === 0 && a.room.id < b.room.id) ? a : b;
  });
}

const bigFirst = (a: Info, b: Info): number => Number(!!b.room.big) - Number(!!a.room.big);

/** Les « tiers » (G+F, P, F+P) se calculent sur les salles encore libres à cette passe. */
function choose(marker: Placement, fn: RoomFunction, free: readonly Info[]): Info {
  switch (marker) {
    case 'G': {
      let pool = free;
      if (fn.place.includes('F')) {
        const k = Math.max(1, Math.ceil(free.length / 3));
        const sorted = [...free].sort((a, b) => b.room.depth - a.room.depth || a.room.id - b.room.id);
        pool = sorted.slice(0, k);
      }
      return best(pool, (a, b) => bigFirst(a, b) || b.area - a.area);
    }
    case 'F':
      if (fn.place.includes('P')) {
        const k = Math.max(1, Math.ceil(free.length / 3));
        const small = [...free].sort((a, b) => a.area - b.area || a.room.id - b.room.id).slice(0, k);
        return best(small, (a, b) => b.room.depth - a.room.depth || a.area - b.area);
      }
      return best(free, (a, b) => bigFirst(a, b) || b.room.depth - a.room.depth || b.area - a.area);
    case 'E':
      return best(free, (a, b) =>
        Number(b.room.role === 'entrance') - Number(a.room.role === 'entrance') || a.room.depth - b.room.depth);
    case 'P': {
      const k = Math.max(1, Math.ceil(free.length / 3));
      const small = [...free].sort((a, b) => a.area - b.area || a.room.id - b.room.id).slice(0, k);
      return best(small, (a, b) => b.room.depth - a.room.depth || a.area - b.area);
    }
  }
}

/**
 * Attribue une fonction à chaque salle (spec §5) ; les retouches `overrides` imposent la leur ensuite. Les
 * galeries et les cages d'escalier d'un plan symétrique n'en reçoivent aucune (ni retouche) : ni recette, ni eau
 * de recette, ni menu. `stairRooms` (spec multi-niveaux §6.2) : salles qui ouvrent sur un escalier descendant
 * (`stairRooms`) ; chacune reçoit en priorité une fonction préférée du lieu (`Theme.stairFunctions`) encore libre.
 * Si chacune en a déjà une par le tirage ordinaire, ou sans préférence, l'attribution est exactement celle d'avant.
 */
export function assignFunctions(
  level: Level,
  theme: Theme,
  seed: string,
  overrides?: ReadonlyMap<number, string>,
  stairRooms: readonly number[] = [],
): Map<number, string> {
  const infos: Info[] = level.rooms.filter((room) => !room.gallery && !room.court && !room.stairs).map((room) => ({ room, area: shapeCells(room.shape).length }));
  const fns = pickList(theme, infos.length);
  let result = assignWith(infos, fns, seed, new Map());
  const prefs = theme.stairFunctions ?? [];
  const targets = [...new Set(stairRooms)].sort((a, b) => a - b).filter((id) => infos.some((i) => i.room.id === id));
  if (prefs.length > 0 && targets.some((id) => !prefs.includes(result.get(id)!))) {
    result = assignWith(infos, fns, seed, stairPins(theme, fns, targets, result));
  }
  for (const [id, fnId] of overrides ?? []) if (result.has(id)) result.set(id, fnId);
  return result;
}

/**
 * Fonctions imposées aux salles d'escalier (indice dans la liste retenue ⇒ salle) : une salle qui a déjà une
 * fonction préférée la garde ; sinon la première fonction préférée encore libre de la liste. Une fonction préférée
 * absente de la liste y remplace la dernière fonction non imposée et non préférée (une fonction non répétable
 * n'est donnée qu'une fois). `fns` est modifiée en conséquence.
 */
function stairPins(theme: Theme, fns: RoomFunction[], rooms: readonly number[], drawn: ReadonlyMap<number, string>): Map<number, number> {
  const prefs = theme.stairFunctions!;
  const pins = new Map<number, number>();
  const freeIndex = (id: string) => fns.findIndex((fn, i) => fn.id === id && !pins.has(i));
  const used = (id: string) => [...pins.keys()].some((i) => fns[i]!.id === id);
  for (const room of rooms) {
    const own = drawn.get(room)!;
    let i = prefs.includes(own) ? freeIndex(own) : -1;
    for (const p of prefs) if (i < 0) i = freeIndex(p);
    if (i < 0) {
      const fn = prefs.map((p) => theme.functions.find((x) => x.id === p)).find((x) => x && (x.repeat || !used(x.id)));
      let last = fns.length - 1;
      while (last >= 0 && (pins.has(last) || prefs.includes(fns[last]!.id))) last--;
      if (fn && last >= 0) {
        fns[last] = fn;
        i = last;
      }
    }
    if (i >= 0) pins.set(i, room);
  }
  return pins;
}

/** Attribution des fonctions `fns` aux salles `infos`, les fonctions `pins` (indice ⇒ salle) étant imposées. */
function assignWith(infos: readonly Info[], fns: readonly RoomFunction[], seed: string, pins: ReadonlyMap<number, number>): Map<number, string> {
  const result = new Map<number, string>();
  const free = new Set(infos);
  const done = new Set<number>();
  for (const [i, roomId] of pins) {
    free.delete(infos.find((x) => x.room.id === roomId)!);
    done.add(i);
    result.set(roomId, fns[i]!.id);
  }

  for (const marker of PASSES) {
    fns.forEach((fn, i) => {
      if (done.has(i) || PASSES.find((m) => fn.place.includes(m)) !== marker) return;
      const info = choose(marker, fn, [...free]);
      free.delete(info);
      done.add(i);
      result.set(info.room.id, fn.id);
    });
  }

  const rng = new Rng(seed).fork('decor').fork('functions');
  const rest = rng.shuffle([...free].sort((a, b) => a.room.id - b.room.id));
  fns.forEach((fn, i) => {
    if (!done.has(i)) result.set(rest.shift()!.room.id, fn.id);
  });
  return result;
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * Salles qui ouvrent sur les zones d'escalier `zones` (spec multi-niveaux §6.2) : la salle qui contient le centre de
 * la zone ; pour une cage d'escalier, les salles de l'autre côté de ses ouvertures (porte franchie). Galeries, cour
 * et cages exclues. Triées.
 */
export function stairRooms(level: Level, zones: readonly Rect[]): number[] {
  const owners = floorOwners(level);
  const doors = new Set(level.doors.map((d) => pointKey(d.at)));
  const byId = new Map(level.rooms.map((r) => [r.id, r]));
  const ordinary = (id: number | undefined) => {
    const r = id === undefined ? undefined : byId.get(id);
    return r && !r.gallery && !r.court && !r.stairs ? r.id : undefined;
  };
  const out = new Set<number>();
  for (const z of zones) {
    const room = byId.get(owners.get(pointKey({ x: z.x + Math.floor(z.w / 2), y: z.y + Math.floor(z.h / 2) })) ?? -1);
    if (!room) continue;
    if (!room.stairs) {
      const id = ordinary(room.id);
      if (id !== undefined) out.add(id);
      continue;
    }
    for (const c of shapeCells(room.shape)) {
      for (const [dx, dy] of N4) {
        let q = { x: c.x + dx, y: c.y + dy };
        if (owners.get(pointKey(q)) === room.id) continue;
        if (doors.has(pointKey(q))) q = { x: q.x + dx, y: q.y + dy };
        const id = ordinary(owners.get(pointKey(q)));
        if (id !== undefined) out.add(id);
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}
