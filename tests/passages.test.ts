import { expect, test } from 'vitest';
import { pointKey, type Point } from '../src/core/geometry';
import type { Door, Dungeon, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { shapeCells } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { addPassageSlots, assignPassageDoors, passageWidth, slotCells } from '../src/gen/passages';
import { normalizeRender } from '../src/render/options';
import { renderLevel } from '../src/render/svg';
import { checkInvariants } from './invariants';

const seeds = (n: number): string[] => Array.from({ length: n }, (_, i) => `passage${i}`);
const gen = (o: Partial<GenerationParams>): { p: GenerationParams; d: Dungeon } => {
  const p = normalizeParams({ seed: 'passages', ...o });
  return { p, d: generate(p) };
};
const level = (d: Dungeon): Level => d.levels[0]!;
const slots = (lv: Level): Door[] => lv.doors.filter((d) => d.passage && !d.outside);
const mix = (locked = 0, secret = 0, portcullis = 0, arch = 0) => ({ locked, secret, portcullis, arch });
/** Niveau sans emplacements de passage (et porte extérieure ramenée à son état 3a). */
const withoutSlots = (lv: Level): Level => ({
  ...lv,
  doors: lv.doors.filter((d) => !d.passage || d.outside).map((d) => {
    if (!d.passage) return d;
    const { passage: _p, ...rest } = d;
    return { ...rest, kind: 'normal' as const };
  }),
});
const owners = (lv: Level, c: Point): number | undefined =>
  lv.corridors.find((co) => co.cells.some((p) => p.x === c.x && p.y === c.y))?.id;

test('rect/varied pd=0 : tracé et rendu identiques ; seuls des Door kind none s’ajoutent, ids après les portes existantes', () => {
  for (const roomShapes of ['rect', 'varied'] as const) {
    for (const seed of ['a', 'b', 'grand']) {
      const lv = level(gen({ seed, roomShapes, roomCount: 30 }).d);
      const base = withoutSlots(lv);
      const added = slots(lv);
      expect(added.length).toBeGreaterThan(0);
      expect(added.every((d) => d.kind === 'none' && d.passage!.width === 1)).toBe(true);
      const maxBase = Math.max(...base.doors.map((d) => d.id));
      expect(added.map((d) => d.id)).toEqual(added.map((_, i) => maxBase + 1 + i));
      // l'ajout seul (sans tirage) redonne le niveau généré
      expect(addPassageSlots(base, false)).toEqual(lv);
      // rendu : les emplacements vides ne dessinent rien
      const o = normalizeRender({});
      expect(renderLevel(lv, seed, o)).toBe(renderLevel(base, seed, o));
      // aperçu interactif : seules s'ajoutent les zones de clic des emplacements vides (3b §7.4)
      const zones = /<g class="door door-none" data-door="\d+" transform="[^"]*"><rect [^>]*\/><title>Ajouter une porte<\/title><\/g>/g;
      const live = renderLevel(lv, seed, o, { interactive: true });
      expect(live.match(zones)).toHaveLength(added.length);
      expect(live.replace(zones, '')).toBe(renderLevel(base, seed, o, { interactive: true }));
    }
  }
});

test('un emplacement par segment droit ≥ 3 cases d’un couloir taillé ; aucun sur un couloir de 2 cases', () => {
  let seen2 = 0, seenStraight = 0, seenBent = 0;
  for (const seed of seeds(20)) {
    const lv = level(gen({ seed, roomCount: 30 }).d);
    for (const co of lv.corridors) {
      const conn = lv.connections.find((c) => c.via.kind === 'corridor' && c.via.corridor === co.id)!;
      if (conn.via.kind !== 'corridor') continue;
      const [da, db] = conn.via.doors.map((id) => lv.doors.find((d) => d.id === id)!.at);
      const path = [da!, ...co.cells, db!];
      // segments : cases strictement entre deux bornes (portes, coudes)
      const bounds = [0];
      for (let i = 1; i < path.length - 1; i++) {
        const [p, c, n] = [path[i - 1]!, path[i]!, path[i + 1]!];
        if (c.x - p.x !== n.x - c.x || c.y - p.y !== n.y - c.y) bounds.push(i);
      }
      bounds.push(path.length - 1);
      const expected = bounds.slice(1).filter((b, k) => b - bounds[k]! - 1 >= 3).length;
      const mine = slots(lv).filter((d) => owners(lv, d.at) === co.id);
      expect(mine.length).toBe(expected);
      if (co.cells.length === 2) { seen2++; expect(mine).toEqual([]); }
      if (bounds.length === 2 && expected === 1) seenStraight++;
      if (bounds.length === 3 && expected > 0) seenBent++;
      for (const d of mine) {
        // jamais voisine d'une porte de salle ni d'un coude
        const i = path.findIndex((p) => p.x === d.at.x && p.y === d.at.y);
        expect(bounds.every((b) => Math.abs(b - i) >= 2)).toBe(true);
        expect(passageWidth(lv, d)).toBe(1);
      }
    }
  }
  expect(seen2).toBeGreaterThan(0);
  expect(seenStraight).toBeGreaterThan(0);
  expect(seenBent).toBeGreaterThan(0);
});

test.each(seeds(50))('Grottes %s : emplacements aux bouches et au point le plus étroit, largeur 1 ou 2, invariant de traversée OK', (seed) => {
  const { p, d } = gen({ seed, roomShapes: 'caves', roomCount: 14 });
  expect(checkInvariants(d, p)).toEqual([]);
  const lv = level(d);
  const out = lv.doors.find((dr) => dr.outside)!;
  expect(out.passage).toEqual({ width: 1 });
  expect(out.kind).toBe('none');
  // ids : la porte extérieure garde le sien, les emplacements suivent toutes les portes de salle
  const maxRoomDoor = Math.max(0, ...lv.doors.filter((dr) => !dr.passage || dr.outside).map((dr) => dr.id));
  expect(slots(lv).every((dr) => dr.id > maxRoomDoor)).toBe(true);
  const roomOf = new Map<string, number>();
  for (const r of lv.rooms) for (const c of shapeCells(r.shape)) roomOf.set(pointKey(c), r.id);
  for (const co of lv.corridors.filter((c) => c.style === 'cave')) {
    const mine = slots(lv).filter((dr) => owners(lv, dr.at) === co.id);
    // boyau court en biais ou épais : parfois aucune coupe droite bordée de roche (voir le test suivant)
    if (mine.length === 0) continue;
    expect(mine.length).toBeLessThanOrEqual(3);
    for (const dr of mine) {
      expect([1, 2]).toContain(dr.passage!.width);
      expect(passageWidth(lv, dr)).toBe(dr.passage!.width);
      for (const c of slotCells(dr.at, dr.orientation, dr.passage!.width)) expect(owners(lv, c)).toBe(co.id);
    }
    // bouche : au moins un emplacement tout près (3 cases au plus) d'une salle reliée par ce boyau ; plus loin
    // seulement si le boyau longe la paroi de la grotte, où aucune coupe n'est bordée de roche
    const conn = lv.connections.find((c) => c.via.kind === 'tunnel' && c.via.corridor === co.id)!;
    const near: Point[] = [];
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.abs(dx) + Math.abs(dy) <= 3) near.push({ x: dx, y: dy });
    const nearRoom = (dr: Door, room: number) => slotCells(dr.at, dr.orientation, dr.passage!.width)
      .some((c) => near.some((n) => roomOf.get(`${c.x + n.x},${c.y + n.y}`) === room));
    expect(mine.some((dr) => nearRoom(dr, conn.a) || nearRoom(dr, conn.b))).toBe(true);
  }
});

test('boyaux : presque tous ont un emplacement ; il existe des emplacements de 2 cases', () => {
  let tunnels = 0, bare = 0, wide = 0;
  for (const seed of seeds(50)) {
    const lv = level(gen({ seed, roomShapes: 'caves', roomCount: 14 }).d);
    for (const co of lv.corridors.filter((c) => c.style === 'cave')) {
      tunnels++;
      if (!slots(lv).some((d) => owners(lv, d.at) === co.id)) bare++;
    }
    wide += slots(lv).filter((d) => d.passage!.width === 2).length;
  }
  expect(bare / tunnels).toBeLessThan(0.02);
  expect(wide).toBeGreaterThan(0);
});

test('Caverne et Mixte : invariants OK, galeries traitées comme des couloirs taillés, aucun emplacement entre zones', () => {
  for (const roomShapes of ['cavern', 'mixed'] as const) {
    for (const seed of seeds(10)) {
      const { p, d } = gen({ seed, roomShapes, roomCount: 20, passageDoors: 60, doorMix: mix(20, 10, 20, 30) });
      expect(checkInvariants(d, p)).toEqual([]);
      const lv = level(d);
      const corridorCells = new Set(lv.corridors.flatMap((c) => c.cells.map(pointKey)));
      expect(slots(lv).every((dr) => corridorCells.has(pointKey(dr.at)))).toBe(true);
    }
  }
});

test('pd=100 : chaque couloir et boyau a une porte ; pd=50 : ≈ moitié ; pas d’arche sur passage de grotte', () => {
  const doored = (lv: Level) => {
    const withSlot = new Set(slots(lv).map((d) => owners(lv, d.at)));
    const withDoor = new Set(slots(lv).filter((d) => d.kind !== 'none').map((d) => owners(lv, d.at)));
    return { withSlot, withDoor };
  };
  for (const roomShapes of ['rect', 'caves', 'mixed'] as const) {
    for (const seed of seeds(5)) {
      const full = level(gen({ seed, roomShapes, roomCount: 20, passageDoors: 100, doorMix: mix(0, 0, 0, 100) }).d);
      const a = doored(full);
      expect(a.withDoor).toEqual(a.withSlot);
      // une porte par passage, jamais d'arche (ruling : aucune arche sur un passage)
      expect(slots(full).filter((d) => d.kind !== 'none').length).toBe(a.withSlot.size);
      expect(slots(full).some((d) => d.kind === 'arch')).toBe(false);
      expect(full.doors.find((d) => d.outside)!.kind).toBe(roomShapes === 'rect' ? 'normal' : 'none');
      const half = level(gen({ seed, roomShapes, roomCount: 20, passageDoors: 50 }).d);
      const h = doored(half);
      expect(h.withDoor.size).toBe(Math.round(h.withSlot.size / 2));
    }
  }
});

test('pd : tracé inchangé, types selon le mix, boyau : porte à une bouche', () => {
  const base = level(gen({ seed: 'mix', roomShapes: 'caves', roomCount: 30, loopRate: 0.5 }).d);
  const lv = level(gen({ seed: 'mix', roomShapes: 'caves', roomCount: 30, loopRate: 0.5, passageDoors: 100, doorMix: mix(50, 0, 50, 0) }).d);
  expect(lv.rooms).toEqual(base.rooms);
  expect(lv.corridors).toEqual(base.corridors);
  expect(lv.doors.map((d) => ({ ...d, kind: 'x' }))).toEqual(base.doors.map((d) => ({ ...d, kind: 'x' })));
  const placed = slots(lv).filter((d) => d.kind !== 'none');
  expect(placed.filter((d) => d.kind === 'locked').length).toBe(Math.round(placed.length / 2));
  expect(placed.filter((d) => d.kind === 'portcullis').length).toBe(placed.length - Math.round(placed.length / 2));
});

test('pd=0 : aucun tirage ; assignPassageDoors rend le niveau tel quel', () => {
  const lv = level(gen({ seed: 'zero', roomShapes: 'caves' }).d);
  const rng = new Rng('x');
  const probe = new Rng('x');
  expect(assignPassageDoors(lv, 0, mix(), rng)).toBe(lv);
  expect(rng.next()).toBe(probe.next());
});

test('mutation : emplacement plus étroit que le passage ⇒ violation détectée', () => {
  for (const seed of seeds(50)) {
    const { p, d } = gen({ seed, roomShapes: 'caves', roomCount: 14 });
    const lv = level(d);
    const wide = slots(lv).find((dr) => dr.passage!.width === 2);
    if (!wide) continue;
    const m = structuredClone(d);
    m.levels[0]!.doors.find((dr) => dr.id === wide.id)!.passage!.width = 1;
    expect(checkInvariants(m, p)).toEqual(expect.arrayContaining([expect.stringMatching(/emplacement .* ne traverse pas/)]));
    return;
  }
  throw new Error('aucun emplacement de largeur 2');
});

test('mutation : emplacement plus large que le passage, ou hors du sol ⇒ violation détectée', () => {
  const { p, d } = gen({ seed: 'a', roomCount: 20 });
  const id = slots(level(d))[0]!.id;
  const wider = structuredClone(d);
  wider.levels[0]!.doors.find((dr) => dr.id === id)!.passage!.width = 2;
  expect(checkInvariants(wider, p)).toEqual(expect.arrayContaining([expect.stringMatching(/ne traverse pas/)]));
  const turned = structuredClone(d);
  const t = turned.levels[0]!.doors.find((dr) => dr.id === id)!;
  t.orientation = t.orientation === 'h' ? 'v' : 'h';
  expect(checkInvariants(turned, p)).toEqual(expect.arrayContaining([expect.stringMatching(/ne traverse pas/)]));
});
