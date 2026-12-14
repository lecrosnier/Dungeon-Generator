import type { Level, Room } from '../core/model';
import { Rng } from '../core/rng';
import { shapeCells } from '../core/shapes';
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
 * de recette, ni menu.
 */
export function assignFunctions(
  level: Level,
  theme: Theme,
  seed: string,
  overrides?: ReadonlyMap<number, string>,
): Map<number, string> {
  const infos: Info[] = level.rooms.filter((room) => !room.gallery && !room.court && !room.stairs).map((room) => ({ room, area: shapeCells(room.shape).length }));
  const fns = pickList(theme, infos.length);
  const result = new Map<number, string>();
  const free = new Set(infos);
  const done = new Set<number>();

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

  for (const [id, fnId] of overrides ?? []) if (result.has(id)) result.set(id, fnId);
  return result;
}
