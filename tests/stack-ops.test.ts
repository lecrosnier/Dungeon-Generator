import { describe, expect, test } from 'vitest';
import type { GenerationParams } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import type { DungeonStack, FrozenContour, LevelSpec, Stairway } from '../src/core/stack';
import { addLevel, generateStack, newDungeon, removeLevel, rerollLevel, stairKind, updateLevel } from '../src/core/stackOps';
import { stackFromQuery, stackToQuery } from '../src/core/stackQuery';
import type { StateId, ThemeId } from '../src/decor/ids';
import { hashDungeon } from '../src/gen/generate';
import { contourOf } from '../src/gen/level';
import { contourFloors } from '../src/gen/fallback';
import { shapeCells } from '../src/core/shapes';
import { DEFAULT_RENDER } from '../src/render/options';
import { canHavePillars } from '../src/core/retouches';
import { assignFunctions } from '../src/decor/assign';
import { getTheme } from '../src/decor/themes';
import { placeStairway } from '../src/gen/stairPlacement';
import { checkStackInvariants } from './invariants';
import { pointKey, rectCells, rectsOverlap } from '../src/core/geometry';
import { doorApproach, floorOwners } from '../src/decor/openings';

type Ambiance = LevelSpec['ambiance'];

function ground(params: Partial<GenerationParams>, theme: ThemeId | 'none' = 'none', retouchesQuery = '', state: StateId = 'active'): DungeonStack {
  return {
    levels: [{
      floor: 0,
      params: normalizeParams({ roomCount: 12, ...params }),
      ambiance: { theme, state, decor: true, environment: 'underground' },
      retouchesQuery,
    }],
    stairways: [],
  };
}

const seedFor = (tag: string) => (floor: number) => `${tag}/${floor}`;
const spec = (s: DungeonStack, floor: number) => s.levels.find((l) => l.floor === floor)!;
const hashes = (s: DungeonStack) => new Map([...generateStack(s).levels].map(([f, d]) => [f, hashDungeon(d)]));

/** Lieux variés : château symétrique, tour de sorcier, crypte, nain, mine (mixte), antre (grottes). */
const GROUNDS: [string, Partial<GenerationParams>, ThemeId | 'none'][] = [
  ['castle', { symmetric: true }, 'castle'],
  ['temple', { symmetric: true, roomShapes: 'varied', footprint: 't' }, 'temple'],
  ['wizard', { roomShapes: 'varied', roundRooms: 3 }, 'wizard'],
  ['crypt-u', { symmetric: true, roomShapes: 'varied', footprint: 'u' }, 'crypt'],
  ['dwarf', {}, 'dwarf'],
  ['mine', { roomShapes: 'mixed' }, 'mine'],
  ['dragon', { roomShapes: 'caves', bigRooms: 1, bigRoomSize: 'xlarge' }, 'dragon'],
  ['plain', { connectionPreference: 'direct' }, 'none'],
];

function expectValid(s: DungeonStack): void {
  expect(checkStackInvariants(s, generateStack(s))).toEqual([]);
}

/** Pile de trois niveaux (étage, rez-de-chaussée, sous-sol) d'un lieu. */
function three(i: number): DungeonStack {
  const [name, p, theme] = GROUNDS[i % GROUNDS.length]!;
  const s0 = ground({ ...p, seed: `${name}${i}` }, theme, 'pil=1');
  return addLevel(addLevel(s0, 'up', seedFor(`${name}${i}`)), 'down', seedFor(`${name}${i}`));
}

describe('ajouter et retirer un niveau', () => {
  test('le rez-de-chaussée et ses retouches ne bougent pas, pendant et après', () => {
    for (let i = 0; i < 16; i++) {
      const [name, p, theme] = GROUNDS[i % GROUNDS.length]!;
      const s0 = ground({ ...p, seed: `ar${i}` }, theme, 'pil=1&dk=2:l');
      const h0 = hashes(s0).get(0);
      for (const dir of ['up', 'down'] as const) {
        const s1 = addLevel(s0, dir, seedFor(name));
        expect(s1.levels).toHaveLength(2);
        expect(hashes(s1).get(0)).toBe(h0);
        expect(spec(s1, 0).retouchesQuery).toBe('pil=1&dk=2:l');
        expectValid(s1);
        const f = dir === 'up' ? 1 : -1;
        const s2 = removeLevel(s1, f);
        expect(s2).toEqual(s0);
        expect(hashes(s2).get(0)).toBe(h0);
      }
    }
  });

  test('ajouter un deuxième sous-sol ne change pas les trois autres niveaux', () => {
    for (let i = 0; i < 8; i++) {
      const s = three(i);
      const before = hashes(s);
      const s2 = addLevel(s, 'down', seedFor(`d${i}`));
      const after = hashes(s2);
      for (const f of [1, 0, -1]) expect(after.get(f)).toBe(before.get(f));
      expectValid(s2);
      expect(removeLevel(s2, -2)).toEqual(s);
    }
  });

  test('la zone évite les piliers retouchés et suit les fonctions du voisin', () => {
    let differs = 0;
    for (let i = 0; i < 20; i++) {
      const base = ground({ seed: `pil${i}`, roomShapes: 'varied' }, 'dwarf');
      const lv = generateStack(base).levels.get(0)!.levels[0]!;
      const ids = lv.rooms.filter(canHavePillars).map((r) => r.id);
      const s = { ...base, levels: [{ ...base.levels[0]!, retouchesQuery: `pil=${ids.join(',')}` }] };
      const functions = assignFunctions(lv, getTheme('dwarf'), `pil${i}`);
      const withPillars = placeStairway(lv, { theme: 'dwarf', direction: 'down', functions, pillarRooms: ids, contour: contourOf(generateStack(s).levels.get(0)!) });
      const without = placeStairway(lv, { theme: 'dwarf', direction: 'down', functions });
      expect(addLevel(s, 'down', seedFor('p')).stairways[0]!.at).toEqual(withPillars);
      if (JSON.stringify(withPillars) !== JSON.stringify(without)) differs++;
    }
    expect(differs).toBeGreaterThan(0);
  });

  test('les opérations ne modifient pas la pile reçue', () => {
    const s = three(0);
    const copy = structuredClone(s);
    addLevel(s, 'up', seedFor('x'));
    removeLevel(s, 1);
    rerollLevel(s, 0, 'autre');
    updateLevel(s, 0, { ...spec(s, 0).params, roomCount: 9 }, spec(s, 0).ambiance);
    newDungeon(s, seedFor('n'));
    expect(s).toEqual(copy);
  });
});

describe('relancer un niveau', () => {
  test('relancer le sous-sol laisse l\'étage et le rez-de-chaussée identiques', () => {
    for (let i = 0; i < 8; i++) {
      const s = three(i);
      const before = hashes(s);
      const r = rerollLevel({ ...s, levels: s.levels.map((l) => (l.floor === -1 ? { ...l, retouchesQuery: 'pil=2' } : l)) }, -1, `autre${i}`);
      const after = hashes(r);
      expect(after.get(1)).toBe(before.get(1));
      expect(after.get(0)).toBe(before.get(0));
      expect(after.get(-1)).not.toBe(before.get(-1));
      expect(spec(r, -1).retouchesQuery).toBe('');
      expect(spec(r, 0).retouchesQuery).toBe('pil=1');
      expectValid(r);
    }
  });

  test('relancer le rez-de-chaussée (Review Focus 3) : voisins et contour inchangés, escaliers accessibles', () => {
    for (let i = 0; i < 16; i++) {
      const s = three(i);
      const before = hashes(s);
      const contour = contourOf(generateStack(s).levels.get(0)!);
      const r = rerollLevel(s, 0, `relance${i}`);
      const g = generateStack(r);
      expect(hashes(r).get(1)).toBe(before.get(1));
      expect(hashes(r).get(-1)).toBe(before.get(-1));
      expect(spec(r, 0).contour).toEqual(contour);
      // plan de secours : salles taillées dans le rectangle du contour
      const fell = g.warnings.some((w) => w.floor === 0 && w.warning.code === 'stair-fallback');
      if (!fell) expect(contourOf(g.levels.get(0)!)).toEqual(contour);
      expect(spec(r, 0).retouchesQuery).toBe('');
      expect(g.stairways).toHaveLength(2);
      expect(r.stairways.every((st) => !st.placed)).toBe(true);
      expect(checkStackInvariants(r, g)).toEqual([]);
    }
  });

  test('relancer un niveau du milieu (étage 1 entre 2 et 0) : les autres identiques, ses escaliers respectés', () => {
    for (let i = 0; i < 8; i++) {
      const s = addLevel(three(i), 'up', seedFor(`m${i}`));
      const before = hashes(s);
      const r = rerollLevel(s, 1, `milieu${i}`);
      const after = hashes(r);
      for (const f of [2, 0, -1]) expect(after.get(f)).toBe(before.get(f));
      expect(after.get(1)).not.toBe(before.get(1));
      expect(r.stairways.filter((st) => st.upper === 2 || st.lower === 1).every((st) => !st.placed)).toBe(true);
      const g = generateStack(r);
      expect(g.stairways).toHaveLength(3);
      expect(checkStackInvariants(r, g)).toEqual([]);
    }
  });

  test('retirer un voisin ne régénère jamais le niveau restant, même relancé depuis (zones gardées)', () => {
    for (let i = 0; i < 12; i++) {
      // rez-de-chaussée relancé après l'ajout du sous-sol, puis sous-sol retiré : le rez-de-chaussée reste seul
      const s1 = addLevel(ground({ ...GROUNDS[i % GROUNDS.length]![1], seed: `k${i}` }, GROUNDS[i % GROUNDS.length]![2]), 'down', seedFor(`k${i}`));
      const r1 = rerollLevel(s1, 0, `kr${i}`);
      const withPil = { ...r1, levels: r1.levels.map((l) => (l.floor === 0 ? { ...l, retouchesQuery: 'pil=1' } : l)) };
      const h = hashes(withPil).get(0);
      const alone = removeLevel(withPil, -1);
      expect(alone.levels).toHaveLength(1);
      const removedStair = r1.stairways[0]!;
      expect(spec(alone, 0).kept).toEqual([removedStair.spiral ? { at: removedStair.at, spiral: true } : { at: removedStair.at }]);
      expect(spec(alone, 0).retouchesQuery).toBe('pil=1');
      expect(hashes(alone).get(0)).toBe(h);
      expectValid(alone);
      // lien : zones gardées comprises
      expect(hashes(stackFromQuery(stackToQuery(alone, DEFAULT_RENDER)).stack).get(0)).toBe(h);
      // de nouveau un sous-sol : rien ne bouge, l'escalier évite la zone gardée
      const again = addLevel(alone, 'down', seedFor(`k2${i}`));
      expect(hashes(again).get(0)).toBe(h);
      expectValid(again);
      // relancé, il oublie ses zones gardées
      expect(spec(rerollLevel(alone, 0, 'x'), 0).kept).toBeUndefined();

      // niveau du milieu : étage 1 relancé après l'ajout de l'étage 2, puis l'étage 2 retiré
      const s3 = addLevel(three(i), 'up', seedFor(`k${i}`));
      const r3 = rerollLevel(s3, 1, `km${i}`);
      const before = hashes(r3);
      const top = r3.levels[0]!.floor;
      expect(top).toBe(2);
      const removed = removeLevel(r3, top);
      const after = hashes(removed);
      for (const [f, hf] of after) expect(hf).toBe(before.get(f));
      expect(spec(removed, top - 1).kept).toHaveLength(1);
      expectValid(removed);
    }
  });

  test('un niveau seul relancé retrouve un contour libre', () => {
    const s = addLevel(ground({ seed: 'seul', symmetric: true }, 'castle'), 'down', seedFor('seul'));
    const rerolled = rerollLevel(s, 0, 'seul2');
    expect(spec(rerolled, 0).contour).toBeDefined();
    const alone = removeLevel(rerolled, -1);
    expect(spec(alone, 0).contour).toBeDefined();
    const free = rerollLevel(alone, 0, 'seul3');
    expect(spec(free, 0).contour).toBeUndefined();
    expect(hashDungeon(generateStack(free).levels.get(0)!)).toBe(hashDungeon(generateStack(ground({ seed: 'seul3', symmetric: true }, 'castle')).levels.get(0)!));
  });
});

describe('changer un réglage', () => {
  test('de symétrique à Grottes puis retour (Review Focus 4) : contour, escaliers accessibles, au pire secours', () => {
    for (let i = 0; i < 8; i++) {
      const s = three(i * 4); // château et donjon en U
      const p = spec(s, 0).params;
      const amb = spec(s, 0).ambiance;
      const before = hashes(s);
      const caves = updateLevel(s, 0, { ...p, roomShapes: 'caves', symmetric: false }, amb);
      expect(spec(caves, 0).contour?.kind).toBe('zone');
      const g = generateStack(caves);
      expect(checkStackInvariants(caves, g)).toEqual([]);
      expect(g.warnings.every((w) => w.warning.code === 'stair-fallback' || w.floor !== 0 || w.warning.code === 'rooms-short' || w.warning.code === 'big-short')).toBe(true);
      expect(hashes(caves).get(1)).toBe(before.get(1));
      expect(hashes(caves).get(-1)).toBe(before.get(-1));
      const back = updateLevel(caves, 0, { ...p, symmetric: true }, amb);
      const g2 = generateStack(back);
      expect(checkStackInvariants(back, g2)).toEqual([]);
      const zone = spec(caves, 0).contour!;
      if (spec(back, 0).contour?.kind === 'bands') {
        const lv = g2.levels.get(0)!.levels[0]!;
        const z = zone.kind === 'zone' ? zone.rect : null;
        expect(z && lv.bounds.x >= z.x && lv.bounds.y >= z.y && lv.bounds.x + lv.bounds.w <= z.x + z.w && lv.bounds.y + lv.bounds.h <= z.y + z.h).toBe(true);
      }
    }
  });

  test('un réglage sans effet sur le tracé ne fige rien ; l\'ambiance seule ne régénère rien', () => {
    const s = three(4);
    const p = spec(s, 0).params;
    const doors = updateLevel(s, 0, { ...p, doorMix: { ...p.doorMix, locked: 40 } }, spec(s, 0).ambiance);
    expect(spec(doors, 0).contour).toBeUndefined();
    expect(doors.stairways).toEqual(s.stairways);
    const amb = updateLevel(s, 0, p, { ...spec(s, 0).ambiance, state: 'ruined' });
    expect(hashes(amb)).toEqual(hashes(s));
  });

  test('changer le nombre de salles du rez-de-chaussée fige son contour et garde les voisins', () => {
    for (let i = 0; i < 8; i++) {
      const s = three(i);
      const before = hashes(s);
      const contour = contourOf(generateStack(s).levels.get(0)!);
      const u = updateLevel(s, 0, { ...spec(s, 0).params, roomCount: 7 }, spec(s, 0).ambiance);
      expect(spec(u, 0).contour).toEqual(contour);
      expect(hashes(u).get(1)).toBe(before.get(1));
      expect(hashes(u).get(-1)).toBe(before.get(-1));
      expectValid(u);
    }
  });
});

/**
 * Rez-de-chaussée symétrique, « + sous-sol », sous-sol passé en classique puis de nouveau symétrique avec 1,4 × ses
 * salles : ses bandes sont introuvables, sa zone reste. Undefined si les bandes ont été trouvées.
 */
function zoneBasement(i: number): DungeonStack | undefined {
  const seed = `w${i}`;
  const amb: Ambiance = { theme: 'none', state: 'active', decor: true, environment: 'underground' };
  let s: DungeonStack = { levels: [{ floor: 0, params: normalizeParams({ seed, symmetric: true }), ambiance: amb, retouchesQuery: '' }], stairways: [] };
  s = addLevel(s, 'down', (f) => `${seed}-${f}`);
  const p = spec(s, -1).params;
  s = updateLevel(s, -1, { ...p, symmetric: false }, amb);
  s = updateLevel(s, -1, { ...p, symmetric: true, roomCount: Math.round(p.roomCount * 1.4) }, amb);
  s = { ...s, levels: s.levels.map((l) => (l.floor === -1 ? { ...l, retouchesQuery: 'pil=1' } : l)) };
  return spec(s, -1).contour?.kind === 'zone' ? s : undefined;
}

const groundSymmetric = (s: DungeonStack, symmetric: boolean): DungeonStack =>
  updateLevel(s, 0, { ...spec(s, 0).params, symmetric }, spec(s, 0).ambiance);

describe('orientation figée avec le niveau (§5.3, §6.1)', () => {
  test('le rez-de-chaussée passe de symétrique à classique et retour : un sous-sol symétrique dans une zone ne bouge pas', () => {
    let built = 0;
    for (let i = 0; i < 60; i++) {
      const s = zoneBasement(i);
      if (!s) continue;
      const g = generateStack(s);
      if (!g.warnings.some((w) => w.floor === -1 && w.warning.code === 'stair-fallback')) built++;
      const before = hashDungeon(g.levels.get(-1)!);
      const classic = groundSymmetric(s, false);
      expect(hashes(classic).get(-1)).toBe(before);
      expect(spec(classic, -1).retouchesQuery).toBe('pil=1');
      expect(hashes(stackFromQuery(stackToQuery(classic, DEFAULT_RENDER)).stack).get(-1)).toBe(before);
      const back = groundSymmetric(classic, true);
      expect(hashes(back).get(-1)).toBe(before);
      expect(spec(back, -1).retouchesQuery).toBe('pil=1');
    }
    expect(built).toBeGreaterThan(0);
  }, 120_000);

  test('lien d\'avant (zone sans bord) : le bord suivi est figé quand le rez-de-chaussée change', () => {
    for (let i = 0; i < 20; i++) {
      const s = zoneBasement(i);
      if (!s) continue;
      const old: DungeonStack = { ...s, levels: s.levels.map((l) => (l.floor === -1 && l.contour?.kind === 'zone' ? { ...l, contour: { kind: 'zone', rect: l.contour.rect } } : l)) };
      const before = hashes(old).get(-1);
      expect(before).toBe(hashes(s).get(-1));
      expect(hashes(groundSymmetric(old, false)).get(-1)).toBe(before);
    }
  }, 60_000);
});

describe('limites et réglages par défaut', () => {
  test('5 niveaux au plus ; le rez-de-chaussée et les niveaux du milieu ne se retirent pas', () => {
    let s = ground({ seed: 'cinq' }, 'dwarf');
    for (const dir of ['up', 'down', 'up', 'down'] as const) s = addLevel(s, dir, seedFor('cinq'));
    expect(s.levels.map((l) => l.floor)).toEqual([2, 1, 0, -1, -2]);
    expect(s.stairways.map((st) => [st.id, st.upper, st.lower])).toEqual([['A', 2, 1], ['B', 1, 0], ['C', 0, -1], ['D', -1, -2]]);
    expect(addLevel(s, 'up', seedFor('x'))).toBe(s);
    expect(addLevel(s, 'down', seedFor('x'))).toBe(s);
    expect(removeLevel(s, 0)).toBe(s);
    expect(removeLevel(s, 1)).toBe(s);
    expect(removeLevel(s, -1)).toBe(s);
    expect(removeLevel(s, 2).levels.map((l) => l.floor)).toEqual([1, 0, -1, -2]);
    expectValid(s);
  });

  test('nouvel étage : 60 % des salles (au moins 4), Variées au-dessus d\'une grotte ; sous-sol : même nombre', () => {
    const caves = ground({ seed: 'g', roomShapes: 'caves', roomCount: 15 }, 'dragon', '', 'ruined');
    const up = spec(addLevel(caves, 'up', seedFor('g')), 1);
    expect(up.params.roomCount).toBe(9);
    expect(up.params.roomShapes).toBe('varied');
    expect(up.params.seed).toBe('g/1');
    expect(up.ambiance).toMatchObject({ theme: 'dragon', state: 'ruined' });
    expect(up.retouchesQuery).toBe('');
    const small = spec(addLevel(ground({ seed: 'p', roomCount: 5 }), 'up', seedFor('p')), 1);
    expect(small.params.roomCount).toBe(4);
    const down = spec(addLevel(caves, 'down', seedFor('g')), -1);
    expect(down.params.roomCount).toBe(15);
    expect(down.params.roomShapes).toBe('caves');
    expect(down.ambiance.environment).toBe('underground');
    const castle = spec(addLevel(ground({ seed: 'c', symmetric: true }, 'castle'), 'up', seedFor('c')), 1);
    expect(castle.params.symmetric).toBe(true);
    expect(castle.contour?.kind).toBe('bands');
  });

  test('tour de sorcier : les deux escaliers d\'un niveau du milieu ont la même zone', () => {
    for (let i = 0; i < 8; i++) {
      const s0 = ground({ seed: `tour${i}`, roomShapes: 'varied', roundRooms: 3 }, 'wizard');
      const s = addLevel(addLevel(addLevel(s0, 'up', seedFor(`t${i}`)), 'up', seedFor(`t${i}`)), 'down', seedFor(`t${i}`));
      const at = (u: number) => s.stairways.find((st) => st.upper === u)!.at;
      expect(at(2)).toEqual(at(1));
      expect(at(1)).toEqual(at(0));
      expectValid(s);
    }
  });

  test('nouveau donjon : nouvelles seeds, mêmes niveaux et réglages, escaliers reconstruits', () => {
    for (let i = 0; i < 6; i++) {
      const s = addLevel(three(i), 'up', seedFor('n'));
      const n = newDungeon(s, seedFor(`neuf${i}`));
      expect(n.levels.map((l) => l.floor)).toEqual(s.levels.map((l) => l.floor));
      for (const l of n.levels) {
        expect(l.params.seed).toBe(`neuf${i}/${l.floor}`);
        expect({ ...l.params, seed: '' }).toEqual({ ...spec(s, l.floor).params, seed: '' });
        expect(l.ambiance).toEqual(spec(s, l.floor).ambiance);
        expect(l.retouchesQuery).toBe('');
      }
      expect(spec(n, 0).contour).toBeUndefined();
      expectValid(n);
    }
  });
});

describe('symétrie d\'un étage : son propre réglage seulement (choix B)', () => {
  /** Séquence de la revue : + étage sur un rez-de-chaussée classique, puis rez-de-chaussée → symétrique. */
  const review = (seed: string): DungeonStack => groundSymmetric(addLevel(ground({ seed }), 'up', seedFor(seed)), true);

  test('séquence de la revue : l\'étage reste classique à chaque étape, Nouveau donjon compris', () => {
    for (const seed of ['review', 'r1', 'r2', 'r3', 'r4', 'r5']) {
      const added = addLevel(ground({ seed }), 'up', seedFor(seed));
      expect(spec(added, 1).params.symmetric).toBe(false);
      const sym = review(seed);
      expect(spec(sym, 0).params.symmetric).toBe(true);
      expect(spec(sym, 1).params.symmetric).toBe(false);
      expectValid(sym);
      const n = newDungeon(sym, seedFor(`neuf-${seed}`));
      expect(spec(n, 1).params.symmetric).toBe(false);
      expect(spec(n, 0).params.symmetric).toBe(true);
      expectValid(n);
      const again = newDungeon(n, seedFor(`encore-${seed}`));
      expect(spec(again, 1).params.symmetric).toBe(false);
      expectValid(again);
    }
  });

  test('un nouvel étage au-dessus d\'un niveau symétrique est symétrique par défaut', () => {
    const s = removeLevel(review('review'), 1);
    const up = spec(addLevel(s, 'up', seedFor('de-nouveau')), 1);
    expect(up.params.symmetric).toBe(true);
    expect(up.contour?.kind).toBe('bands');
  });

  test('lien avec un étage classique au-dessus d\'un symétrique : se régénère à l\'identique, dans le contour du dessous', () => {
    for (const seed of ['review', 'r1', 'r2']) {
      for (const s of [review(seed), newDungeon(review(seed), seedFor(`neuf-${seed}`))]) {
        const back = stackFromQuery(stackToQuery(s, DEFAULT_RENDER)).stack;
        expect(back).toEqual(s);
        expect(hashes(back)).toEqual(hashes(s));
        expect(spec(back, 1).params.symmetric).toBe(false);
        expectValid(back);
      }
    }
  });

  test('étage 2 au-dessus d\'un étage 1 classique sur un rez-de-chaussée symétrique : un réglage de l\'étage 1 ne change pas l\'étage 2', () => {
    for (const seed of ['review', 'r1', 'r2', 'r3']) {
      const s = addLevel(review(seed), 'up', seedFor(seed));
      expect(spec(s, 1).params.symmetric).toBe(false);
      expectValid(s);
      const before = hashes(s).get(2);
      const p1 = spec(s, 1).params;
      for (const change of [{ roomCount: p1.roomCount + 3 }, { loopRate: p1.loopRate > 0 ? 0 : 0.3 }, { roomShapes: 'varied' as const }]) {
        const t = updateLevel(s, 1, { ...p1, ...change }, spec(s, 1).ambiance);
        expect(spec(t, 1).params.symmetric, `${seed} ${JSON.stringify(change)}`).toBe(false);
        expect(hashes(t).get(2), `${seed} ${JSON.stringify(change)}`).toBe(before);
        expect(checkStackInvariants(t, generateStack(t)), `${seed} ${JSON.stringify(change)}`).toEqual([]);
      }
    }
  });

  test('même pile : une retouche du plan de l\'étage 1 (piliers) ou son Autre tirage ne change pas l\'étage 2', () => {
    for (const seed of ['review', 'r1', 'r2', 'r3']) {
      const s = addLevel(review(seed), 'up', seedFor(seed));
      const before = hashes(s).get(2);
      const pillars = { ...s, levels: s.levels.map((l) => (l.floor === 1 ? { ...l, retouchesQuery: 'pil=1' } : l)) };
      for (const [tag, t] of [['piliers', pillars], ['autre tirage', rerollLevel(s, 1, `tirage-${seed}`)]] as const) {
        expect(spec(t, 1).params.symmetric, `${seed} ${tag}`).toBe(false);
        expect(hashes(t).get(2), `${seed} ${tag}`).toBe(before);
        expect(checkStackInvariants(t, generateStack(t)), `${seed} ${tag}`).toEqual([]);
      }
    }
  });

  test('décocher Symétrique sur un étage au-dessus d\'un château : l\'étage reste dans l\'emprise du dessous', () => {
    for (let i = 0; i < 8; i++) {
      const s0 = ground({ seed: `ch${i}`, symmetric: true }, 'castle');
      const s = addLevel(addLevel(s0, 'up', seedFor(`ch${i}`)), 'up', seedFor(`ch${i}`));
      const before = hashes(s);
      const classic = updateLevel(s, 1, { ...spec(s, 1).params, symmetric: false }, spec(s, 1).ambiance);
      expect(spec(classic, 1).params.symmetric).toBe(false);
      expect(hashes(classic).get(0)).toBe(before.get(0));
      expect(hashes(classic).get(2)).toBe(before.get(2));
      expectValid(classic);
      const n = newDungeon(classic, seedFor(`neuf-ch${i}`));
      expect(spec(n, 1).params.symmetric).toBe(false);
      expectValid(n);
    }
  });
});

describe('forme des escaliers', () => {
  const level = (theme: ThemeId | 'none', p: Partial<GenerationParams> = {}, state: StateId = 'active'): LevelSpec => ({
    floor: 0, params: normalizeParams({ seed: 'k', ...p }), retouchesQuery: '',
    ambiance: { theme, state, decor: true, environment: 'underground' } satisfies Ambiance,
  });
  test('une ligne de la table par cas', () => {
    expect(stairKind(level('castle', { symmetric: true }))).toBe('stairs');
    expect(stairKind(level('castle', { symmetric: true }, 'ruined'))).toBe('stairs');
    expect(stairKind(level('wizard', { roomShapes: 'varied' }))).toBe('spiral');
    expect(stairKind(level('dwarf'))).toBe('stairs');
    expect(stairKind(level('none', { roomShapes: 'varied' }))).toBe('stairs');
    expect(stairKind(level('goblin', { roomShapes: 'mixed' }))).toBe('ladder');
    expect(stairKind(level('crypt', { roomShapes: 'varied' }, 'ruined'))).toBe('ladder');
    expect(stairKind(level('dragon', { roomShapes: 'caves' }))).toBe('shaft');
    expect(stairKind(level('cave', { roomShapes: 'cavern' }))).toBe('shaft');
    expect(stairKind(level('none', { roomShapes: 'caves' }))).toBe('shaft');
    expect(stairKind(level('mine', { roomShapes: 'mixed' }))).toBe('ramp');
  });
});

describe('lien abîmé (Review Focus 2)', () => {
  test('un escalier dont une zone sort du contour d\'un niveau est ignoré, sans erreur', () => {
    const s = addLevel(ground({ seed: 'lien' }, 'dwarf'), 'down', seedFor('lien'));
    const ok = stackToQuery(s, DEFAULT_RENDER);
    expect(generateStack(stackFromQuery(ok).stack).stairways).toHaveLength(1);
    const st = s.stairways[0]!;
    const far: Stairway = { ...st, at: [{ x: 500, y: 500, w: 3, h: 3 }] };
    const edge = spec(s, -1).contour!;
    const r = edge.kind === 'zone' ? edge.rect : { x: 0, y: 0, w: 0, h: 0 };
    const onEdge: Stairway = { ...st, at: [{ x: r.x, y: r.y + 5, w: 3, h: 3 }] };
    for (const bad of [far, onEdge]) {
      const q = stackToQuery({ ...s, stairways: [bad] }, DEFAULT_RENDER);
      const g = generateStack(stackFromQuery(q).stack);
      expect(g.stairways).toEqual([]);
      expect(g.levels.size).toBe(2);
    }
  });

  test('contours et zones de taille nulle ou absurdes : ignorés, jamais d\'exception', () => {
    const links = [
      'seed=a&nv=0,-1&s1.ct=z:0,0,0,0&st=A:0:-1:4,4,3,3',
      'seed=a&nv=0,-1&ct=b:s:0,0:0x0,0x0&st=A:0:-1:4,4,0,0',
      'seed=a&nv=0,-1&ct=b:s:0,0:2x1,1x1&s1.ct=z:0,0,3,3&st=A:0:-1:1,1,3,3',
      'seed=a&nv=1,0&e1.ct=z:-2,-2,5,5&e1.shapes=caves&st=A:1:0:4,4,3,3',
      'seed=a&nv=1,0,-1&ct=z:0,0,7,7&e1.sym=1&e1.ct=b:n:0,0:5x4,3x9x7&st=A:1:0:4,4,3,3;B:0:-1:4,4,3,3',
      'seed=a&nv=0,-1&ct=z:0,0,99999,99999&st=A:0:-1:4,4,3,3:p',
    ];
    for (const q of links) {
      const { stack } = stackFromQuery(q);
      expect(() => generateStack(stack)).not.toThrow();
      expect(() => addLevel(stack, 'down', seedFor('z'))).not.toThrow();
      expect(() => rerollLevel(stack, 0, 'zz')).not.toThrow();
    }
    expect(stackFromQuery('seed=a&nv=0,-1&s1.ct=z:0,0,0,0').stack.levels[1]!.contour).toBeUndefined();
    expect(stackFromQuery('seed=a&nv=0,-1&s1.ct=b:s:0,0:0x0,5x4').stack.levels[1]!.contour).toBeUndefined();
    expect(stackFromQuery('seed=a&nv=0,-1&st=A:0:-1:4,4,0,3').stack.stairways).toEqual([]);
  });

  test('lien de pile : aller-retour, extrémité posée comprise', () => {
    const s = three(1);
    expect(s.stairways.some((st) => st.placed)).toBe(true);
    const back = stackFromQuery(stackToQuery(s, DEFAULT_RENDER)).stack;
    expect(back).toEqual(s);
    expect(hashes(back)).toEqual(hashes(s));
  });
});

describe('colimaçon de la tour (§6.1 bis) : pièce ronde dédiée ou coin, jamais contre une porte', () => {
  /** Tours de 3 niveaux : étage, rez-de-chaussée, sous-sol ; une sur deux par `newDungeon`. */
  function tower(i: number): DungeonStack {
    const s0 = ground({ seed: `col${i}`, roomShapes: 'varied', roundRooms: 3 }, 'wizard');
    const s = addLevel(addLevel(s0, 'up', seedFor(`col${i}`)), 'down', seedFor(`col${i}`));
    return i % 2 === 0 ? s : newDungeon(s, seedFor(`nd${i}`));
  }

  test('30 tours : coin sans porte ni abord sur le niveau existant, pièce ronde à une porte sur les niveaux générés', () => {
    let crowded = 0;
    for (let i = 0; i < 30; i++) {
      const s = tower(i);
      const gen = generateStack(s);
      expect(checkStackInvariants(s, gen), `tour ${i}`).toEqual([]);
      for (const st of gen.stairways) {
        const z = st.at[0]!;
        for (const floor of [st.upper, st.lower]) {
          const lv = gen.levels.get(floor)!.levels[0]!;
          const owners = floorOwners(lv);
          const room = lv.rooms.find((r) => r.id === owners.get(pointKey({ x: z.x + 1, y: z.y + 1 })))!;
          const tag = `tour ${i}, niveau ${floor}`;
          if (floor === 0) {
            // niveau existant : ni porte ni ouverture à moins d'une case de la zone ; ni abord, sauf au repli (aucun
            // coin ni aucune place libre de tout abord dans le niveau), où un seul abord est toléré
            const ring = rectCells({ x: z.x - 1, y: z.y - 1, w: z.w + 2, h: z.h + 2 }).map(pointKey);
            const doors = new Set([...doorApproach(room, owners, false), ...lv.doors.map((d) => pointKey(d.at))]);
            const approach = doorApproach(room, owners);
            expect(room.stairs, tag).toBeUndefined();
            expect(ring.filter((k) => doors.has(k)), tag).toEqual([]);
            const n = ring.filter((k) => approach.has(k)).length;
            expect(n, tag).toBeLessThanOrEqual(1);
            if (n > 0) crowded++;
          } else {
            // niveau généré avec le colimaçon : pièce ronde `stairs`, une seule liaison
            expect(room.stairs, tag).toBe(true);
            expect(room.shape.kind, tag).toBe('round');
            expect(lv.connections.filter((k) => k.a === room.id || k.b === room.id), tag).toHaveLength(1);
          }
        }
      }
    }
    expect(crowded).toBeLessThanOrEqual(3);
  });

  test('grottes et mixte : la pièce ronde aussi, reliée par une seule porte', () => {
    for (let i = 0; i < 6; i++) {
      const s0 = ground({ seed: `colg${i}`, roomShapes: i % 2 ? 'mixed' : 'caves' }, 'wizard');
      const s = addLevel(addLevel(s0, 'up', seedFor(`colg${i}`)), 'down', seedFor(`colg${i}`));
      const gen = generateStack(s);
      expect(checkStackInvariants(s, gen)).toEqual([]);
      for (const floor of [1, -1]) {
        const lv = gen.levels.get(floor)!.levels[0]!;
        const room = lv.rooms.find((r) => r.stairs)!;
        expect(room.shape.kind).toBe('round');
        expect(lv.connections.filter((k) => k.a === room.id || k.b === room.id)).toHaveLength(1);
      }
    }
  });

  test('la marque colimaçon est fixée à la création : changer le lieu ou l\'état ne régénère rien ; lien aller-retour', () => {
    for (let i = 0; i < 4; i++) {
      const t = tower(i);
      const s = { ...t, levels: t.levels.map((l) => (l.floor === 0 ? l : { ...l, retouchesQuery: 'pil=1' })) };
      expect(s.stairways.every((st) => st.spiral === true)).toBe(true);
      const before = hashes(s);
      const p = spec(s, 0).params;
      const ruined = updateLevel(s, 0, p, { ...spec(s, 0).ambiance, state: 'ruined' });
      const castle = updateLevel(ruined, 0, p, { ...spec(ruined, 0).ambiance, theme: 'castle' });
      for (const changed of [ruined, castle]) {
        expect(hashes(changed)).toEqual(before);
        expect(changed.stairways).toEqual(s.stairways);
        for (const f of [1, -1]) expect(spec(changed, f).retouchesQuery).toBe('pil=1');
      }
      const back = stackFromQuery(stackToQuery(castle, DEFAULT_RENDER)).stack;
      expect(back.stairways).toEqual(castle.stairways);
      expect(hashes(back)).toEqual(before);
      // zones gardées : la marque suit l'escalier retiré
      const alone = removeLevel(rerollLevel(s, 1, `cr${i}`), -1);
      expect(spec(alone, 0).kept).toBeUndefined();
      const kept = removeLevel(rerollLevel(s, 0, `cg${i}`), -1);
      expect(spec(kept, 0).kept).toEqual([{ at: s.stairways.find((st) => st.lower === -1)!.at, spiral: true }]);
      expect(stackFromQuery(stackToQuery(kept, DEFAULT_RENDER)).stack).toEqual(kept);
    }
  });

  test('la pièce ronde ne compte pas dans le nombre de salles', () => {
    const s = tower(1);
    const d = generateStack(s).levels.get(1)!;
    const lv = d.levels[0]!;
    const short = d.warnings.find((w) => w.code === 'rooms-short');
    const ordinary = lv.rooms.filter((r) => !r.stairs).length;
    if (short && short.code === 'rooms-short') expect(short.placed).toBe(ordinary);
    else expect(ordinary).toBeGreaterThanOrEqual(spec(s, 1).params.roomCount);
  });
});

describe('partage de zone : seuls deux colimaçons (revue Codex)', () => {
  /** Séquence de la revue : + sous-sol, rez-de-chaussée → Tour de sorcier, + étage. */
  function review(seed: string): DungeonStack {
    const seedFor = (f: number) => `${seed}-${f}`;
    let s = stackFromQuery(`seed=${seed}&shapes=varied&round=3`).stack;
    s = addLevel(s, 'down', seedFor);
    s = updateLevel(s, 0, spec(s, 0).params, { ...spec(s, 0).ambiance, theme: 'wizard' });
    return addLevel(s, 'up', seedFor);
  }

  test('un rez-de-chaussée devenu Tour de sorcier : le nouvel escalier a sa propre zone ; lien aller-retour', () => {
    for (const seed of ['review', 'review2', 'review3', 'review4']) {
      const s = review(seed);
      const gen = generateStack(s);
      expect(checkStackInvariants(s, gen), seed).toEqual([]);
      const down = s.stairways.find((st) => st.upper === 0)!;
      const up = s.stairways.find((st) => st.lower === 0)!;
      expect(down.spiral, seed).toBeUndefined();
      expect(up.spiral, seed).toBe(true);
      expect(gen.stairways).toHaveLength(2);
      for (const a of up.at) for (const b of down.at) expect(rectsOverlap(a, b), seed).toBe(false);
      const back = stackFromQuery(stackToQuery(s, DEFAULT_RENDER)).stack;
      expect(back).toEqual(s);
      expect(hashes(back)).toEqual(hashes(s));
    }
  });

  test('non-régression : une tour créée en Tour de sorcier partage un seul colimaçon sur 3 niveaux', () => {
    for (let i = 0; i < 6; i++) {
      const s0 = ground({ seed: `share${i}`, roomShapes: 'varied', roundRooms: 3 }, 'wizard');
      const s = addLevel(addLevel(s0, 'up', seedFor(`share${i}`)), 'down', seedFor(`share${i}`));
      expect(checkStackInvariants(s, generateStack(s))).toEqual([]);
      expect(s.stairways.every((st) => st.spiral === true)).toBe(true);
      expect(s.stairways[0]!.at).toEqual(s.stairways[1]!.at);
    }
  });
});

describe('un étage reste dans le bâtiment du dessous', () => {
  /** Château symétrique de trois niveaux (rez-de-chaussée et deux étages) sur l'emprise `footprint`. */
  const castle = (footprint: GenerationParams['footprint'], i: number): DungeonStack => {
    const seed = `${footprint}${i}`;
    const s0 = ground({ seed, symmetric: true, footprint }, 'castle');
    return addLevel(addLevel(s0, 'up', seedFor(seed)), 'up', seedFor(seed));
  };

  test('balayage : 160 piles symétriques (rect, T, croix, U) et 80 avec un étage classique, dans les bandes', () => {
    const failed: string[] = [];
    for (const footprint of ['rect', 't', 'cross', 'u'] as const) {
      for (let i = 0; i < 40; i++) {
        const s = castle(footprint, i);
        const states: [string, DungeonStack][] = [[`${footprint}${i}`, s]];
        if (i % 2 === 1) {
          const floor = i % 4 === 1 ? 1 : 2;
          states.push([`${footprint}${i} étage ${floor} classique`, updateLevel(s, floor, { ...spec(s, floor).params, symmetric: false }, spec(s, floor).ambiance)]);
        }
        for (const [label, t] of states) {
          const g = generateStack(t);
          const errors = checkStackInvariants(t, g);
          // étage classique dans un bâtiment : son sol reste dans celui de ses bandes (croix 29 : dernier recours)
          for (const l of t.levels.filter((x) => !x.params.symmetric && x.contour?.kind === 'bands')) {
            const floors = new Set(contourFloors(l.contour as FrozenContour & { kind: 'bands' }).flatMap((r) => rectCells(r).map(pointKey)));
            const lv = g.levels.get(l.floor)!.levels[0]!;
            const cells = [...lv.rooms.flatMap((r) => shapeCells(r.shape)), ...lv.corridors.flatMap((c) => c.cells)];
            if (cells.some((c) => !floors.has(pointKey(c)))) errors.push(`niveau ${l.floor} : sol hors de ses bandes`);
          }
          if (errors.length > 0) failed.push(`${label} : ${errors.join(' ; ')}`);
        }
      }
    }
    expect(failed).toEqual([]);
  });
});
