import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, type Point, type Rect, type Side } from '../src/core/geometry';
import type { Footprint, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { hashString, Rng } from '../src/core/rng';
import { shapeCells } from '../src/core/shapes';
import { growBuilding, growBuildingAttempts } from '../src/gen/building/build';
import { placeDoors, type Part } from '../src/gen/building/doors';
import { bandRects, pickFootprint, type Band } from '../src/gen/building/footprint';
import { finalize } from '../src/gen/finalize';
import { generate } from '../src/gen/generate';
import type { Draft } from '../src/gen/layout';
import { checkInvariants } from './invariants';

const fp = (s: string): string => hashString(s).map((n) => n.toString(16).padStart(8, '0')).join('');

// Gel des plans non symétriques : empreintes de `JSON.stringify(level)` calculées à la base b454822, avant le
// générateur de bâtiment. Le style symétrique ne doit faire bouger aucun plan existant.
test('plans non symétriques inchangés (empreintes figées à b454822)', () => {
  const cases: Partial<GenerationParams>[] = [
    { seed: 'sym-gel' },
    { seed: 'sym-gel-v', roomCount: 20, roomShapes: 'varied', loopRate: 0.3, connectionPreference: 'direct', bigRooms: 1, doorMix: { locked: 10, secret: 10, portcullis: 5, arch: 5 }, entrance: 'center' },
    { seed: 'sym-gel-g', roomCount: 15, roomShapes: 'caves', passageDoors: 50 },
  ];
  expect(cases.map((p) => fp(JSON.stringify(generate(normalizeParams(p)).levels[0])))).toEqual([
    '69aa94ecfec7d024df8b898d22130b82',
    '8a4403cd536e54cac9e46ba2d909330c',
    'f43da4842d35b193436ae91e21e88c77',
  ]);
});

const rectOf = (s: Level['rooms'][number]['shape']): Rect => s.rect;
const mirrorRect = (r: Rect, axis: number): Rect => ({ x: 2 * axis - (r.x + r.w - 1), y: r.y, w: r.w, h: r.h });
const rectKey = (r: Rect) => `${r.x},${r.y},${r.w},${r.h}`;

/**
 * Repère d'un plan tourné (spec §5.5) : bord d'entrée et coordonnée de l'axe ; l'axe est une colonne si l'entrée
 * est au nord ou au sud, une rangée sinon. Reflets par rapport à cet axe.
 */
interface Sym { side: Side; axis: number; vertical: boolean }
const symOf = (draft: Draft): Sym => {
  const { side, axis } = draft.building!;
  return { side, axis, vertical: side === 'n' || side === 's' };
};
const mirrorPt = (s: Sym, p: Point): Point => (s.vertical ? { x: 2 * s.axis - p.x, y: p.y } : { x: p.x, y: 2 * s.axis - p.y });
const mirrorBy = (s: Sym, r: Rect): Rect => (s.vertical ? mirrorRect(r, s.axis) : { x: r.x, y: 2 * s.axis - (r.y + r.h - 1), w: r.w, h: r.h });
/** Étendue d'un rectangle en travers de l'axe. */
const span = (s: Sym, r: Rect): [number, number] => (s.vertical ? [r.x, r.x + r.w - 1] : [r.y, r.y + r.h - 1]);
/** Case de la porte d'entrée attendue : milieu du bord d'entrée, sur l'axe. */
const entranceAt = (s: Sym, b: Rect): Point => ({
  s: { x: s.axis, y: b.y + b.h - 1 },
  n: { x: s.axis, y: b.y },
  e: { x: b.x + b.w - 1, y: s.axis },
  w: { x: b.x, y: s.axis },
})[s.side];

/** Vides déclarés d'un plan : `features` dessinés et vides sans explication. */
const declaredVoids = (draft: Draft): Rect[] => [...(draft.features ?? []).map((f) => f.rect), ...draft.building!.empty];

/**
 * Toute fenêtre 2×2 de l'emprise contient du sol ou un vide déclaré (`declared`, par défaut `features` et vides
 * sans explication) : jamais deux murs parallèles collés.
 */
function lostSpace(draft: Draft, declared: readonly Rect[] = declaredVoids(draft)): string[] {
  const info = draft.building!;
  const inside = new Set(info.footprint.flatMap((r) => rectCells(r).map(pointKey)));
  const filled = new Set<string>();
  // Rotonde, octogone : les coins de leur carré sont la maçonnerie de la salle.
  for (const r of draft.rooms) for (const c of rectCells(r.shape.rect)) filled.add(pointKey(c));
  for (const v of declared) for (const c of rectCells(v)) filled.add(pointKey(c));
  const errors: string[] = [];
  for (const k of inside) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    const win: Point[] = [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];
    if (!win.every((c) => inside.has(pointKey(c)))) continue;
    if (!win.some((c) => filled.has(pointKey(c)))) errors.push(`espace perdu en ${x},${y}`);
  }
  return errors;
}

/** Symétrie par rapport à l'axe tourné : axe au milieu des bornes, chaque salle et chaque porte a son reflet. */
function symmetryErrors(level: Level, s: Sym): string[] {
  const b = level.bounds;
  const errors: string[] = [];
  const middle = s.vertical ? b.x + (b.w - 1) / 2 : b.y + (b.h - 1) / 2;
  if (middle !== s.axis) errors.push(`axe ${s.axis} hors du milieu des bornes (${middle})`);
  const rects = new Set(level.rooms.map((r) => `${r.shape.kind}:${rectKey(rectOf(r.shape))}`));
  for (const r of level.rooms) {
    if (!rects.has(`${r.shape.kind}:${rectKey(mirrorBy(s, rectOf(r.shape)))}`)) errors.push(`salle ${r.id} sans miroir`);
  }
  const doors = new Set(level.doors.map((d) => `${d.orientation}:${pointKey(d.at)}`));
  for (const d of level.doors) {
    if (!doors.has(`${d.orientation}:${pointKey(mirrorPt(s, d.at))}`)) errors.push(`porte ${d.id} sans miroir`);
  }
  return errors;
}

/** Vide non déclaré : une case d'un vide du plan qui n'est ni dessinée ni notée sans explication. */
function undeclaredVoids(draft: Draft): string[] {
  const declared = new Set(declaredVoids(draft).flatMap((r) => rectCells(r).map(pointKey)));
  return draft.building!.voids.flatMap((v) => rectCells(v).filter((c) => !declared.has(pointKey(c))).map((c) => `vide non déclaré en ${c.x},${c.y}`));
}

const area = (r: Rect) => r.w * r.h;
/** Petite pièce (spec §5.3) : salle de moins de 16 cases, ni galerie ni grande salle. */
const isSmallRoom = (r: Level['rooms'][number]) => !r.gallery && !r.big && area(rectOf(r.shape)) < 16;

/** Salles atteintes depuis l'entrée par les connexions, sans passer par `without`. */
function reachedFrom(level: Level, without?: number): Set<number> {
  const seen = new Set([level.rooms[0]!.id]);
  const queue = [level.rooms[0]!.id];
  for (let h = 0; h < queue.length; h++) {
    for (const c of level.connections) {
      const u = queue[h]!;
      const v = c.a === u ? c.b : c.b === u ? c.a : null;
      if (v !== null && v !== without && !seen.has(v)) { seen.add(v); queue.push(v); }
    }
  }
  return seen;
}

/** Règles de portes (spec §5.3) sur le niveau final. */
function doorErrors(level: Level, s: Sym): string[] {
  const errors: string[] = [];
  const doorsOf = new Map<number, number>();
  for (const c of level.connections) for (const id of [c.a, c.b]) doorsOf.set(id, (doorsOf.get(id) ?? 0) + 1);
  const roomById = new Map(level.rooms.map((r) => [r.id, r]));
  // Petites pièces : une seule porte, sauf traversantes (leur retrait coupe d'autres salles de l'entrée).
  for (const r of level.rooms) {
    if (!isSmallRoom(r) || (doorsOf.get(r.id) ?? 0) < 2) continue;
    if (reachedFrom(level, r.id).size === level.rooms.length - 1) errors.push(`petite salle ${r.id} à ${doorsOf.get(r.id)} portes, non traversante`);
  }
  // Boucles : jamais sur une petite pièce (ni une pièce secrète, porte unique).
  for (const c of level.connections) {
    if (!c.isLoop) continue;
    for (const id of [c.a, c.b]) if (isSmallRoom(roomById.get(id)!)) errors.push(`boucle ${c.id} sur la petite salle ${id}`);
  }
  // Écart : 3 cases au moins entre deux portes, sauf une porte et son reflet (en face, sur l'axe).
  const doors = level.doors;
  for (let i = 0; i < doors.length; i++) {
    for (let j = i + 1; j < doors.length; j++) {
      const p = doors[i]!.at, q = doors[j]!.at;
      const m = mirrorPt(s, p);
      if (m.x === q.x && m.y === q.y) continue;
      if (Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) < 3) errors.push(`portes ${doors[i]!.id} et ${doors[j]!.id} trop proches`);
    }
  }
  // Croisement de murs : de chaque côté, les cases voisines le long du mur sont du sol de la même salle (sauf
  // bout d'une galerie d'une case, que la porte occupe en entier).
  const owner = new Map<string, Level['rooms'][number]>();
  for (const r of level.rooms) for (const c of shapeCells(r.shape)) owner.set(pointKey(c), r);
  for (const d of doors) {
    if (d.outside) continue;
    const along = d.orientation === 'h' ? [{ x: -1, y: 0 }, { x: 1, y: 0 }] : [{ x: 0, y: -1 }, { x: 0, y: 1 }];
    const across = d.orientation === 'h' ? [{ x: 0, y: -1 }, { x: 0, y: 1 }] : [{ x: -1, y: 0 }, { x: 1, y: 0 }];
    for (const s of across) {
      const r = owner.get(pointKey({ x: d.at.x + s.x, y: d.at.y + s.y }));
      if (!r) { errors.push(`porte ${d.id} sans salle d'un côté`); continue; }
      const rect = rectOf(r.shape);
      if ((d.orientation === 'h' ? rect.w : rect.h) === 1) continue;
      if (along.some((a) => owner.get(pointKey({ x: d.at.x + a.x + s.x, y: d.at.y + a.y + s.y })) !== r)) {
        errors.push(`porte ${d.id} contre un croisement de murs`);
      }
    }
  }
  // Pièce secrète : une porte imposée `secret`, unique porte d'une petite salle.
  for (const c of level.connections) {
    if (c.via.kind !== 'direct') continue;
    const door = doors.find((d) => d.id === (c.via as { door: number }).door)!;
    if (!door.forced) continue;
    if (door.kind !== 'secret') errors.push(`porte ${door.id} imposée secrète mais ${door.kind}`);
    if (![c.a, c.b].some((id) => doorsOf.get(id) === 1 && isSmallRoom(roomById.get(id)!))) errors.push(`porte secrète ${door.id} sans pièce secrète`);
  }
  // Entrée : porte extérieure sur l'axe, dans le mur extérieur du bord d'entrée.
  const out = doors.filter((d) => d.outside);
  const want = entranceAt(s, level.bounds);
  if (out.length !== 1 || out[0]!.at.x !== want.x || out[0]!.at.y !== want.y) errors.push('porte d\'entrée hors de l\'axe ou du mur d\'entrée');
  return errors;
}

/** Vides (spec §5.4) : 0 à 3, en paires symétriques ou sur l'axe, petits, hors de toute salle ; features déclarés. */
function voidErrors(draft: Draft, level: Level, s: Sym): string[] {
  const errors: string[] = [];
  const voids = draft.building!.voids;
  const keys = new Set(voids.map(rectKey));
  for (const v of voids) {
    if (!keys.has(rectKey(mirrorBy(s, v)))) errors.push(`vide ${rectKey(v)} sans reflet`);
    if (area(v) >= 16) errors.push(`vide ${rectKey(v)} trop grand`);
  }
  const pairs = voids.filter((v) => span(s, v)[1] < s.axis).length + voids.filter((v) => span(s, v)[0] <= s.axis && span(s, v)[1] >= s.axis).length;
  if (pairs > 3) errors.push(`${pairs} vides`);
  const floor = new Set(level.rooms.flatMap((r) => shapeCells(r.shape).map(pointKey)));
  for (const f of level.features ?? []) {
    if (rectCells(f.rect).some((c) => floor.has(pointKey(c)))) errors.push(`${f.kind} ${rectKey(f.rect)} sur une salle`);
  }
  return [...errors, ...undeclaredVoids(draft)];
}

/**
 * Cages d'escalier (spec §6 bis) : petites salles `stairs`, exactement une porte, atteintes depuis l'entrée, sans
 * pièce secrète ; features limitées aux massifs et aux vides.
 */
function stairsErrors(level: Level): string[] {
  const errors: string[] = [];
  const doorsOf = new Map<number, number>();
  for (const c of level.connections) for (const id of [c.a, c.b]) doorsOf.set(id, (doorsOf.get(id) ?? 0) + 1);
  const reached = reachedFrom(level);
  for (const r of level.rooms.filter((x) => x.stairs)) {
    if (r.gallery || r.big) errors.push(`escalier ${r.id} galerie ou grande salle`);
    if (doorsOf.get(r.id) !== 1) errors.push(`escalier ${r.id} à ${doorsOf.get(r.id) ?? 0} portes`);
    if (!reached.has(r.id)) errors.push(`escalier ${r.id} inaccessible`);
  }
  for (const f of level.features ?? []) if (f.kind !== 'solid' && f.kind !== 'void') errors.push(`feature ${f.kind}`);
  return errors;
}

/**
 * Pas de vide sans explication sur le pourtour (spec §6 bis) : au-delà de chaque mur d'un vide `empty`, la case
 * voisine (à 2 cases du vide) est dans l'emprise bâtie (ni extérieur, ni cour).
 */
function perimeterErrors(draft: Draft): string[] {
  const inside = new Set(draft.building!.footprint.flatMap((r) => rectCells(r).map(pointKey)));
  const errors: string[] = [];
  for (const v of draft.building!.empty) {
    const ring: Point[] = [];
    for (let x = v.x; x < v.x + v.w; x++) ring.push({ x, y: v.y - 2 }, { x, y: v.y + v.h + 1 });
    for (let y = v.y; y < v.y + v.h; y++) ring.push({ x: v.x - 2, y }, { x: v.x + v.w + 1, y });
    if (ring.some((c) => !inside.has(pointKey(c)))) errors.push(`vide sans explication ${rectKey(v)} sur le pourtour`);
  }
  return errors;
}

function reachable(level: Level): boolean {
  const seen = new Set([level.rooms[0]!.id]);
  const queue = [level.rooms[0]!.id];
  for (let h = 0; h < queue.length; h++) {
    for (const c of level.connections) {
      const u = queue[h]!;
      const v = c.a === u ? c.b : c.b === u ? c.a : null;
      if (v !== null && !seen.has(v)) { seen.add(v); queue.push(v); }
    }
  }
  return seen.size === level.rooms.length;
}

/**
 * Cour d'une emprise en U (spec §6 ter) : salle `court`, salle d'entrée, sur l'axe, dans l'emprise, contre le mur
 * d'entrée (la porte d'entrée y donne) ; une porte sur l'axe vers la grande salle, éventuellement une paire de
 * portes en miroir vers une pièce (non petite) de chaque aile ; plus de galerie d'axe.
 */
function courtErrors(draft: Draft, level: Level, s: Sym): string[] {
  const errors: string[] = [];
  const courts = level.rooms.filter((r) => r.court);
  if (courts.length !== 1) return [`${courts.length} cours`];
  const court = courts[0]!;
  if (level.rooms[0] !== court || court.role !== 'entrance') errors.push('la cour n\'est pas la salle d\'entrée');
  if (court.gallery || court.big || court.stairs) errors.push('cour galerie, grande salle ou escalier');
  if (level.rooms.some((r) => r.gallery)) errors.push('galerie d\'axe dans un U');
  const rect = rectOf(court.shape);
  if (rectKey(mirrorBy(s, rect)) !== rectKey(rect)) errors.push('cour hors de l\'axe');
  const inside = new Set(draft.building!.footprint.flatMap((r) => rectCells(r).map(pointKey)));
  if (!rectCells(rect).every((c) => inside.has(pointKey(c)))) errors.push('cour hors de l\'emprise');
  const out = level.doors.find((d) => d.outside)!;
  const cells = new Set(rectCells(rect).map(pointKey));
  if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => cells.has(`${out.at.x + dx!},${out.at.y + dy!}`))) errors.push('porte d\'entrée hors de la cour');
  const byId = new Map(level.rooms.map((r) => [r.id, r]));
  const doorOf = (c: Level['connections'][number]) => level.doors.find((d) => d.id === (c.via as { door: number }).door)!;
  const mine = level.connections.filter((c) => c.a === court.id || c.b === court.id);
  const other = (c: Level['connections'][number]) => byId.get(c.a === court.id ? c.b : c.a)!;
  const toHall = mine.filter((c) => other(c).big);
  if (toHall.length !== 1) errors.push(`${toHall.length} portes vers la grande salle`);
  for (const c of toHall) {
    const d = doorOf(c).at;
    if (pointKey(mirrorPt(s, d)) !== pointKey(d)) errors.push('porte de la grande salle hors de l\'axe');
  }
  const wings = mine.filter((c) => !other(c).big);
  if (wings.length !== 0 && wings.length !== 2) errors.push(`${wings.length} portes vers les ailes`);
  for (const c of wings) {
    if (isSmallRoom(other(c)) || other(c).stairs) errors.push(`porte de la cour vers la petite salle ${other(c).id}`);
  }
  if (wings.length === 2 && pointKey(mirrorPt(s, doorOf(wings[0]!).at)) !== pointKey(doorOf(wings[1]!).at)) errors.push('portes des ailes sans miroir');
  return errors;
}

/** Toutes les vérifications d'un plan symétrique ; renvoie le niveau et le plan intermédiaire. */
function checkPlan(p: GenerationParams): { level: Level; draft: Draft } {
  const d = generate(p);
  const level = d.levels[0]!;
  const tag = `${p.seed} (${p.roomShapes}, ${p.footprint}, ${p.entrance}, ${p.roomCount})`;
  // Plan intermédiaire (mêmes tirages que generate).
  const draft = growBuildingAttempts(p, new Rng(p.seed));
  const s = symOf(draft);
  expect(draft.rooms.length, tag).toBe(level.rooms.length);
  expect(checkInvariants(d, p), tag).toEqual([]);
  expect(symmetryErrors(level, s), tag).toEqual([]);
  expect(reachable(level), tag).toBe(true);
  // Aucune case partagée.
  const cells = level.rooms.flatMap((r) => shapeCells(r.shape).map(pointKey));
  expect(new Set(cells).size, tag).toBe(cells.length);
  // Entrée = galerie d'axe (ou cour d'un U) ; une grande salle.
  expect(level.rooms[0]!.gallery ?? level.rooms[0]!.court, tag).toBe(true);
  expect(level.rooms.filter((r) => r.big).length, tag).toBe(1);
  // Nombre de salles (galeries, cour et cages d'escalier exclues) : à 3 près, ou avertissement.
  const n = level.rooms.filter((r) => !r.gallery && !r.court && !r.stairs).length;
  const short = d.warnings.some((w) => w.code === 'rooms-short');
  expect(Math.abs(n - p.roomCount) <= 3 || (short && n < p.roomCount), `${tag} : ${n} salles`).toBe(true);
  expect(n, tag).toBeLessThanOrEqual(p.roomCount + 2);
  // Tout vide est déclaré : une pièce que l'arbre de portes n'atteint pas ferait échouer ici.
  expect(voidErrors(draft, level, s), tag).toEqual([]);
  expect(lostSpace(draft), tag).toEqual([]);
  expect(doorErrors(level, s), tag).toEqual([]);
  expect(stairsErrors(level), tag).toEqual([]);
  expect(perimeterErrors(draft), tag).toEqual([]);
  // Règles de portes jamais relâchées sans cage d'escalier imposée.
  expect(draft.building!.relaxed, tag).toBeUndefined();
  if (level.rooms.some((r) => r.court)) expect(courtErrors(draft, level, s), tag).toEqual([]);
  // Mode Rectangulaires : aucune rotonde ni octogone.
  if (p.roomShapes === 'rect') expect(level.rooms.every((r) => r.shape.kind === 'rect'), tag).toBe(true);
  return { level, draft };
}

/** Salles de l'axe en rotonde ou en octogone (centrées sur l'axe). */
const axisShaped = (level: Level, s: Sym) => level.rooms.filter((r) => {
  if (r.shape.kind !== 'round' && r.shape.kind !== 'octagon') return false;
  const [lo, hi] = span(s, r.shape.rect);
  return lo + hi === 2 * s.axis;
});

describe('bâtiment symétrique : balayage', () => {
  const FOOTPRINTS = ['rect', 't', 'cross', 'u'] as const;
  const EDGES = ['edge-s', 'edge-n', 'edge-e', 'edge-w'] as const;
  const COUNTS = [5, 12, 25, 40];
  const SEEDS = 4;
  for (const roomShapes of ['rect', 'varied'] as const) {
    for (const footprint of FOOTPRINTS) {
      test(`${roomShapes}, emprise ${footprint} : 4 bords × ${SEEDS} seeds`, () => {
        for (const entrance of EDGES) {
          for (let i = 0; i < SEEDS; i++) {
            const p = normalizeParams({ seed: `sym-${roomShapes}-${footprint}-${entrance}-${i}`, symmetric: true, roomShapes, footprint, entrance, roomCount: COUNTS[i % COUNTS.length]! });
            const { draft, level } = checkPlan(p);
            expect(draft.building!.side).toBe(entrance.slice(-1));
            // L'emprise en U garde sa cour (sauf à très peu de salles, où elle devient un rectangle).
            if (footprint === 'u' && p.roomCount >= 12) expect(level.rooms.filter((r) => r.court).length, p.seed).toBe(1);
          }
        }
      });
    }
  }

  test('entrée centrale ou sur un bord quelconque : un bord est tiré', () => {
    const sides = new Set<string>();
    for (const entrance of ['center', 'edge-any'] as const) {
      for (let i = 0; i < 8; i++) {
        const p = normalizeParams({ seed: `sym-bord-${entrance}-${i}`, symmetric: true, entrance, roomCount: 14 });
        sides.add(checkPlan(p).draft.building!.side);
      }
    }
    expect(sides.size).toBeGreaterThan(2);
  });

  test('orientation : le plan tourné est le plan du sud tourné', () => {
    // Même graine : seul le bord change (rien n'est tiré pour un bord demandé), le plan canonique est le même.
    const turn = { n: (p: Point, w: number, h: number) => ({ x: w - 1 - p.x, y: h - 1 - p.y }), e: (p: Point, w: number) => ({ x: p.y, y: w - 1 - p.x }), w: (p: Point, _w: number, h: number) => ({ x: h - 1 - p.y, y: p.x }) };
    for (const roomShapes of ['rect', 'varied'] as const) {
      const base = { seed: `sym-tour-${roomShapes}`, symmetric: true, roomShapes, roomCount: 16 } as const;
      const south = generate(normalizeParams({ ...base, entrance: 'edge-s' })).levels[0]!;
      const { w, h } = south.bounds;
      for (const side of ['n', 'e', 'w'] as const) {
        const level = generate(normalizeParams({ ...base, entrance: `edge-${side}` })).levels[0]!;
        const quarter = side !== 'n';
        expect(level.bounds).toEqual({ x: 0, y: 0, w: quarter ? h : w, h: quarter ? w : h });
        const cells = (lv: Level) => new Set(lv.rooms.flatMap((r) => shapeCells(r.shape).map(pointKey)));
        const turned = new Set([...cells(south)].map((k) => {
          const [x, y] = k.split(',').map(Number) as [number, number];
          return pointKey(turn[side]({ x, y }, w, h));
        }));
        expect(cells(level)).toEqual(turned);
        const doors = (lv: Level) => lv.doors.map((d) => `${d.orientation}:${pointKey(d.at)}`).sort();
        const flip = (o: 'h' | 'v') => (quarter ? (o === 'h' ? 'v' : 'h') : o);
        expect(doors(level)).toEqual(south.doors.map((d) => `${flip(d.orientation)}:${pointKey(turn[side](d.at, w, h))}`).sort());
      }
    }
  });

  test('Variées : rotonde ou octogone sur l\'axe dans une part notable des plans', () => {
    let shaped = 0, total = 0;
    const kinds = new Set<string>();
    let middle = 0;
    for (const footprint of ['rect', 't', 'cross', 'u'] as const) {
      for (let i = 0; i < 10; i++) {
        const p = normalizeParams({ seed: `sym-var-${footprint}-${i}`, symmetric: true, roomShapes: 'varied', footprint, roomCount: [12, 25][i % 2]!, entrance: (['edge-s', 'edge-e'] as const)[i % 2] });
        const { level, draft } = checkPlan(p);
        const on = axisShaped(level, symOf(draft));
        total++;
        if (on.length) shaped++;
        for (const r of on) kinds.add(r.shape.kind);
        if (on.some((r) => !r.big)) middle++;
        // Les ailes restent rectangulaires.
        expect(level.rooms.filter((r) => r.shape.kind !== 'rect').length, p.seed).toBe(on.length);
      }
    }
    expect(shaped / total).toBeGreaterThanOrEqual(0.5);
    expect([...kinds].sort()).toEqual(['octagon', 'round']);
    expect(middle).toBeGreaterThan(0);
  });

  test('déterminisme', () => {
    const p = normalizeParams({ seed: 'sym-det', symmetric: true, roomCount: 20, roomShapes: 'varied', entrance: 'edge-any' });
    expect(generate(p)).toEqual(generate(p));
  });
});

describe('arbre d\'accès', () => {
  test('une petite pièce latérale n\'ouvre pas sur une pièce de l\'axe (son reflet serait une boucle)', () => {
    // Grande salle atteinte seulement par la petite pièce 2 (et son reflet 3) : sans pièce traversante vers l'axe,
    // aucun arbre strict n'existe (la découpe est alors refaite).
    const X = 10;
    const parts: Part[] = [
      { rect: { x: 10, y: 10, w: 1, h: 5 }, kind: 'gallery', twin: 0 },
      { rect: { x: 5, y: 5, w: 11, h: 3 }, kind: 'room', big: true, twin: 1 },
      { rect: { x: 6, y: 9, w: 3, h: 4 }, kind: 'room', twin: 3 },
      { rect: { x: 12, y: 9, w: 3, h: 4 }, kind: 'room', twin: 2 },
    ];
    expect(placeDoors(new Rng('arbre'), parts, X, { x: X, y: 15 }, 0, false)).toBeNull();
  });
});

describe('portes et vides', () => {
  // Balayage plus large, toutes emprises et tailles : règles de portes, vides, natures tirées.
  const plans = () => {
    const out: { p: GenerationParams; level: Level; draft: Draft }[] = [];
    for (const footprint of ['rect', 't', 'cross', 'u'] as const) {
      for (const roomCount of [6, 14, 30]) {
        for (let i = 0; i < 8; i++) {
          const p = normalizeParams({ seed: `pv-${footprint}-${roomCount}-${i}`, symmetric: true, footprint, roomCount, loopRate: 0.3 });
          out.push({ p, level: generate(p).levels[0]!, draft: growBuildingAttempts(p, new Rng(p.seed)) });
        }
      }
    }
    return out;
  };

  test('règles de portes et de vides ; chaque nature de vide apparaît ; cages d\'escalier sur une galerie de préférence', () => {
    const seen = new Set<string>();
    let stairDoors = 0, onGallery = 0;
    for (const { p, level, draft } of plans()) {
      const s = symOf(draft);
      expect(checkInvariants(generate(p), p), p.seed).toEqual([]);
      expect(doorErrors(level, s), p.seed).toEqual([]);
      expect(voidErrors(draft, level, s), p.seed).toEqual([]);
      expect(lostSpace(draft), p.seed).toEqual([]);
      expect(stairsErrors(level), p.seed).toEqual([]);
      expect(perimeterErrors(draft), p.seed).toEqual([]);
      expect(draft.building!.relaxed, p.seed).toBeUndefined();
      for (const f of level.features ?? []) if (f.kind !== 'void') seen.add(f.kind);
      const stairs = level.rooms.filter((r) => r.stairs);
      if (stairs.length) seen.add('stairwell');
      // porte de la cage : sur une galerie quand la cage en longe une (mur commun)
      const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) >= 0;
      const alongs = (r: Rect, g: Rect) => (overlap(r.y, r.y + r.h - 1, g.y, g.y + g.h - 1) && (g.x === r.x + r.w + 1 || r.x === g.x + g.w + 1))
        || (overlap(r.x, r.x + r.w - 1, g.x, g.x + g.w - 1) && (g.y === r.y + r.h + 1 || r.y === g.y + g.h + 1));
      for (const r of stairs) {
        if (!level.rooms.some((g) => g.gallery && alongs(r.shape.rect, g.shape.rect))) continue;
        const c = level.connections.find((x) => x.a === r.id || x.b === r.id)!;
        const other = level.rooms.find((x) => x.id === (c.a === r.id ? c.b : c.a))!;
        stairDoors++;
        if (other.gallery) onGallery++;
      }
      if (draft.building!.empty.length) seen.add('empty');
      if (level.doors.some((d) => d.forced === 'secret')) seen.add('secret');
      // vides sans explication : features `void` (roche pleine au rendu), rien d'autre (la cour du U est une salle)
      const voids = (level.features ?? []).filter((f) => f.kind === 'void').map((f) => rectKey(f.rect)).sort();
      expect(voids, p.seed).toEqual(draft.building!.empty.map(rectKey).sort());
      if (level.rooms.some((r) => r.court)) expect(courtErrors(draft, level, s), p.seed).toEqual([]);
    }
    expect([...seen].sort()).toEqual(['empty', 'secret', 'solid', 'stairwell']);
    expect(stairDoors).toBeGreaterThan(4);
    expect(onGallery / stairDoors).toBeGreaterThanOrEqual(0.9);
  });

  test('cages d\'escalier hors du compte des salles ; jamais de vide sans explication sur le pourtour', () => {
    let stairs = 0, empties = 0;
    for (const { p, level, draft } of plans()) {
      stairs += level.rooms.filter((r) => r.stairs).length;
      empties += draft.building!.empty.length;
      const d = generate(p);
      const counted = level.rooms.filter((r) => !r.gallery && !r.court && !r.stairs).length;
      const short = d.warnings.find((w) => w.code === 'rooms-short');
      if (short) expect(short.placed, p.seed).toBe(counted);
      else expect(counted, p.seed).toBeGreaterThanOrEqual(p.roomCount);
      expect(perimeterErrors(draft), p.seed).toEqual([]);
    }
    expect(stairs).toBeGreaterThan(0);
    expect(empties).toBeGreaterThan(0);
  });

  test('pièce secrète : porte secrète même à 0 % de secrètes, et avec d\'autres types tirés', () => {
    let secrets = 0;
    for (let i = 0; i < 40 && secrets < 3; i++) {
      for (const doorMix of [{ locked: 0, secret: 0, portcullis: 0, arch: 0 }, { locked: 40, secret: 0, portcullis: 30, arch: 30 }]) {
        const p = normalizeParams({ seed: `sec-${i}`, symmetric: true, roomCount: 20, doorMix });
        const level = generate(p).levels[0]!;
        const forced = level.doors.filter((d) => d.forced);
        for (const d of forced) expect(d.kind).toBe('secret');
        expect(level.doors.filter((d) => d.kind === 'secret' && !d.forced)).toEqual([]);
        if (doorMix.locked) secrets += forced.length;
      }
    }
    expect(secrets).toBeGreaterThan(0);
  });

  test('boucles selon loopRate, en miroir', () => {
    let planned = 0, added = 0;
    for (let i = 0; i < 20; i++) {
      const base = { seed: `boucle-${i}`, symmetric: true, roomCount: 24 } as const;
      const loops = (loopRate: number) => generate(normalizeParams({ ...base, loopRate })).levels[0]!.connections.filter((c) => c.isLoop).length;
      const without = loops(0);
      const n = Math.round(0.3 * 24);
      const extra = loops(0.3) - without;
      expect(without, base.seed).toBe(0);
      expect(extra % 2, base.seed).toBe(0);
      expect(extra, base.seed).toBeLessThanOrEqual(n + 1);
      planned += n;
      added += extra;
    }
    expect(added).toBeGreaterThanOrEqual(0.8 * planned);
  });

  test('plan sans type de porte : aucun champ `forced` hors pièce secrète', () => {
    const level = generate(normalizeParams({ seed: 'sym-forced', symmetric: true, roomCount: 12 })).levels[0]!;
    for (const d of level.doors) if (d.forced) expect(d.kind).toBe('secret');
    const plain = generate(normalizeParams({ seed: 'plain-forced', roomCount: 12 })).levels[0]!;
    expect(plain.doors.some((d) => 'forced' in d)).toBe(false);
  });
});

describe('cour du U (spec §6 ter)', () => {
  test('portes vers les ailes : parfois avec des boucles, jamais sans ; règles de la cour tenues', () => {
    let withWings = 0, plans = 0;
    for (let i = 0; i < 40; i++) {
      for (const loopRate of [0, 0.3]) {
        const p = normalizeParams({ seed: `cour-${i}`, symmetric: true, footprint: 'u', roomCount: 16 + (i % 3) * 8, loopRate, entrance: (['edge-s', 'edge-e', 'edge-n', 'edge-w'] as const)[i % 4] });
        const level = generate(p).levels[0]!;
        const draft = growBuildingAttempts(p, new Rng(p.seed));
        expect(checkInvariants(generate(p), p), p.seed).toEqual([]);
        expect(courtErrors(draft, level, symOf(draft)), p.seed).toEqual([]);
        const court = level.rooms[0]!;
        const wings = level.connections.filter((c) => (c.a === court.id || c.b === court.id) && !level.rooms.find((r) => r.id === (c.a === court.id ? c.b : c.a))!.big);
        if (loopRate === 0) expect(wings, p.seed).toEqual([]);
        else {
          plans++;
          if (wings.length) withWings++;
        }
      }
    }
    expect(withWings).toBeGreaterThan(0.2 * plans);
    expect(withWings).toBeLessThan(plans);
  });
});

describe('emprise imposée', () => {
  const bands: Band[] = [{ h: 9, hw: 14 }, { h: 7, hw: 18 }, { h: 15, hw: 10 }];
  const params = normalizeParams({ seed: 'imp', symmetric: true, roomCount: 14 });

  test('bandes respectées', () => {
    const draft = growBuilding(new Rng('imp'), params, { bands });
    const { rects, bounds } = bandRects(bands);
    expect(draft.building!.footprint).toEqual(rects);
    expect(draft.bounds).toEqual(bounds);
    // Toute case de salle est dans une bande ou dans une rangée de mur traversée par la galerie d'axe.
    const inBand = new Set(rects.flatMap((r) => rectCells(r).map(pointKey)));
    for (const r of draft.rooms) {
      if (r.gallery) continue;
      for (const c of shapeCells(r.shape)) expect(inBand.has(pointKey(c))).toBe(true);
    }
    expect(lostSpace(draft)).toEqual([]);
  });

  test('cage d\'escalier imposée : une salle `stairs` à porte unique, son reflet aussi', () => {
    const { axis, rects } = bandRects(bands);
    const band1 = rects[1]!;
    // Dans l'aile gauche de la bande du milieu, contre le mur extérieur. (Placée à 4 cases du bord, elle couperait
    // de l'entrée la bande de 3 cases restée à l'extérieur, que le générateur change alors en vide.)
    const stair: Rect = { x: axis - 18, y: band1.y + 1, w: 4, h: 4 };
    const draft = growBuilding(new Rng('imp'), params, { bands, stairwells: [stair] });
    const stairs = draft.rooms.filter((r) => r.stairs).map((r) => r.shape.rect);
    expect(stairs).toContainEqual(stair);
    // Le reflet est une cage aussi (le plan reste symétrique).
    expect(stairs).toContainEqual(mirrorRect(stair, axis));
    expect(stairs).toHaveLength(2);
    // Restes minces autour de la cage : massifs déclarés ; plus aucune feature `stairwell`.
    expect(undeclaredVoids(draft)).toEqual([]);
    expect(draft.features!.filter((f) => f.kind === 'solid').length).toBeGreaterThan(0);
    expect(draft.features!.every((f) => f.kind === 'solid' || f.kind === 'void')).toBe(true);
    expect(lostSpace(draft)).toEqual([]);
    // Toujours un plan valide une fois finalisé : chaque cage a une porte et est atteinte.
    const level = finalize(draft, params, []).levels[0]!;
    expect(level.rooms.filter((r) => r.stairs).map((r) => r.shape.rect)).toContainEqual(stair);
    expect(stairsErrors(level)).toEqual([]);
    expect(reachable(level)).toBe(true);
  });
});

describe('pickFootprint', () => {
  test('emprise plus grande pour plus de salles', () => {
    const area = (bs: Band[]) => bs.reduce((s, b) => s + b.h * b.hw, 0);
    for (const kind of ['rect', 't', 'cross', 'u'] as const) {
      expect(area(pickFootprint(new Rng('a'), kind, 30))).toBeGreaterThan(area(pickFootprint(new Rng('a'), kind, 8)));
    }
  });
});

describe('cages d\'escalier et salles secrètes : une seule porte', () => {
  test('balayage de plans symétriques (dont sw3029) : une porte par cage et par salle secrète, tout atteignable', () => {
    const fps = ['rect', 't', 'cross', 'u'] as const;
    const entrances = ['edge-s', 'edge-n', 'edge-e', 'edge-w', 'center', 'edge-any'] as const;
    const counts = [2, 3, 4, 60, 30, 45];
    const loops = [0, 0.2, 0.5];
    const bad: string[] = [];
    for (let s = 2600; s < 3700; s++) {
      const p = normalizeParams({
        seed: 'sw' + s, symmetric: true, footprint: fps[s % 4], roomCount: counts[s % 6]!, roomShapes: s % 2 ? 'varied' : 'rect',
        loopRate: loops[s % 3]!, entrance: entrances[s % 6]!, doorMix: { locked: 10, secret: 20, portcullis: 10, arch: 10 },
      });
      const L = generate(p).levels[0]!;
      const adj = new Map<number, number[]>();
      for (const c of L.connections) {
        (adj.get(c.a) ?? adj.set(c.a, []).get(c.a)!).push(c.b);
        (adj.get(c.b) ?? adj.set(c.b, []).get(c.b)!).push(c.a);
      }
      const seen = new Set([1]);
      const q = [1];
      while (q.length) for (const j of adj.get(q.pop()!) ?? []) if (!seen.has(j)) { seen.add(j); q.push(j); }
      if (seen.size !== L.rooms.length) bad.push(`${p.seed} inatteignable`);
      const doorOf = (c: Level['connections'][number]): number | undefined =>
        c.via.kind === 'direct' || c.via.kind === 'gallery' ? c.via.door : undefined;
      const forced = (c: Level['connections'][number]): boolean => L.doors.find((d) => d.id === doorOf(c))?.forced === 'secret';
      for (const r of L.rooms) {
        const mine = L.connections.filter((c) => c.a === r.id || c.b === r.id);
        const secret = mine.length > 0 && mine.every(forced);
        if ((r.stairs || secret) && mine.length !== 1) bad.push(`${p.seed} salle ${r.id} : ${mine.length} portes`);
      }
    }
    expect(bad).toEqual([]);
  });
});
