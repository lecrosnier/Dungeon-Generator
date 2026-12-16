import { pointKey, type Point, type Rect } from '../src/core/geometry';
import { CAVE_MODES, type Door, type Dungeon, type GenerationParams, type Level } from '../src/core/model';
import { shapeBounds, shapeCells, shapeDoorSlots } from '../src/core/shapes';
import type { DungeonStack, FrozenContour } from '../src/core/stack';
import type { StackResult } from '../src/core/stackOps';
import { bandRects } from '../src/gen/building/footprint';
import { contourOf } from '../src/gen/level';

const N4: readonly Point[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const N8: readonly Point[] = [...N4, { x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: 1, y: 1 }];
const add = (p: Point, d: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });
const fmt = (p: Point) => `(${p.x},${p.y})`;

/** Propriétaire d'une case de sol : salle (id) ou couloir (id), et rang de la case dans le couloir. */
interface Owner { kind: 'room' | 'corridor'; id: number; index: number }
const ownerName = (o: Owner) => `${o.kind === 'room' ? 'salle' : 'couloir'} ${o.id}`;

/**
 * Liste des violations des invariants du §5.9, étendus aux grottes (3b §5.6) : vide si le donjon est valide.
 * Contacts permis entre éléments distincts : deux salles reliées `open`, un boyau et ses deux salles, une
 * galerie et sa grotte (par la seule case de bout de la galerie). Tout autre contact (même 8-voisin) est une
 * violation.
 */
export function checkInvariants(d: Dungeon, p: GenerationParams): string[] {
  const errors: string[] = [];
  d.levels.forEach((level) => checkLevel(level, p, d.params.symmetric, errors));
  return errors;
}

function checkLevel(level: Level, p: GenerationParams, symmetric: boolean, errors: string[]): void {
  const b = level.bounds;
  const floor = new Map<string, Owner>();
  const claim = (c: Point, o: Owner) => {
    const k = pointKey(c);
    const prev = floor.get(k);
    if (prev) errors.push(`case ${fmt(c)} partagée par ${ownerName(prev)} et ${ownerName(o)}`);
    else floor.set(k, o);
    if (c.x < b.x + 1 || c.y < b.y + 1 || c.x > b.x + b.w - 2 || c.y > b.y + b.h - 2) {
      errors.push(`case ${fmt(c)} de ${ownerName(o)} hors de la zone moins la marge`);
    }
  };
  for (const r of level.rooms) for (const c of shapeCells(r.shape)) claim(c, { kind: 'room', id: r.id, index: 0 });
  for (const co of level.corridors) co.cells.forEach((c, index) => claim(c, { kind: 'corridor', id: co.id, index }));
  const at = (c: Point) => floor.get(pointKey(c));
  const roomById = new Map(level.rooms.map((r) => [r.id, r]));
  const corridorById = new Map(level.corridors.map((c) => [c.id, c]));
  const isTunnel = (id: number) => corridorById.get(id)?.style === 'cave';

  // Contacts permis (clé ordonnée des deux propriétaires) : salles open, boyau–salles, galerie–grotte.
  const ownerKey = (o: { kind: Owner['kind']; id: number }) => `${o.kind}:${o.id}`;
  const pairKey = (o: { kind: Owner['kind']; id: number }, q: { kind: Owner['kind']; id: number }) =>
    [ownerKey(o), ownerKey(q)].sort().join('|');
  const allowedContact = new Set<string>();
  /** Galerie → sa grotte et le rang de sa case de bout côté grotte. */
  const galleryMouth = new Map<number, { cave: number; end: number }>();
  for (const c of level.connections) {
    const ra = { kind: 'room' as const, id: c.a }, rb = { kind: 'room' as const, id: c.b };
    if (c.via.kind === 'open') allowedContact.add(pairKey(ra, rb));
    if (c.via.kind === 'tunnel') {
      const co = { kind: 'corridor' as const, id: c.via.corridor };
      allowedContact.add(pairKey(co, ra));
      allowedContact.add(pairKey(co, rb));
    }
    if (c.via.kind === 'gallery') {
      const co = { kind: 'corridor' as const, id: c.via.corridor };
      for (const r of [ra, rb]) {
        if (roomById.get(r.id)?.shape.kind !== 'cave') continue;
        allowedContact.add(pairKey(co, r));
        // Seul le bout côté grotte (l'extrémité opposée à la porte) peut la toucher.
        const cells = corridorById.get(c.via.corridor)?.cells ?? [];
        const door = level.doors.find((dr) => dr.id === (c.via as { door: number }).door);
        const first = cells[0];
        const doorAtFirst = !!door && !!first && Math.abs(door.at.x - first.x) + Math.abs(door.at.y - first.y) === 1;
        galleryMouth.set(c.via.corridor, { cave: r.id, end: doorAtFirst ? cells.length - 1 : 0 });
      }
    }
  }
  /** Un élément (cases) touche-t-il une salle (4-voisinage) ? */
  const touches = (cells: readonly Point[], roomId: number) =>
    cells.some((c) => N4.some((n) => { const q = at(add(c, n)); return q?.kind === 'room' && q.id === roomId; }));

  // Numérotation : 1..n dans l'ordre, l'entrée est la salle 1, profondeur croissante.
  level.rooms.forEach((r, i) => {
    if (r.id !== i + 1) errors.push(`salle d'indice ${i} numérotée ${r.id}`);
    if (r.role !== (i === 0 ? 'entrance' : 'normal')) errors.push(`salle ${r.id} de rôle ${r.role}`);
    const prev = level.rooms[i - 1];
    if (prev && r.depth < prev.depth) errors.push(`profondeur décroissante à la salle ${r.id}`);
  });

  // Règle d'écart : deux éléments distincts (même reliés, la porte les sépare) ne sont jamais 8-voisins,
  // sauf les contacts permis des grottes (zones open, boyau et ses salles, galerie et sa grotte).
  for (const [k, o] of floor) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    for (const n of N8) {
      const q = at(add({ x, y }, n));
      if (q && (q.kind !== o.kind || q.id !== o.id) && !allowedContact.has(pairKey(o, q))) {
        if (q.kind < o.kind || (q.kind === o.kind && q.id < o.id)) {
          errors.push(`${ownerName(o)} et ${ownerName(q)} 8-voisins en ${x},${y}`);
        }
      }
      // Galerie : le contact avec sa grotte n'est permis qu'à sa case de bout.
      const mouth = o.kind === 'corridor' ? galleryMouth.get(o.id) : undefined;
      if (mouth && q?.kind === 'room' && q.id === mouth.cave && o.index !== mouth.end) {
        errors.push(`galerie ${o.id} touche salle ${q.id} hors de son bout en ${x},${y}`);
      }
    }
  }

  // Couloirs : 2 à 8 cases contiguës, largeur 1 (seuls voisins : cases précédente/suivante, coude excepté).
  // Boyaux : cases 4-connexes, 1 à 2 cases de large (aucun bloc 3×3), longueur libre.
  for (const co of level.corridors) {
    if (co.style === 'cave') {
      checkTunnelShape(co.id, co.cells, errors);
      continue;
    }
    if (co.cells.length < 2 || co.cells.length > 8) errors.push(`couloir ${co.id} de longueur ${co.cells.length}`);
    co.cells.forEach((c, i) => {
      const prev = co.cells[i - 1];
      if (prev && Math.abs(prev.x - c.x) + Math.abs(prev.y - c.y) !== 1) errors.push(`couloir ${co.id} discontinu en ${fmt(c)}`);
      for (const n of N8) {
        const q = at(add(c, n));
        if (!q || q.kind !== 'corridor' || q.id !== co.id) continue;
        const gap = Math.abs(q.index - i);
        const diagonal = n.x !== 0 && n.y !== 0;
        if (gap > 2 || (gap === 2 && !diagonal) || (gap === 1 && diagonal) || gap === 0) {
          errors.push(`couloir ${co.id} plus large qu'une case en ${fmt(c)}`);
        }
      }
    });
  }

  // Portes : cases uniques, hors sol (sauf emplacements de passage, posés sur les cases du passage).
  const doorById = new Map(level.doors.map((dr) => [dr.id, dr]));
  /** Cases d'une porte : la sienne, ou les `width` cases d'un emplacement de passage le long de sa ligne. */
  const cellsOfDoor = (dr: Door): Point[] => {
    const ax = dr.orientation === 'h' ? N4[1]! : N4[2]!;
    const w = dr.passage && !dr.outside ? Math.max(1, dr.passage.width) : 1;
    return Array.from({ length: w }, (_, k) => ({ x: dr.at.x + k * ax.x, y: dr.at.y + k * ax.y }));
  };
  const doorAt = new Map<string, Door>();
  for (const dr of level.doors) {
    for (const c of cellsOfDoor(dr)) {
      const k = pointKey(c);
      if (doorAt.has(k)) errors.push(`deux portes en ${fmt(c)}`);
      doorAt.set(k, dr);
    }
    if ((!dr.passage || dr.outside) && at(dr.at)) errors.push(`porte ${dr.id} sur une case de sol`);
  }
  // Portes collées : jamais deux portes (ou emplacements) 4-voisines.
  for (const dr of level.doors) {
    for (const c of cellsOfDoor(dr)) {
      for (const n of [N4[1]!, N4[2]!]) {
        const o = doorAt.get(pointKey(add(c, n)));
        if (o && o.id !== dr.id) errors.push(`portes ${dr.id} et ${o.id} collées en ${fmt(c)}`);
      }
    }
  }
  // Emplacements de passage (3b §7.1) : chacun traverse exactement le passage — ses `width` cases (1 ou 2)
  // à partir de `at`, le long de sa ligne, sont du sol d'un même couloir ou boyau, et les deux cases au-delà
  // sont de la roche. Porte extérieure : emplacement d'une case, seulement dans les modes de grotte.
  for (const dr of level.doors) {
    if (!dr.passage) continue;
    if (dr.outside) {
      if (!CAVE_MODES.has(p.roomShapes)) errors.push(`porte extérieure emplacement de passage hors des modes de grotte`);
      if (dr.passage.width !== 1) errors.push(`porte extérieure : emplacement de largeur ${dr.passage.width}`);
      continue;
    }
    const cells = cellsOfDoor(dr);
    const ax = dr.orientation === 'h' ? N4[1]! : N4[2]!;
    const before = { x: dr.at.x - ax.x, y: dr.at.y - ax.y };
    const after = add(cells[cells.length - 1]!, ax);
    const owner = at(dr.at);
    const inside = owner?.kind === 'corridor' && cells.every((c) => { const o = at(c); return o?.kind === 'corridor' && o.id === owner.id; });
    const rock = (c: Point) => !at(c) && !doorAt.has(pointKey(c));
    if (dr.passage.width < 1 || dr.passage.width > 2 || !inside || !rock(before) || !rock(after)) {
      errors.push(`emplacement ${dr.id} en ${fmt(dr.at)} ne traverse pas exactement son passage`);
    }
  }
  // Emplacements de porte de chaque salle (§5.3) : une porte de salle n'est posée que sur un mur droit.
  const slotsOf = new Map(level.rooms.map((r) => [r.id, new Set(shapeDoorSlots(r.shape).map((s) => pointKey(s.at)))]));
  const usedDoors = new Set<number>();
  const usedCorridors = new Set<number>();

  /** La porte est 4-voisine d'exactement les deux éléments attendus, alignés selon son orientation. */
  const checkDoor = (doorId: number, sides: Owner[], label: string) => {
    const dr = doorById.get(doorId);
    if (!dr) return void errors.push(`${label} : porte ${doorId} inconnue`);
    if (usedDoors.has(doorId)) errors.push(`porte ${doorId} utilisée deux fois`);
    usedDoors.add(doorId);
    const across = dr.orientation === 'h' ? [N4[0], N4[2]] : [N4[1], N4[3]];
    const neighbours = N4.map((n) => ({ n, o: at(add(dr.at, n)) })).filter((x) => x.o);
    for (const want of sides) {
      const hit = neighbours.find((x) => x.o!.kind === want.kind && x.o!.id === want.id);
      if (!hit) errors.push(`${label} : porte ${doorId} non voisine de ${ownerName(want)}`);
      else if (!across.includes(hit.n)) errors.push(`${label} : porte ${doorId} d'orientation incohérente`);
      // Une grotte n'a pas d'emplacement de porte : seule la porte extérieure peut la toucher (contrôlée plus bas).
      const caveExit = dr.outside === true && roomById.get(want.id)?.shape.kind === 'cave';
      if (want.kind === 'room' && !caveExit && !slotsOf.get(want.id)?.has(pointKey(dr.at))) {
        errors.push(`${label} : porte ${doorId} hors des emplacements de porte de la salle ${want.id}`);
      }
    }
    for (const x of neighbours) {
      if (!sides.some((s) => s.kind === x.o!.kind && s.id === x.o!.id)) {
        errors.push(`${label} : porte ${doorId} voisine de ${ownerName(x.o!)}`);
      }
    }
    return dr;
  };

  const room = (id: number): Owner => ({ kind: 'room', id, index: 0 });
  for (const c of level.connections) {
    const label = `connexion ${c.id}`;
    if (!roomById.has(c.a) || !roomById.has(c.b) || c.a === c.b) errors.push(`${label} : salles ${c.a}-${c.b} invalides`);
    if (c.via.kind === 'direct') {
      checkDoor(c.via.door, [room(c.a), room(c.b)], label);
      continue;
    }
    if (c.via.kind === 'open') {
      const ra = roomById.get(c.a);
      if (ra && roomById.has(c.b) && !touches(shapeCells(ra.shape), c.b)) errors.push(`${label} : salles ${c.a} et ${c.b} non contiguës`);
      continue;
    }
    const co = corridorById.get(c.via.corridor);
    if (!co) {
      errors.push(`${label} : couloir ${c.via.corridor} inconnu`);
      continue;
    }
    if (usedCorridors.has(co.id)) errors.push(`couloir ${co.id} utilisé deux fois`);
    usedCorridors.add(co.id);
    const corr: Owner = { kind: 'corridor', id: co.id, index: 0 };
    if (c.via.kind === 'tunnel') {
      if (!isTunnel(co.id)) errors.push(`${label} : couloir ${co.id} n'est pas un boyau`);
      for (const r of [c.a, c.b]) if (!touches(co.cells, r)) errors.push(`boyau ${co.id} ne touche pas salle ${r}`);
      continue;
    }
    if (isTunnel(co.id)) errors.push(`${label} : couloir ${co.id} est un boyau`);
    if (c.via.kind === 'gallery') {
      // Galerie : porte de salle côté salle taillée, débouche directement dans la grotte à l'autre bout.
      const caves = [c.a, c.b].filter((id) => roomById.get(id)?.shape.kind === 'cave');
      const carved = [c.a, c.b].filter((id) => !caves.includes(id));
      if (caves.length !== 1 || carved.length !== 1) {
        errors.push(`${label} : galerie ${co.id} sans une salle taillée et une grotte`);
        continue;
      }
      const dr = checkDoor(c.via.door, [room(carved[0]!), corr], label);
      if (!dr) continue;
      const near = (p?: Point) => !!p && Math.abs(dr.at.x - p.x) + Math.abs(dr.at.y - p.y) === 1;
      const cells = near(co.cells[0]) ? co.cells : near(co.cells[co.cells.length - 1]) ? [...co.cells].reverse() : null;
      if (!cells) {
        errors.push(`${label} : porte ${dr.id} hors des bouts de la galerie ${co.id}`);
        continue;
      }
      if (!touches(cells.slice(-1), caves[0]!)) errors.push(`galerie ${co.id} ne touche pas salle ${caves[0]}`);
      const bends = countBends([dr.at, ...cells]);
      if (bends > 1) errors.push(`${label} : couloir ${co.id} à ${bends} coudes`);
      continue;
    }
    const da = checkDoor(c.via.doors[0], [room(c.a), corr], label);
    const db = checkDoor(c.via.doors[1], [room(c.b), corr], label);
    const first = co.cells[0];
    const last = co.cells[co.cells.length - 1];
    if (da && first && Math.abs(da.at.x - first.x) + Math.abs(da.at.y - first.y) !== 1) errors.push(`${label} : porte a hors du début du couloir`);
    if (db && last && Math.abs(db.at.x - last.x) + Math.abs(db.at.y - last.y) !== 1) errors.push(`${label} : porte b hors de la fin du couloir`);
    // Au plus un coude, portes comprises.
    if (da && db) {
      const bends = countBends([da.at, ...co.cells, db.at]);
      if (bends > 1) errors.push(`${label} : couloir ${co.id} à ${bends} coudes`);
    }
  }
  for (const co of level.corridors) if (!usedCorridors.has(co.id)) errors.push(`couloir ${co.id} sans connexion`);

  // Entrée : porte extérieure et bord demandé. Hors du rez-de-chaussée (spec multi-niveaux §5.1), aucune porte
  // extérieure : on entre par l'escalier d'arrivée, qui joue le rôle d'entrée.
  const entrance = level.rooms[0];
  const outside = level.doors.filter((dr) => dr.outside);
  if (outside.length !== (level.index === 0 ? 1 : 0)) errors.push(`${outside.length} portes extérieures au niveau ${level.index}`);
  for (const dr of level.doors) if (!dr.outside && !dr.passage && !usedDoors.has(dr.id)) errors.push(`porte ${dr.id} sans connexion`);
  const out = outside[0];
  if (entrance && out) {
    const r = shapeBounds(entrance.shape);
    checkDoor(out.id, [room(entrance.id)], 'porte extérieure');
    if (entrance.shape.kind === 'cave') checkCaveEntrance(entrance.id, out, at, errors);
    const touches = {
      n: r.y === b.y + 1,
      s: r.y + r.h === b.y + b.h - 1,
      w: r.x === b.x + 1,
      e: r.x + r.w === b.x + b.w - 1,
    };
    const onEdge = {
      n: out.at.y === b.y,
      s: out.at.y === b.y + b.h - 1,
      w: out.at.x === b.x,
      e: out.at.x === b.x + b.w - 1,
    };
    // Plan symétrique : l'entrée est toujours sur un bord ; `center` y tire un bord (spec §5.5). Lu sur les
    // paramètres normalisés du donjon : jamais vrai en mode de grotte.
    const entry = symmetric && p.entrance === 'center' ? 'edge-any' : p.entrance;
    const edges = entry === 'edge-any' ? (['n', 's', 'e', 'w'] as const)
      : entry === 'center' ? []
      : [({ 'edge-n': 'n', 'edge-s': 's', 'edge-e': 'e', 'edge-w': 'w' } as const)[entry]];
    if (entry === 'center') {
      const cx = b.x + Math.floor(b.w / 2);
      const cy = b.y + Math.floor(b.h / 2);
      if (!containsWithin(r, { x: cx, y: cy }, 3)) errors.push(`entrée centrale loin du centre`);
    } else if (!edges.some((e) => touches[e] && onEdge[e])) {
      errors.push(`entrée ou porte extérieure hors du bord ${p.entrance}`);
    }
    // Plan symétrique (spec §5.3, §5.5) : la porte extérieure est sur l'axe, au milieu de son bord.
    if (symmetric) {
      const middle = onEdge.n || onEdge.s ? out.at.x === b.x + (b.w - 1) / 2 : out.at.y === b.y + (b.h - 1) / 2;
      if (!middle) errors.push(`porte extérieure ${fmt(out.at)} hors du milieu de son bord`);
    }
  }

  // Accessibilité et profondeur : BFS depuis l'entrée sur les connexions.
  const adj = new Map<number, number[]>(level.rooms.map((r) => [r.id, []]));
  for (const c of level.connections) {
    adj.get(c.a)?.push(c.b);
    adj.get(c.b)?.push(c.a);
  }
  const dist = new Map<number, number>();
  if (entrance) {
    dist.set(entrance.id, 0);
    const queue = [entrance.id];
    for (let h = 0; h < queue.length; h++) {
      const u = queue[h]!;
      for (const v of adj.get(u) ?? []) {
        if (!dist.has(v)) {
          dist.set(v, dist.get(u)! + 1);
          queue.push(v);
        }
      }
    }
  }
  for (const r of level.rooms) {
    const dd = dist.get(r.id);
    if (dd === undefined) errors.push(`salle ${r.id} inaccessible`);
    else if (dd !== r.depth) errors.push(`salle ${r.id} : profondeur ${r.depth} au lieu de ${dd}`);
  }
}

function countBends(path: readonly Point[]): number {
  let bends = 0;
  for (let i = 2; i < path.length; i++) {
    const [u, v, w] = [path[i - 2]!, path[i - 1]!, path[i]!];
    if (v.x - u.x !== w.x - v.x || v.y - u.y !== w.y - v.y) bends++;
  }
  return bends;
}

/**
 * Entrée d'un mode de grotte (3b §5.4) : la porte extérieure ferme le bout d'un court boyau d'une case de
 * large, creusé dans la grotte d'entrée : la case de sol derrière la porte et la suivante vers l'intérieur
 * appartiennent à la grotte d'entrée et n'ont, de part et d'autre (perpendiculairement), que de la roche.
 */
function checkCaveEntrance(entranceId: number, out: Door, at: (c: Point) => Owner | undefined, errors: string[]): void {
  const inward = N4.find((n) => { const o = at(add(out.at, n)); return o?.kind === 'room' && o.id === entranceId; });
  if (!inward) return; // déjà signalé par checkDoor
  const side: Point = { x: inward.y, y: inward.x };
  const back: Point = { x: -side.x, y: -side.y };
  let c = add(out.at, inward);
  for (let i = 0; i < 2; i++) {
    const o = at(c);
    if (o?.kind !== 'room' || o.id !== entranceId) return void errors.push(`porte extérieure : boyau d'entrée trop court en ${fmt(c)}`);
    if (at(add(c, side)) || at(add(c, back))) errors.push(`porte extérieure : boyau d'entrée plus large qu'une case en ${fmt(c)}`);
    c = add(c, inward);
  }
}

/**
 * Boyau : au moins une case, cases 4-connexes, 1 à 2 cases de large. Largeur : chaque case du boyau a au
 * moins un côté hors du boyau (roche ou salle) ; un boyau droit fait donc au plus 2 cases de large, un
 * boyau en biais au plus deux diagonales (escalier simple), et aucune case n'est « intérieure ».
 */
function checkTunnelShape(id: number, cells: readonly Point[], errors: string[]): void {
  if (cells.length === 0) return void errors.push(`boyau ${id} vide`);
  const set = new Set(cells.map(pointKey));
  const seen = new Set([pointKey(cells[0]!)]);
  const queue = [cells[0]!];
  for (let h = 0; h < queue.length; h++) {
    for (const n of N4) {
      const q = add(queue[h]!, n);
      const k = pointKey(q);
      if (set.has(k) && !seen.has(k)) { seen.add(k); queue.push(q); }
    }
  }
  if (seen.size !== set.size) errors.push(`boyau ${id} discontinu`);
  const wide = cells.find((c) => N4.every((n) => set.has(pointKey(add(c, n)))));
  if (wide) errors.push(`boyau ${id} plus large que deux cases en ${fmt(wide)}`);
}

function containsWithin(r: Rect, c: Point, margin: number): boolean {
  return c.x >= r.x - margin && c.x < r.x + r.w + margin && c.y >= r.y - margin && c.y < r.y + r.h + margin;
}

/** Rectangle englobant d'un contour figé, dans le repère commun (bandes tournées et placées). */
function contourBox(c: FrozenContour): Rect {
  if (c.kind === 'zone') return c.rect;
  const { bounds } = bandRects(c.bands);
  const across = c.side === 'e' || c.side === 'w';
  return { x: c.origin.x, y: c.origin.y, w: across ? bounds.h : bounds.w, h: across ? bounds.w : bounds.h };
}

const inBox = (p: Point, r: Rect) => p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

/**
 * Invariants d'une pile générée (spec multi-niveaux §12), en plus de `checkInvariants` sur chaque niveau : un
 * escalier et un seul entre deux voisins ; chaque zone d'escalier couverte par le sol d'une seule salle accessible,
 * sur ses deux niveaux (mêmes zones : un seul `Stairway`) ; pas de porte extérieure hors du rez-de-chaussée ; chaque
 * niveau dans son contour figé, un étage dans celui du dessous ; une cage `stairs` porte un escalier, sauf sur un
 * rez-de-chaussée non régénéré depuis l'ajout de son premier voisin (sans contour enregistré).
 */
export function checkStackInvariants(stack: DungeonStack, gen: StackResult): string[] {
  const errors: string[] = [];
  const contours = new Map<number, FrozenContour>();
  for (const spec of stack.levels) {
    const d = gen.levels.get(spec.floor);
    if (!d) { errors.push(`niveau ${spec.floor} absent`); continue; }
    contours.set(spec.floor, spec.contour ?? contourOf(d));
  }
  const floors = stack.levels.map((l) => l.floor);
  for (let i = 0; i + 1 < floors.length; i++) {
    const n = gen.stairways.filter((s) => s.upper === floors[i] && s.lower === floors[i + 1]).length;
    if (n !== 1) errors.push(`${n} escaliers entre ${floors[i]} et ${floors[i + 1]}`);
  }
  for (const spec of stack.levels) {
    const d = gen.levels.get(spec.floor);
    const lv = d?.levels[0];
    if (!d || !lv) continue;
    const tag = `niveau ${spec.floor}`;
    if (lv.index !== spec.floor) errors.push(`${tag} : index ${lv.index}`);
    for (const e of checkInvariants(d, d.params)) errors.push(`${tag} : ${e}`);
    if (spec.floor !== 0 && lv.doors.some((dr) => dr.outside)) errors.push(`${tag} : porte extérieure`);
    const cells = [...lv.rooms.flatMap((r) => shapeCells(r.shape)), ...lv.corridors.flatMap((c) => c.cells)];
    if (spec.contour) {
      const box = contourBox(spec.contour);
      if (cells.some((c) => !inBox(c, box))) errors.push(`${tag} : sol hors de son contour`);
    }
    const below = contours.get(spec.floor - 1);
    if (spec.floor > 0 && below) {
      const box = contourBox(below);
      if (cells.some((c) => !inBox(c, box))) errors.push(`${tag} : sol hors du contour du dessous`);
    }
    const reach = reachableFromEntrance(lv);
    const mine = gen.stairways.filter((s) => s.upper === spec.floor || s.lower === spec.floor);
    for (const s of mine) {
      for (const z of s.at) {
        const zc = rectCellsOf(z);
        const room = lv.rooms.find((r) => { const own = new Set(shapeCells(r.shape).map(pointKey)); return zc.every((c) => own.has(pointKey(c))); });
        if (!room) errors.push(`${tag} : zone ${s.id} (${z.x},${z.y}) hors du sol d'une salle`);
        else if (!reach.has(room.id)) errors.push(`${tag} : zone ${s.id} dans la salle inaccessible ${room.id}`);
      }
    }
    const regenerated = spec.floor !== 0 || spec.contour !== undefined;
    if (regenerated && stack.levels.length > 1) {
      for (const r of lv.rooms.filter((x) => x.stairs)) {
        const b = shapeBounds(r.shape);
        const hit = mine.some((s) => s.at.some((z) => z.x < b.x + b.w && b.x < z.x + z.w && z.y < b.y + b.h && b.y < z.y + z.h));
        if (!hit) errors.push(`${tag} : cage ${r.id} sans escalier`);
      }
    }
  }
  return errors;
}

function rectCellsOf(r: Rect): Point[] {
  const out: Point[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push({ x, y });
  return out;
}

/** Salles atteignables depuis la salle d'entrée par les connexions. */
function reachableFromEntrance(lv: Level): Set<number> {
  const start = lv.rooms.find((r) => r.role === 'entrance') ?? lv.rooms[0];
  if (!start) return new Set();
  const seen = new Set([start.id]);
  const todo = [start.id];
  while (todo.length > 0) {
    const id = todo.pop()!;
    for (const k of lv.connections) {
      const o = k.a === id ? k.b : k.b === id ? k.a : null;
      if (o !== null && !seen.has(o)) { seen.add(o); todo.push(o); }
    }
  }
  return seen;
}
