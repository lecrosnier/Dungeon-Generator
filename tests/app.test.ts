import { describe, expect, test } from 'vitest';
import { normalizeParams, paramsFromQuery, paramsToQuery } from '../src/core/params';
import { canHavePillars, NO_RETOUCHES, togglePillars } from '../src/core/retouches';
import { shapeCells } from '../src/core/shapes';
import { GENERATOR_VERSION } from '../src/core/version';
import { assignFunctions, stairRooms } from '../src/decor/assign';
import { getTheme } from '../src/decor/themes';
import { generate } from '../src/gen/generate';
import { renderFromQuery, renderToQuery } from '../src/render/options';
import { roomHasPillars } from '../src/render/parts/pillars';
import { renderLevel } from '../src/render/svg';
import {
  addLevelQuery, computeView, functionMenuAt, levelChangeQuery, newDungeonQuery, removeLevelQuery, rerollQuery, resolveSeed,
  retouchesChangeQuery, selectFloorQuery, togglePillarsAt, tryComputeView, warningLines, type View,
} from '../src/ui/app';

test('seed absente ⇒ seed de secours écrite dans la query', () => {
  const v = computeView('rooms=5', () => 'tiree');
  expect(v.params.seed).toBe('tiree');
  expect(v.query).toContain('seed=tiree');
});
test('version différente ⇒ avertissement en premier ; query remise à la version courante', () => {
  const v = computeView('seed=a&v=1', () => 'x');
  expect(v.messages[0]).toContain('version 1');
  expect(v.query).toContain(`v=${GENERATOR_VERSION}`);
});
test('sans v ⇒ aucun avertissement de version', () => {
  expect(computeView('seed=a', () => 'x').messages.some((m) => m.includes('version'))).toBe(false);
});
test('même query ⇒ même SVG', () => {
  expect(computeView('seed=z&rooms=20', () => 'x').svg).toBe(computeView('seed=z&rooms=20', () => 'x').svg);
});
test('couloirs explicites hors max conservés dans la query', () => {
  const v = computeView('seed=abc&corr=500', () => 'x');
  expect(v.params.corridorCount).toBe(500);
  expect(v.query).toContain('corr=500');
});
test('resolveSeed : vide ou blanc ⇒ seed aléatoire, sinon inchangée', () => {
  expect(resolveSeed('', () => 'rnd')).toBe('rnd');
  expect(resolveSeed('  ', () => 'rnd')).toBe('rnd');
  expect(resolveSeed('abc', () => 'rnd')).toBe('abc');
});
test('tryComputeView : succès ⇒ vue ; échec ⇒ message d’erreur français', () => {
  expect('svg' in tryComputeView('seed=a', () => 'x')).toBe(true);
  // seed absente : le repli est appelé et lève, ce qui simule un échec de génération
  const e = tryComputeView('rooms=5', () => {
    throw new Error('boom');
  });
  expect(e).toEqual({ error: 'La génération a échoué : boom' });
});

test('les options de rendu ne changent pas le plan et restent dans la query', () => {
  const a = computeView('seed=z&rooms=9', () => 'x'), b = computeView('seed=z&rooms=9&style=plain&grid=hex', () => 'x');
  expect(b.params).toEqual(a.params); expect(b.render.style).toBe('plain'); expect(b.query).toContain('grid=hex');
});

test('style=blueprint ⇒ SVG avec la couleur du Plan bleu', () => {
  const v = computeView('seed=a&style=blueprint', () => 'x');
  expect(v.svg).toContain('#3d6fb6');
  expect(computeView('seed=a&style=plain', () => 'x').svg).not.toContain('#3d6fb6');
});
test('changer seulement le style garde params et ne régénère pas (même Dungeon)', () => {
  const a = computeView('seed=cache&rooms=9', () => 'x'), b = computeView('seed=cache&rooms=9&style=plain', () => 'x');
  expect(b.params).toEqual(a.params);
  expect(b.dungeon).toBe(a.dungeon);
  expect(computeView('seed=cache&rooms=10', () => 'x').dungeon).not.toBe(a.dungeon);
});
test('modes de grotte, pd, big, bigs : relus et réécrits dans la query', () => {
  const v = computeView('seed=g&rooms=10&shapes=cavern&pd=40&big=2&bigs=xl&zb=1', () => 'x');
  expect(v.params).toMatchObject({ roomShapes: 'cavern', passageDoors: 40, bigRooms: 2, bigRoomSize: 'xlarge' });
  expect(v.render.zoneBounds).toBe('marked');
  for (const k of ['shapes=cavern', 'pd=40', 'big=2', 'bigs=xl', 'zb=1']) expect(v.query).toContain(k);
});

test('fresh : garde les retouches de la requête après un autre plan ; sans fresh, elles sont vidées', async () => {
  const { canHavePillars } = await import('../src/core/retouches');
  const A = 'seed=fraicheA&rooms=12';
  const room = computeView(A, () => 'x').dungeon.levels[0]!.rooms.find(canHavePillars)!.id;
  computeView(`${A}&pil=${room}`, () => 'x');
  computeView('seed=fraicheB&rooms=12', () => 'x');
  expect(computeView(`${A}&pil=${room}`, () => 'x', { fresh: true }).retouches.pillars).toEqual([room]);
  computeView('seed=fraicheB&rooms=12', () => 'x');
  expect(computeView(`${A}&pil=${room}`, () => 'x').retouches.pillars).toEqual([]);
});

test('ancien lien avec un lieu à forme par défaut : aucune forme appliquée (refonte UI Review Focus 1)', () => {
  const v = computeView('seed=a&th=temple&shapes=rect&sym=0', () => 'x', { fresh: true });
  expect(v.render.theme).toBe('temple');
  expect(v.params.roomShapes).toBe('rect');
  expect(v.params.symmetric).toBe(false);
  expect(v.params.footprint).toBe('auto');
});

describe('multi-niveaux (spec multi-niveaux §10)', () => {
  const G = 'seed=mn&rooms=8&th=castle';
  const open = (q: string) => computeView(q, () => 'x', { fresh: true });

  test('un seul niveau : lien et aperçu identiques à avant, sans `lv` ni barre de niveaux', () => {
    const q = 'seed=solo&rooms=11&th=dwarf&style=plain';
    const v = open(q);
    const params = normalizeParams(paramsFromQuery(q).params);
    const render = renderFromQuery(q);
    expect(v.query).toBe(`${paramsToQuery(params)}&${renderToQuery(render)}`);
    expect(v.svg).toBe(renderLevel(generate(params).levels[0]!, 'solo', render, { retouches: NO_RETOUCHES, interactive: true }));
    expect(v.floor).toBe(0);
    expect(v.stack.levels).toHaveLength(1);
    expect([...v.levels.keys()]).toEqual([0]);
  });

  test('ajout d\'un sous-sol : niveau affiché, clé `lv` ; `lv` absent pour le rez-de-chaussée', () => {
    const g = open(G);
    const d = open(addLevelQuery(g, 'down'));
    expect(d.floor).toBe(-1);
    expect(d.query).toContain('nv=0,-1');
    expect(d.query).toMatch(/&lv=-1$/);
    expect([...d.levels.keys()]).toEqual([0, -1]);
    const back = open(selectFloorQuery(d, 0));
    expect(back.floor).toBe(0);
    expect(back.query).not.toContain('lv=');
    // un `lv` inconnu revient au rez-de-chaussée
    expect(open(`${back.query}&lv=3`).floor).toBe(0);
  });

  test('le bloc du haut reflète le niveau sélectionné : réglages, ambiance, plan, seed', () => {
    const d = open(addLevelQuery(open(G), 'down'));
    const spec = d.stack.levels.find((l) => l.floor === -1)!;
    expect(d.params).toEqual(spec.params);
    expect(d.params.seed).toBe('mn-s1');
    expect(d.render.environment).toBe('underground');
    expect(d.dungeon).toBe(d.levels.get(-1));
    // changer un réglage du sous-sol ne touche que lui
    const c = open(levelChangeQuery(d, { ...d.params, loopRate: 0.3 }, { ...d.render, state: 'ruined' }));
    expect(c.stack.levels.find((l) => l.floor === -1)!.ambiance.state).toBe('ruined');
    expect(c.stack.levels.find((l) => l.floor === 0)).toEqual(d.stack.levels.find((l) => l.floor === 0));
    expect(c.levels.get(0)).toEqual(d.levels.get(0));
  });

  test('« Autre tirage » ne change que le niveau sélectionné ; « Nouveau donjon » change tous les niveaux', () => {
    const d = open(addLevelQuery(open(addLevelQuery(open(G), 'up')), 'down'));
    const r = open(rerollQuery(d, 'autre'));
    expect(r.floor).toBe(-1);
    expect(r.params.seed).toBe('autre');
    for (const f of [1, 0]) {
      expect(r.stack.levels.find((l) => l.floor === f)!.params).toEqual(d.stack.levels.find((l) => l.floor === f)!.params);
      expect(r.levels.get(f)).toEqual(d.levels.get(f));
    }
    const n = open(newDungeonQuery(d, 'neuf'));
    expect(n.stack.levels.map((l) => l.params.seed)).toEqual(['neuf-e1', 'neuf', 'neuf-s1']);
    expect(n.stack.levels.map((l) => l.floor)).toEqual([1, 0, -1]);
    for (const f of [1, 0, -1]) expect(n.levels.get(f)).not.toEqual(d.levels.get(f));
  });

  test('retouches d\'un niveau conservées quand on ajoute ou retire un autre niveau', () => {
    const g = open(G);
    const room = g.dungeon.levels[0]!.rooms.find((r) => canHavePillars(r) && roomHasPillars(r, g.dungeon.levels[0]!))!.id;
    const withPil = open(retouchesChangeQuery(g, togglePillars(g.retouches, g.dungeon.levels[0]!, room, roomHasPillars)));
    expect(withPil.retouches.pillars).toEqual([room]);
    const added = computeView(addLevelQuery(withPil, 'down'), () => 'x');
    const ground = computeView(selectFloorQuery(added, 0), () => 'x');
    expect(ground.retouches.pillars).toEqual([room]);
    const removed = computeView(removeLevelQuery(added, -1), () => 'x');
    expect(removed.floor).toBe(0);
    expect(removed.retouches.pillars).toEqual([room]);
  });

  test('changer le plan d\'un niveau n\'efface que ses retouches', () => {
    const d = open(addLevelQuery(open(G), 'down'));
    const lvOf = (v: View, f: number) => v.levels.get(f)!.levels[0]!;
    const pick = (v: View, f: number) => lvOf(v, f).rooms.find((r) => canHavePillars(r) && roomHasPillars(r, lvOf(v, f)))!.id;
    // piliers sur le rez-de-chaussée et le sous-sol
    const g0 = computeView(selectFloorQuery(d, 0), () => 'x');
    const a = computeView(retouchesChangeQuery(g0, togglePillars(g0.retouches, lvOf(g0, 0), pick(g0, 0), roomHasPillars)), () => 'x');
    const s0 = computeView(selectFloorQuery(a, -1), () => 'x');
    const b = computeView(retouchesChangeQuery(s0, togglePillars(s0.retouches, lvOf(s0, -1), pick(s0, -1), roomHasPillars)), () => 'x');
    expect(b.retouches.pillars).toHaveLength(1);
    // le sous-sol change de plan : ses retouches partent, celles du rez-de-chaussée restent
    const c = computeView(levelChangeQuery(b, { ...b.params, roomCount: b.params.roomCount + 2 }, b.render), () => 'x');
    expect(c.retouches.pillars).toEqual([]);
    expect(c.stack.levels.find((l) => l.floor === 0)!.retouchesQuery).toBe(`pil=${pick(g0, 0)}`);
  });

  test('clic sur un escalier : le niveau d\'arrivée devient le niveau affiché', () => {
    const d = open(addLevelQuery(open(G), 'down'));
    const g = open(selectFloorQuery(d, 0));
    const target = /data-stair="A" data-target-floor="(-?\d+)"/.exec(g.svg);
    expect(target?.[1]).toBe('-1');
    expect(open(selectFloorQuery(g, Number(target![1]))).floor).toBe(-1);
    expect(d.svg).toContain('data-target-floor="0"');
  });

  test('piliers refusés dans une salle qui contient un escalier ; menu de fonction avec la préférence d\'escalier', () => {
    // seed choisie pour que la salle de l'escalier puisse recevoir des piliers
    const g = open(selectFloorQuery(open(addLevelQuery(open('seed=c&rooms=8&th=castle'), 'down')), 0));
    const level = g.dungeon.levels[0]!;
    const owners = new Set(g.stairs.flatMap((s) => s.at).map((z) => level.rooms.find((r) => shapeCells(r.shape).some((c) => c.x === z.x + 1 && c.y === z.y + 1))!.id));
    expect([...owners].some((id) => roomHasPillars(level.rooms.find((r) => r.id === id)!, level))).toBe(true);
    for (const id of owners) expect(togglePillarsAt(g, id)).toBe(g.retouches);
    for (const id of owners) expect(g.svg).toMatch(new RegExp(`class="room-zone room-zone-small" data-room="${id}"[^>]*><title>[^<]*Pas de piliers dans la salle d'un escalier`));
    const other = level.rooms.find((r) => !owners.has(r.id) && canHavePillars(r) && roomHasPillars(r, level));
    if (other) expect(togglePillarsAt(g, other.id).pillars).toEqual([other.id]);
    // le menu tire les fonctions avec les salles de l'escalier descendant, comme le décor rendu
    const down = stairRooms(level, g.stairs.filter((s) => s.end === 'top').flatMap((s) => s.at));
    expect(down.length).toBeGreaterThan(0);
    expect(g.downRooms).toEqual(down);
    const drawn = assignFunctions(level, getTheme('castle'), g.params.seed, new Map(), down);
    for (const id of down) expect(functionMenuAt(g, id)?.drawn).toBe(drawn.get(id));
  });

  test('avertissements préfixés du nom du niveau avec plusieurs niveaux seulement', () => {
    const w = [{ floor: -1, warning: { code: 'rooms-short' as const, placed: 5, requested: 8 } }];
    expect(warningLines(w, true)).toEqual(['Sous-sol 1 : 5 salles placées sur 8 demandées']);
    expect(warningLines([{ ...w[0]!, floor: 0 }], false)).toEqual(['5 salles placées sur 8 demandées']);
  });
});
