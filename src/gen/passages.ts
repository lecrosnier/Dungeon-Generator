import { pointKey, type Point } from '../core/geometry';
import type { Corridor, Door, DoorKind, DoorMix, Level } from '../core/model';
import type { Rng } from '../core/rng';
import { shapeCells } from '../core/shapes';

/** Largeur maximale d'un emplacement de passage (boyau de 1 à 2 cases, 3b §5.1). */
const MAX_WIDTH = 2;

const N4: readonly Point[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const add = (p: Point, d: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });
/** Axe de la ligne de porte : `h` le long de x (passage vertical), `v` le long de y. */
const axisOf = (o: Door['orientation']): Point => (o === 'h' ? { x: 1, y: 0 } : { x: 0, y: 1 });

/** Rôle d'un emplacement : milieu d'un segment de couloir taillé, bouche ou point le plus étroit d'un boyau. */
export type SlotRole = 'middle' | 'mouth' | 'narrow';

/** Emplacement de passage calculé, avant numérotation. */
export interface PassageSlot {
  corridor: number;
  role: SlotRole;
  at: Point;
  orientation: Door['orientation'];
  width: number;
  /** Rang de la case `at` dans le couloir (milieu d'un couloir taillé : préférence au tirage). */
  index: number;
}

/** Les `width` cases d'un emplacement, à partir de `at` le long de la ligne de porte. */
export function slotCells(at: Point, orientation: Door['orientation'], width: number): Point[] {
  const ax = axisOf(orientation);
  return Array.from({ length: width }, (_, k) => ({ x: at.x + k * ax.x, y: at.y + k * ax.y }));
}

/**
 * Largeur du passage au droit d'une porte : nombre de cases de sol consécutives depuis `at` le long de la
 * ligne de porte (au moins 1 ; la porte d'une salle ou la porte extérieure, hors du sol, vaut 1).
 */
export function passageWidth(level: Level, door: Door): number {
  const floor = floorKeys(level);
  const ax = axisOf(door.orientation);
  let w = 0;
  for (let c = door.at; floor.has(pointKey(c)); c = add(c, ax)) w++;
  return Math.max(1, w);
}

function floorKeys(level: Level): Set<string> {
  const floor = new Set<string>();
  for (const r of level.rooms) for (const c of shapeCells(r.shape)) floor.add(pointKey(c));
  for (const co of level.corridors) for (const c of co.cells) floor.add(pointKey(c));
  return floor;
}

/**
 * Emplacements de passage du niveau (3b §7.1), dans l'ordre des couloirs puis le long de chacun ; ne tient
 * compte que des portes de salle et de la porte extérieure (les emplacements déjà posés sont ignorés, pour que
 * le calcul soit le même avant et après `addPassageSlots`).
 * - couloir taillé (classique ou galerie) : un par segment droit d'au moins 3 cases, sur sa case du milieu ;
 * - boyau : chaque bouche, puis le point le plus étroit ; largeur 1 ou 2 mesurée perpendiculairement.
 * Chaque emplacement traverse exactement le passage (sol sur sa ligne, roche aux deux bouts) ; deux
 * emplacements, ou un emplacement et une porte, ne sont jamais voisins (même en diagonale).
 */
export function passageSlotsOf(level: Level): PassageSlot[] {
  const floor = floorKeys(level);
  const roomDoors = level.doors.filter((d) => !d.passage || d.outside);
  const blocked = new Set<string>(roomDoors.map((d) => pointKey(d.at)));
  const rock = (p: Point) => !floor.has(pointKey(p)) && !blocked.has(pointKey(p));
  const taken = new Set<string>();
  const free = (cells: readonly Point[]) =>
    cells.every((c) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = `${c.x + dx},${c.y + dy}`;
        if (taken.has(k) || blocked.has(k)) return false;
      }
      return true;
    });
  const out: PassageSlot[] = [];
  const take = (s: PassageSlot) => {
    for (const c of slotCells(s.at, s.orientation, s.width)) taken.add(pointKey(c));
    out.push(s);
  };
  const doorById = new Map(level.doors.map((d) => [d.id, d]));
  const roomCells = new Map(level.rooms.map((r) => [r.id, new Set(shapeCells(r.shape).map(pointKey))]));

  for (const co of level.corridors) {
    const conn = level.connections.find((c) => 'corridor' in c.via && c.via.corridor === co.id);
    if (!conn) continue;
    if (co.style === 'cave') {
      const a = roomCells.get(conn.a), b = roomCells.get(conn.b);
      if (!a || !b) continue;
      for (const s of tunnelSlots(co, a, b, rock)) if (free(slotCells(s.at, s.orientation, s.width))) take(s);
      continue;
    }
    const doorIds = conn.via.kind === 'corridor' ? conn.via.doors : conn.via.kind === 'gallery' ? [conn.via.door] : [];
    const doors = doorIds.map((id) => doorById.get(id)).filter((d): d is Door => !!d);
    for (const s of builtSlots(co, doors, rock)) if (free([s.at])) take(s);
  }
  return out;
}

/**
 * Couloir taillé : le chemin portes comprises est coupé aux portes et aux coudes (côté grotte d'une galerie,
 * le bout débouchant libre fait office de borne) ; chaque segment de cases strictement entre deux bornes, d'au
 * moins 3 cases, reçoit un emplacement sur sa case du milieu, jamais voisine d'une borne.
 */
function builtSlots(co: Corridor, doors: readonly Door[], rock: (p: Point) => boolean): PassageSlot[] {
  const cells = co.cells;
  if (cells.length === 0) return [];
  const near = (d: Door, p: Point) => Math.abs(d.at.x - p.x) + Math.abs(d.at.y - p.y) === 1;
  const head = doors.find((d) => near(d, cells[0]!));
  const tail = doors.find((d) => d !== head && near(d, cells[cells.length - 1]!));
  // Chemin indexé comme les cases : -1 pour la porte de tête, cells.length pour la borne de queue.
  const at = (i: number): Point | undefined => {
    if (i >= 0 && i < cells.length) return cells[i];
    if (i === -1) return head?.at;
    if (i === cells.length) return tail?.at;
    return undefined;
  };
  const bounds = [-1];
  for (let i = 0; i < cells.length; i++) {
    const p = at(i - 1), c = cells[i]!, n = at(i + 1);
    if (p && n && (c.x - p.x !== n.x - c.x || c.y - p.y !== n.y - c.y)) bounds.push(i);
  }
  bounds.push(cells.length);
  const out: PassageSlot[] = [];
  for (let k = 1; k < bounds.length; k++) {
    const from = bounds[k - 1]! + 1, to = bounds[k]! - 1;
    const len = to - from + 1;
    if (len < 3) continue;
    const index = from + Math.floor((len - 1) / 2);
    const c = cells[index]!, nx = cells[index + 1]!;
    // Couloir vertical : porte le long de x (`h`) ; horizontal : le long de y (`v`).
    const orientation = nx.x === c.x ? 'h' : 'v';
    if (!spans(c, orientation, 1, (p) => !rock(p), rock)) continue;
    out.push({ corridor: co.id, role: 'middle', at: c, orientation, width: 1, index });
  }
  return out;
}

/** La ligne de `width` cases depuis `at` est-elle de sol (`inside`) et bordée de roche aux deux bouts ? */
function spans(at: Point, o: Door['orientation'], width: number, inside: (p: Point) => boolean, rock: (p: Point) => boolean): boolean {
  const ax = axisOf(o);
  const line = slotCells(at, o, width);
  return line.every(inside) && rock({ x: at.x - ax.x, y: at.y - ax.y }) && rock(add(line[line.length - 1]!, ax));
}

/**
 * Boyau reliant les salles `a` et `b` : coupes candidates = lignes de 1 à 2 cases du boyau, roche aux deux
 * bouts, qui séparent `a` de `b` à travers le boyau. Bouche côté `a` (puis côté `b`) : la coupe la plus
 * proche de la salle ; point le plus étroit : coupe de largeur minimale la plus proche du milieu.
 */
function tunnelSlots(co: Corridor, a: ReadonlySet<string>, b: ReadonlySet<string>, rock: (p: Point) => boolean): PassageSlot[] {
  const set = new Set(co.cells.map(pointKey));
  const indexOf = new Map(co.cells.map((c, i) => [pointKey(c), i]));
  const inTunnel = (p: Point) => set.has(pointKey(p));
  const touching = (room: ReadonlySet<string>) => co.cells.filter((c) => N4.some((n) => room.has(pointKey(add(c, n)))));
  const distFrom = (room: ReadonlySet<string>): Map<string, number> => {
    const dist = new Map<string, number>();
    const queue = touching(room);
    for (const c of queue) dist.set(pointKey(c), 0);
    for (let h = 0; h < queue.length; h++) {
      for (const n of N4) {
        const q = add(queue[h]!, n);
        const k = pointKey(q);
        if (set.has(k) && !dist.has(k)) { dist.set(k, dist.get(pointKey(queue[h]!))! + 1); queue.push(q); }
      }
    }
    return dist;
  };
  const da = distFrom(a), db = distFrom(b);
  const targets = new Set(touching(b).map(pointKey));
  /** Les cases retirées coupent-elles le boyau entre `a` et `b` ? */
  const cuts = (removed: ReadonlySet<string>): boolean => {
    const queue = touching(a).filter((c) => !removed.has(pointKey(c)));
    const seen = new Set(queue.map(pointKey));
    for (let h = 0; h < queue.length; h++) {
      if (targets.has(pointKey(queue[h]!))) return false;
      for (const n of N4) {
        const q = add(queue[h]!, n);
        const k = pointKey(q);
        if (set.has(k) && !seen.has(k) && !removed.has(k)) { seen.add(k); queue.push(q); }
      }
    }
    return true;
  };

  interface Cut { at: Point; orientation: Door['orientation']; width: number; da: number; db: number }
  const cands: Cut[] = [];
  for (const c of co.cells) {
    for (const o of ['h', 'v'] as const) {
      const ax = axisOf(o);
      if (inTunnel({ x: c.x - ax.x, y: c.y - ax.y })) continue; // la ligne part de sa première case
      let width = 0;
      while (width <= MAX_WIDTH && inTunnel({ x: c.x + width * ax.x, y: c.y + width * ax.y })) width++;
      if (width > MAX_WIDTH || !spans(c, o, width, inTunnel, rock)) continue;
      const line = slotCells(c, o, width);
      if (!cuts(new Set(line.map(pointKey)))) continue;
      const dist = (m: Map<string, number>) => Math.min(...line.map((p) => m.get(pointKey(p)) ?? Infinity));
      cands.push({ at: c, orientation: o, width, da: dist(da), db: dist(db) });
    }
  }
  if (cands.length === 0) return [];
  const byPos = (u: Cut, v: Cut) => u.at.y - v.at.y || u.at.x - v.at.x || (u.orientation < v.orientation ? -1 : u.orientation > v.orientation ? 1 : 0);
  const slot = (c: Cut, role: SlotRole): PassageSlot =>
    ({ corridor: co.id, role, at: c.at, orientation: c.orientation, width: c.width, index: indexOf.get(pointKey(c.at))! });
  const mouthA = [...cands].sort((u, v) => u.da - v.da || u.width - v.width || byPos(u, v))[0]!;
  const mouthB = [...cands].sort((u, v) => u.db - v.db || u.width - v.width || byPos(u, v))[0]!;
  const minW = Math.min(...cands.map((c) => c.width));
  // Point le plus étroit : toutes les coupes de largeur minimale, de la plus centrale à la moins centrale ;
  // la première qui ne touche pas une bouche est retenue par l'appelant (les suivantes y sont écartées).
  const narrow = cands
    .filter((c) => c.width === minW && c !== mouthA && c !== mouthB)
    .sort((u, v) => Math.abs(u.da - u.db) - Math.abs(v.da - v.db) || byPos(u, v));
  const out = [slot(mouthA, 'mouth')];
  if (mouthB !== mouthA) out.push(slot(mouthB, 'mouth'));
  const mouthCells = out.flatMap((s) => slotCells(s.at, s.orientation, s.width));
  const apart = (c: Cut) => slotCells(c.at, c.orientation, c.width)
    .every((p) => mouthCells.every((q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > 1));
  const best = narrow.find(apart);
  if (best) out.push(slot(best, 'narrow'));
  return out;
}

/**
 * Ajoute les emplacements de passage (kind 'none') après les portes existantes (porte extérieure comprise),
 * pour que les identifiants des portes de salle et les liens `dk` de 3a restent valides. Dans les modes de
 * grotte, la porte extérieure devient aussi un emplacement (`passage`, `kind: 'none'`, 3b §5.4).
 */
export function addPassageSlots(level: Level, caveMode: boolean): Level {
  const slots = passageSlotsOf(level);
  if (slots.length === 0 && !caveMode) return level;
  const doors: Door[] = level.doors.map((d) => (caveMode && d.outside ? { ...d, kind: 'none', passage: { width: 1 } } : d));
  let id = doors.reduce((m, d) => Math.max(m, d.id), 0);
  for (const s of slots) doors.push({ id: ++id, at: s.at, orientation: s.orientation, kind: 'none', passage: { width: s.width } });
  return { ...level, doors };
}

/**
 * Pose des portes sur une part `percent` des couloirs et boyaux qui ont au moins un emplacement (3b §7.3) :
 * round(percent % × leur nombre), tirés au hasard ; un emplacement par passage retenu (milieu pour un
 * couloir taillé, bouche de préférence pour un boyau). Types selon `mix`, en nombres comme pour les portes
 * de salle : round(p % × portes posées) ; secrètes seulement sur une connexion de boucle (sinon normales),
 * arches changées en portes normales (aucune arche sur un passage) ; le reste est normal. La porte
 * extérieure n'est jamais tirée (clic seulement). Avec `percent` = 0, le flux n'est pas consommé.
 */
export function assignPassageDoors(level: Level, percent: number, mix: DoorMix, rng: Rng): Level {
  if (percent <= 0) return level;
  const key = (at: Point, o: Door['orientation']) => `${pointKey(at)}/${o}`;
  const doorByKey = new Map(level.doors.filter((d) => d.passage && !d.outside).map((d) => [key(d.at, d.orientation), d]));
  const byCorridor = new Map<number, { door: Door; slot: PassageSlot }[]>();
  for (const s of passageSlotsOf(level)) {
    const door = doorByKey.get(key(s.at, s.orientation));
    if (!door) continue;
    const list = byCorridor.get(s.corridor) ?? [];
    list.push({ door, slot: s });
    byCorridor.set(s.corridor, list);
  }
  const units = [...byCorridor.keys()].sort((u, v) => u - v);
  const chosen = rng.shuffle(units).slice(0, Math.round((percent * units.length) / 100));
  const loops = new Set(level.connections.filter((c) => c.isLoop && 'corridor' in c.via).map((c) => (c.via as { corridor: number }).corridor));
  const corridorById = new Map(level.corridors.map((c) => [c.id, c]));

  const placed: { door: Door; loop: boolean }[] = [];
  for (const id of chosen) {
    const list = byCorridor.get(id)!;
    let pick: { door: Door; slot: PassageSlot };
    if (corridorById.get(id)?.style === 'cave') {
      const mouths = list.filter((x) => x.slot.role === 'mouth');
      pick = rng.pick(mouths.length > 0 ? mouths : list);
    } else {
      const mid = ((corridorById.get(id)?.cells.length ?? 1) - 1) / 2;
      pick = [...list].sort((u, v) => Math.abs(u.slot.index - mid) - Math.abs(v.slot.index - mid) || u.slot.index - v.slot.index)[0]!;
    }
    placed.push({ door: pick.door, loop: loops.has(id) });
  }

  const n = placed.length;
  const want = (pct: number): number => Math.round((pct * n) / 100);
  const kindById = new Map<number, DoorKind>(placed.map((p) => [p.door.id, 'normal']));
  const secrets = rng.shuffle(placed.filter((p) => p.loop).map((p) => p.door.id)).slice(0, want(mix.secret));
  for (const id of secrets) kindById.set(id, 'secret');
  const rest = rng.shuffle(placed.map((p) => p.door.id).filter((id) => kindById.get(id) === 'normal'));
  let i = 0;
  for (const [kind, pct] of [['locked', mix.locked], ['portcullis', mix.portcullis]] as const) {
    for (let k = want(pct); k > 0 && i < rest.length; k--) kindById.set(rest[i++]!, kind);
  }
  return { ...level, doors: level.doors.map((d) => { const k = kindById.get(d.id); return k ? { ...d, kind: k } : d; }) };
}
