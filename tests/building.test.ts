import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, type Point, type Rect } from '../src/core/geometry';
import type { Footprint, GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { hashString, Rng } from '../src/core/rng';
import { shapeCells } from '../src/core/shapes';
import { growBuilding, growBuildingAttempts } from '../src/gen/building/build';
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
 * Toute fenêtre 2×2 de l'emprise contient du sol ou un vide déclaré (`declared`, par défaut les seuls
 * `features`) : jamais deux murs parallèles collés.
 */
function lostSpace(draft: Draft, declared: readonly Rect[] = (draft.features ?? []).map((f) => f.rect)): string[] {
  const info = draft.building!;
  const inside = new Set(info.footprint.flatMap((r) => rectCells(r).map(pointKey)));
  const filled = new Set<string>();
  for (const r of draft.rooms) for (const c of shapeCells(r.shape)) filled.add(pointKey(c));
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

function symmetryErrors(level: Level): string[] {
  const b = level.bounds;
  const axis = b.x + (b.w - 1) / 2;
  const errors: string[] = [];
  if (!Number.isInteger(axis)) errors.push(`axe non entier (${axis})`);
  const rects = new Set(level.rooms.map((r) => `${r.shape.kind}:${rectKey(rectOf(r.shape))}`));
  for (const r of level.rooms) {
    const m = mirrorRect(rectOf(r.shape), axis);
    if (!rects.has(`${r.shape.kind}:${rectKey(m)}`)) errors.push(`salle ${r.id} sans miroir`);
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

describe('bâtiment symétrique : balayage', () => {
  const FOOTPRINTS: Footprint[] = ['rect', 't', 'cross', 'u'];
  const COUNTS = [5, 12, 25];
  for (const footprint of FOOTPRINTS) {
    test(`emprise ${footprint} : 15 seeds`, () => {
      for (let i = 0; i < 15; i++) {
        const p = normalizeParams({ seed: `sym-${footprint}-${i}`, symmetric: true, footprint, roomCount: COUNTS[i % 3]! });
        const d = generate(p);
        const level = d.levels[0]!;
        const tag = `${p.seed} (${p.roomCount})`;
        expect(checkInvariants(d, p), tag).toEqual([]);
        expect(symmetryErrors(level), tag).toEqual([]);
        expect(reachable(level), tag).toBe(true);
        // Aucune case partagée.
        const cells = level.rooms.flatMap((r) => shapeCells(r.shape).map(pointKey));
        expect(new Set(cells).size, tag).toBe(cells.length);
        // Entrée = galerie d'axe ; une grande salle ; des galeries.
        expect(level.rooms[0]!.gallery, tag).toBe(true);
        expect(level.rooms.filter((r) => r.big).length, tag).toBe(1);
        // Nombre de salles (galeries exclues) : à 3 près, ou avertissement.
        const n = level.rooms.filter((r) => !r.gallery).length;
        const short = d.warnings.some((w) => w.code === 'rooms-short');
        expect(Math.abs(n - p.roomCount) <= 3 || (short && n < p.roomCount), `${tag} : ${n} salles`).toBe(true);
        expect(n, tag).toBeLessThanOrEqual(p.roomCount + 2);
        // Pas d'espace perdu (plan intermédiaire, mêmes tirages que generate).
        const draft = growBuildingAttempts(p, new Rng(p.seed));
        expect(draft.rooms.length, tag).toBe(level.rooms.length);
        // Sans cage imposée, aucun vide : une pièce que l'arbre de portes n'atteint pas ferait échouer ici.
        expect(draft.building!.voids, tag).toEqual([]);
        expect(lostSpace(draft), tag).toEqual([]);
      }
    });
  }
  test('entrée centrale : un bord est pris (invariants)', () => {
    const p = normalizeParams({ seed: 'sym-centre', symmetric: true, entrance: 'center' });
    expect(checkInvariants(generate(p), p)).toEqual([]);
  });
  test('déterminisme', () => {
    const p = normalizeParams({ seed: 'sym-det', symmetric: true, roomCount: 20 });
    expect(generate(p)).toEqual(generate(p));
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

  test('cage d\'escalier imposée conservée', () => {
    const { axis, rects } = bandRects(bands);
    const band1 = rects[1]!;
    // Dans l'aile gauche de la bande du milieu, contre le mur extérieur. (Placée à 4 cases du bord, elle couperait
    // de l'entrée la bande de 3 cases restée à l'extérieur, que le générateur change alors en vide.)
    const stair: Rect = { x: axis - 18, y: band1.y + 1, w: 4, h: 4 };
    const draft = growBuilding(new Rng('imp'), params, { bands, stairwells: [stair] });
    const floor = new Set(draft.rooms.flatMap((r) => shapeCells(r.shape).map(pointKey)));
    for (const c of rectCells(stair)) expect(floor.has(pointKey(c))).toBe(false);
    expect(draft.features).toContainEqual({ kind: 'stairwell', rect: stair });
    // Le reflet est un vide aussi (le plan reste symétrique).
    for (const c of rectCells(mirrorRect(stair, axis))) expect(floor.has(pointKey(c))).toBe(false);
    // Seuls vides : la cage (agrandie des restes trop minces) et son reflet ; aucune pièce coupée de l'entrée.
    const voids = draft.building!.voids;
    expect(voids).toHaveLength(2);
    const inside = (r: Rect, s: Rect) => s.x >= r.x && s.y >= r.y && s.x + s.w <= r.x + r.w && s.y + s.h <= r.y + r.h;
    expect(voids.some((v) => inside(v, stair))).toBe(true);
    expect(voids.some((v) => inside(v, mirrorRect(stair, axis)))).toBe(true);
    expect(lostSpace(draft, voids)).toEqual([]);
    // Toujours un plan valide une fois finalisé.
    const level = finalize(draft, params, []).levels[0]!;
    expect(level.features).toContainEqual({ kind: 'stairwell', rect: stair });
    expect(reachable(level)).toBe(true);
  });
});

describe('pickFootprint', () => {
  test('emprise plus grande pour plus de salles', () => {
    const area = (bs: Band[]) => bs.reduce((s, b) => s + b.h * b.hw, 0);
    for (const kind of ['rect', 't', 'cross'] as const) {
      expect(area(pickFootprint(new Rng('a'), kind, 30))).toBeGreaterThan(area(pickFootprint(new Rng('a'), kind, 8)));
    }
  });
});
