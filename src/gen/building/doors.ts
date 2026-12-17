import { pointKey, rectCells, type Point, type Rect } from '../../core/geometry';
import type { Rng } from '../../core/rng';
import type { DraftDoor } from '../layout';
import { shapeDoorSlots } from '../../core/shapes';
import { axisShape, type AxisKind } from './axis';
import type { VoidFill } from './cut';

/** Seuil des petites pièces (spec §5.3) : moins de 16 cases. */
export const SMALL_AREA = 16;
/** Deux portes à moins de 3 cases (Tchebychev ≤ 2) sont trop proches (spec §5.3), sauf une porte et son reflet. */
const DOOR_GAP = 2;
/** Arbres d'accès essayés (flux distincts) avant de relâcher l'écart entre portes. */
const TREE_TRIES = 8;
/** Cour d'un U (spec §6 ter) : probabilité d'une paire de portes vers les ailes, prise sur le budget de boucles. */
const COURT_DOOR_PROBABILITY = 0.5;

/**
 * Morceau du plan complet : pièce, galerie, cour d'un U (salle d'entrée, spec §6 ter) ou vide, avec sa position
 * par rapport à l'axe.
 */
export interface Part {
  rect: Rect;
  kind: 'room' | 'gallery' | 'court' | 'void';
  big?: true;
  /** Indice du reflet (lui-même pour une pièce sur l'axe). */
  twin: number;
  /** Pièce secrète : une seule porte, imposée `secret`. */
  secret?: true;
  /** Cage d'escalier : une seule porte, sur une galerie de préférence (spec §6 bis). */
  stairs?: true;
  /** Vide : sa nature. */
  fill?: VoidFill;
  /** Pièce d'axe carrée du mode Variées (rotonde ou octogone) : portes sur ses seuls emplacements. */
  shape?: AxisKind;
}

/** Petite pièce (spec §5.3) : salle latérale de moins de 16 cases (ni galerie, ni grande salle). */
export const isSmall = (p: Part): boolean => p.kind === 'room' && !p.big && p.rect.w * p.rect.h < SMALL_AREA;

interface Candidate {
  a: number;
  b: number;
  door: DraftDoor;
  /** Hors de tout croisement de murs et loin de la porte d'entrée. */
  good: boolean;
}
export interface Link { a: number; b: number; door: DraftDoor; isLoop: boolean }

/**
 * Portes possibles de la moitié gauche et de l'axe (le reste suit par reflet) : case de mur entre deux morceaux,
 * de part et d'autre, ses deux autres voisines en mur. Une porte est « bonne » hors de tout croisement de murs
 * et loin de la porte d'entrée ; `adj` : voisins par une bonne porte. Les portes entre la cour d'un U et une
 * pièce d'aile (`courtSide`) restent à part : jamais dans l'arbre d'accès, seulement en option (spec §6 ter).
 */
export interface DoorGraph {
  parts: readonly Part[];
  X: number;
  byPart: Map<number, Candidate[]>;
  adj: Map<number, Set<number>>;
  courtSide: Candidate[];
}

export function doorGraph(parts: readonly Part[], X: number, entrance: Point): DoorGraph {
  const owner = new Map<string, number>();
  parts.forEach((p, i) => { if (p.kind !== 'void') for (const c of rectCells(p.rect)) owner.set(pointKey(c), i); });
  const own = (x: number, y: number) => owner.get(`${x},${y}`);
  const onAxis = (i: number) => parts[i]!.twin === i;
  const left = (i: number) => parts[i]!.rect.x <= X;

  /**
   * Contre un croisement de murs : de chaque côté, les cases voisines de la porte le long du mur ne sont pas du
   * sol du même morceau. Un côté où le morceau n'a qu'une case le long du mur (bout d'une galerie d'une case)
   * n'est pas regardé : la porte y occupe toute la largeur.
   */
  const againstJunction = (d: DraftDoor): boolean => {
    const along = d.orientation === 'h' ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
    const across = d.orientation === 'h' ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
    return across.some(([sx, sy]) => {
      const o = own(d.at.x + sx!, d.at.y + sy!)!;
      const r = parts[o]!.rect;
      if ((d.orientation === 'h' ? r.w : r.h) === 1) return false;
      return along.some(([dx, dy]) => own(d.at.x + dx! + sx!, d.at.y + dy! + sy!) !== o);
    });
  };

  // Rotonde, octogone : une porte n'est posée que sur un emplacement de porte de la forme.
  const slots = new Map<number, Set<string>>();
  parts.forEach((p, i) => { if (p.shape) slots.set(i, new Set(shapeDoorSlots(axisShape(p.shape, p.rect)).map((d) => pointKey(d.at)))); });
  const byPart = new Map<number, Candidate[]>();
  const adj = new Map<number, Set<number>>();
  const courtSide: Candidate[] = [];
  const isCourt = (i: number) => parts[i]!.kind === 'court';
  const push = (a: number, b: number, door: DraftDoor) => {
    if (!left(a) || !left(b) || door.at.x > X) return;
    if ([a, b].some((i) => slots.has(i) && !slots.get(i)!.has(pointKey(door.at)))) return;
    // Entre deux pièces de l'axe, la porte est sur l'axe : elle est son propre reflet.
    if (onAxis(a) && onAxis(b) && door.at.x !== X) return;
    const c: Candidate = { a, b, door, good: !againstJunction(door) && !tooClose(door.at, [entrance], X) };
    if ((isCourt(a) && !onAxis(b)) || (isCourt(b) && !onAxis(a))) { courtSide.push(c); return; }
    for (const i of [a, b]) (byPart.get(i) ?? byPart.set(i, []).get(i)!).push(c);
    if (c.good) {
      (adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(b);
      (adj.get(b) ?? adj.set(b, new Set()).get(b)!).add(a);
    }
  };
  const xs = parts.flatMap((p) => [p.rect.x, p.rect.x + p.rect.w - 1]);
  const ys = parts.flatMap((p) => [p.rect.y, p.rect.y + p.rect.h - 1]);
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
      if (own(x, y) !== undefined) continue;
      const [w, e, n, s] = [own(x - 1, y), own(x + 1, y), own(x, y - 1), own(x, y + 1)];
      if (w !== undefined && e !== undefined && w !== e && n === undefined && s === undefined) {
        push(w, e, { at: { x, y }, orientation: 'v' });
      }
      if (n !== undefined && s !== undefined && n !== s && w === undefined && e === undefined) {
        push(n, s, { at: { x, y }, orientation: 'h' });
      }
    }
  }
  return { parts, X, byPart, adj, courtSide };
}

/**
 * Morceaux atteints depuis la galerie d'entrée (moitié gauche et axe, portes hors croisement) : `blocked` jamais
 * traversés, `leaves` atteints mais jamais traversés.
 */
export function reach(g: DoorGraph, blocked: ReadonlySet<number>, leaves: ReadonlySet<number>): Set<number> {
  const seen = new Set<number>([0]);
  const queue = [0];
  for (let h = 0; h < queue.length; h++) {
    for (const j of g.adj.get(queue[h]!) ?? []) {
      if (seen.has(j) || blocked.has(j)) continue;
      seen.add(j);
      if (!leaves.has(j)) queue.push(j);
    }
  }
  return seen;
}

/** Trop proche d'une porte posée (sauf de son propre reflet, en face sur l'axe). */
function tooClose(at: Point, placed: readonly Point[], X: number): boolean {
  return placed.some((q) => Math.max(Math.abs(q.x - at.x), Math.abs(q.y - at.y)) <= DOOR_GAP && !(q.x === 2 * X - at.x && q.y === at.y));
}

const mirrorDoor = (d: DraftDoor, X: number): DraftDoor => ({ ...d, at: { x: 2 * X - d.at.x, y: d.at.y } });

/**
 * Portes du bâtiment (spec §5.3). Arbre d'accès : parcours en largeur depuis la galerie d'entrée sur la moitié
 * gauche et l'axe, galeries d'abord ; une porte par nouvelle pièce, puis son reflet. Les petites pièces qui ne
 * sont pas traversantes (et les pièces secrètes) sont des feuilles : une seule porte. Portes à 3 cases au moins
 * les unes des autres (sauf une porte et son reflet), jamais contre un croisement de murs ; si aucun arbre ne
 * passe ainsi, les règles sont relâchées. Puis `loops` portes de boucle environ, en miroir, entre pièces qui ne
 * sont ni petites ni secrètes. La porte d'une pièce secrète est imposée `secret`. Sans arbre strict, null, ou
 * arbre aux règles relâchées si `relax` (`relaxed` vrai). Une petite pièce latérale n'ouvre jamais sur une pièce de
 * l'axe hors de l'axe : le reflet de cette porte ferait une boucle sur sa jumelle. `first` : cage d'arrivée d'un
 * niveau hors du rez-de-chaussée, ouverte la première sur la galerie d'axe (morceau 0) si une porte y passe.
 */
export function placeDoors(
  rng: Rng,
  parts: readonly Part[],
  X: number,
  entrance: Point,
  loops: number,
  relax: boolean,
  first?: number,
): { links: Link[]; reached: Set<number>; relaxed: boolean } | null {
  const g = doorGraph(parts, X, entrance);
  const blocked = new Set<number>();
  const leaves = new Set<number>();
  parts.forEach((p, i) => {
    if (p.kind === 'void') blocked.add(i);
    if (p.secret || p.stairs) leaves.add(i);
  });
  // Petites pièces non traversantes : feuilles, tant que tout le reste reste atteint.
  const all = reach(g, blocked, leaves).size;
  parts.forEach((p, i) => {
    if (p.rect.x > X || !isSmall(p) || p.secret || p.stairs) return;
    leaves.add(i);
    if (reach(g, blocked, leaves).size < all) leaves.delete(i);
  });

  const want = new Set(parts.flatMap((p, i) => (p.kind !== 'void' && p.rect.x <= X ? [i] : [])));
  let tree: ReturnType<typeof accessTree> | null = null;
  for (let k = 0; k < TREE_TRIES && !tree; k++) {
    const t = accessTree(rng.fork(k === 0 ? 'tree' : `tree#${k + 1}`), g, leaves, entrance, false, first);
    if ([...want].every((i) => t.reached.has(i))) tree = t;
  }
  if (!tree && !relax) return null;
  const relaxed = !tree;
  tree ??= accessTree(rng.fork('relaxed'), g, leaves, entrance, true, first);
  const { links, placed, reached } = tree;
  for (const i of [...reached]) reached.add(parts[i]!.twin);
  // cour d'un U : éventuellement une paire de portes vers les ailes, prise sur le budget de boucles
  const court = loops > 0 && g.courtSide.length > 0 ? addCourtDoors(rng.fork('court'), g, links, placed, reached) : 0;
  addLoops(rng.fork('loops'), g, links, placed, reached, loops - court);
  return { links, reached, relaxed };
}

/**
 * Cour d'un U (spec §6 ter) : une fois sur deux, une porte vers une pièce d'aile (ni petite, ni secrète, ni cage
 * d'escalier) et son reflet, aux règles strictes, sans contourner une petite pièce traversante. Renvoie le nombre
 * de portes ajoutées (0 ou 2).
 */
function addCourtDoors(rng: Rng, g: DoorGraph, links: Link[], placed: Point[], reached: ReadonlySet<number>): number {
  if (!rng.chance(COURT_DOOR_PROBABILITY)) return 0;
  const { parts, X } = g;
  for (const c of rng.shuffle(g.courtSide)) {
    const [court, wing] = parts[c.a]!.kind === 'court' ? [c.a, c.b] : [c.b, c.a];
    const p = parts[wing]!;
    if (!reached.has(wing) || isSmall(p) || p.secret || p.stairs || !c.good || tooClose(c.door.at, placed, X)) continue;
    const pair: Link[] = [
      { a: court, b: wing, door: { ...c.door }, isLoop: true },
      { a: court, b: p.twin, door: mirrorDoor(c.door, X), isLoop: true },
    ];
    links.push(...pair);
    if (smallBypassed(parts, links, reached)) {
      links.splice(links.length - 2, 2);
      continue;
    }
    placed.push(pair[0]!.door.at, pair[1]!.door.at);
    return 2;
  }
  return 0;
}

/**
 * Arbre d'accès (parcours en largeur, galeries d'abord). Une cage d'escalier voisine d'une galerie n'est ouverte
 * que depuis une galerie ; si aucune porte n'y passe, elle est ouverte à la fin depuis une autre pièce atteinte.
 * `first` : ouverte avant tout depuis la galerie d'axe (morceau 0), si possible.
 */
function accessTree(rng: Rng, g: DoorGraph, leaves: ReadonlySet<number>, entrance: Point, relaxed: boolean, first?: number) {
  const { parts, X } = g;
  const onAxis = (i: number) => parts[i]!.twin === i;
  const isGallery = (i: number) => parts[i]!.kind === 'gallery';
  const placed: Point[] = [entrance];
  const links: Link[] = [];
  const add = (l: Link) => { links.push(l); placed.push(l.door.at); };
  const reached = new Set<number>([0]);
  const queue = [0];
  /** Ouvre `j` depuis `i` (atteinte) par une porte tirée ; faux si aucune porte ne passe. */
  const open = (i: number, j: number): boolean => {
    const cands = (g.byPart.get(i) ?? []).filter((c) => c.a === j || c.b === j);
    const strict = cands.filter((c) => c.good && !tooClose(c.door.at, placed, X));
    const pool = strict.length || !relaxed
      ? strict
      : [cands.filter((c) => !tooClose(c.door.at, placed, X)), cands.filter((c) => c.good), cands].find((p) => p.length) ?? [];
    if (pool.length === 0) return false;
    const door: DraftDoor = { ...rng.pick(pool).door };
    if (parts[j]!.secret) door.forced = 'secret';
    add({ a: i, b: j, door, isLoop: false });
    reached.add(j);
    if (!leaves.has(j)) queue.push(j);
    if (door.at.x !== X) {
      // Reflet : la pièce jumelle est atteinte par la porte reflétée (boucle si la pièce atteinte est sur l'axe).
      add({ a: parts[i]!.twin, b: parts[j]!.twin, door: mirrorDoor(door, X), isLoop: onAxis(j) });
    }
    return true;
  };
  const nearGallery = (j: number) => [...(g.adj.get(j) ?? [])].some(isGallery);
  if (first !== undefined && isGallery(0)) open(0, first);
  const deferred: number[] = [];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const mine = g.byPart.get(i) ?? [];
    const next = [...new Set(mine.map((c) => (c.a === i ? c.b : c.a)))]
      .filter((j) => parts[j]!.kind !== 'void')
      .sort((u, v) => Number(isGallery(v)) - Number(isGallery(u)) || u - v);
    for (const j of next) {
      if (reached.has(j)) continue;
      // Une petite pièce latérale n'ouvre pas sur une pièce de l'axe : le reflet de cette porte serait une boucle
      // sur la petite pièce jumelle.
      if (onAxis(j) && !onAxis(i) && isSmall(parts[i]!)) continue;
      // Cage d'escalier : sur une galerie de préférence.
      if (parts[j]!.stairs && !isGallery(i) && nearGallery(j)) { deferred.push(j); continue; }
      open(i, j);
    }
  }
  for (const j of deferred) {
    if (reached.has(j)) continue;
    const from = [...reached].filter((i) => !leaves.has(i) && !(onAxis(j) && !onAxis(i) && isSmall(parts[i]!)))
      .sort((u, v) => Number(isGallery(v)) - Number(isGallery(u)) || u - v);
    for (const i of from) if (open(i, j)) break;
  }
  return { links, placed, reached };
}

/**
 * Boucles (spec §5.3) : portes supplémentaires en miroir entre pièces voisines non encore reliées, ni petites ni
 * secrètes, aux règles strictes, jusqu'à `count` portes environ. Une boucle qui contournerait une petite pièce
 * traversante (lui laissant plusieurs portes sans qu'elle soit un passage obligé) est refusée.
 */
function addLoops(rng: Rng, g: DoorGraph, links: Link[], placed: Point[], reached: ReadonlySet<number>, count: number): void {
  if (count <= 0) return;
  const { parts, X } = g;
  const pairKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const linked = new Set(links.map((l) => pairKey(l.a, l.b)));
  const open = (i: number) => reached.has(i) && !parts[i]!.secret && !parts[i]!.stairs && !isSmall(parts[i]!);
  const pairs: [number, number][] = [];
  for (const [a, ns] of g.adj) {
    for (const b of ns) {
      if (a < b && open(a) && open(b) && !(parts[a]!.twin === a && parts[b]!.twin === b) && !linked.has(pairKey(a, b))) pairs.push([a, b]);
    }
  }
  let added = 0;
  for (const [a, b] of rng.shuffle(pairs)) {
    if (added >= count) break;
    const cands = (g.byPart.get(a) ?? []).filter((c) => (c.a === b || c.b === b) && c.good && !tooClose(c.door.at, placed, X));
    if (cands.length === 0) continue;
    const door = rng.pick(cands).door;
    const pair: Link[] = [
      { a, b, door: { ...door }, isLoop: true },
      { a: parts[a]!.twin, b: parts[b]!.twin, door: mirrorDoor(door, X), isLoop: true },
    ];
    links.push(...pair);
    if (smallBypassed(parts, links, reached)) {
      links.splice(links.length - 2, 2);
      continue;
    }
    placed.push(door.at, pair[1]!.door.at);
    linked.add(pairKey(a, b));
    added += 2;
  }
}

/** Une petite pièce a-t-elle plusieurs portes sans être traversante (son retrait ne coupe aucune salle) ? */
function smallBypassed(parts: readonly Part[], links: readonly Link[], reached: ReadonlySet<number>): boolean {
  const adj = new Map<number, number[]>();
  for (const l of links) {
    (adj.get(l.a) ?? adj.set(l.a, []).get(l.a)!).push(l.b);
    (adj.get(l.b) ?? adj.set(l.b, []).get(l.b)!).push(l.a);
  }
  for (const s of reached) {
    if (!isSmall(parts[s]!) || (adj.get(s)?.length ?? 0) < 2) continue;
    const seen = new Set<number>([0]);
    const queue = [0];
    for (let h = 0; h < queue.length; h++) {
      for (const j of adj.get(queue[h]!) ?? []) if (j !== s && !seen.has(j)) { seen.add(j); queue.push(j); }
    }
    if (seen.size === reached.size - 1) return true;
  }
  return false;
}
