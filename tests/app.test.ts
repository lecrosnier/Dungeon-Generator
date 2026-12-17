import { describe, expect, test } from 'vitest';
import { normalizeParams, paramsFromQuery, paramsToQuery } from '../src/core/params';
import { canHavePillars, cycleDoorRetouche, isRetouchable, NO_RETOUCHES, retouchesFromQuery, togglePillars, type Retouches } from '../src/core/retouches';
import { stackToQuery } from '../src/core/stackQuery';
import { setFunction } from '../src/decor/names';
import { contourRect } from '../src/gen/fallback';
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

test('ancien lien avec un lieu à forme par défaut : aucune forme appliquée (refonte UI Review Focus 1)', () => {
  const v = computeView('seed=a&th=temple&shapes=rect&sym=0', () => 'x');
  expect(v.render.theme).toBe('temple');
  expect(v.params.roomShapes).toBe('rect');
  expect(v.params.symmetric).toBe(false);
  expect(v.params.footprint).toBe('auto');
});

describe('multi-niveaux (spec multi-niveaux §10)', () => {
  const G = 'seed=mn&rooms=8&th=castle';
  const open = (q: string, previous?: View) => computeView(q, () => 'x', previous);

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
    const added = open(addLevelQuery(withPil, 'down'), withPil);
    const ground = open(selectFloorQuery(added, 0), added);
    expect(ground.retouches.pillars).toEqual([room]);
    const removed = open(removeLevelQuery(added, -1), added);
    expect(removed.floor).toBe(0);
    expect(removed.retouches.pillars).toEqual([room]);
  });

  test('changer le plan d\'un niveau n\'efface que ses retouches', () => {
    const d = open(addLevelQuery(open(G), 'down'));
    const lvOf = (v: View, f: number) => v.levels.get(f)!.levels[0]!;
    const pick = (v: View, f: number) => lvOf(v, f).rooms.find((r) => canHavePillars(r) && roomHasPillars(r, lvOf(v, f)))!.id;
    // piliers sur le rez-de-chaussée et le sous-sol
    const g0 = open(selectFloorQuery(d, 0), d);
    const a = open(retouchesChangeQuery(g0, togglePillars(g0.retouches, lvOf(g0, 0), pick(g0, 0), roomHasPillars)), g0);
    const s0 = open(selectFloorQuery(a, -1), a);
    const b = open(retouchesChangeQuery(s0, togglePillars(s0.retouches, lvOf(s0, -1), pick(s0, -1), roomHasPillars)), s0);
    expect(b.retouches.pillars).toHaveLength(1);
    // le sous-sol change de plan : ses retouches partent, celles du rez-de-chaussée restent
    const c = open(levelChangeQuery(b, { ...b.params, roomCount: b.params.roomCount + 2 }, b.render), b);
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

describe('retouches conservées sans état global (améliorations de fond §1)', () => {
  const G = 'seed=mn&rooms=8&th=castle';
  const at = (q: string, previous?: View) => computeView(q, () => 'x', previous);
  const castle = getTheme('castle');
  const empty = (r: Retouches) => r.pillars.length === 0 && r.doors.size === 0 && r.functions.size === 0;
  const full = (r: Retouches) => r.pillars.length === 1 && r.doors.size === 1 && r.functions.size === 1;

  /** Piliers, une porte et une fonction posés sur le niveau affiché, comme par des clics. */
  function retouch(v: View): View {
    const lv = v.dungeon.levels[0]!;
    const room = lv.rooms.find((r) => canHavePillars(r) && roomHasPillars(r, lv))!.id;
    let r = togglePillars(v.retouches, lv, room, roomHasPillars);
    r = cycleDoorRetouche(r, lv, lv.doors.find(isRetouchable)!.id);
    r = setFunction(r, lv, lv.rooms[0]!.id, castle.functions[0]!.id);
    return at(retouchesChangeQuery(v, r), v);
  }

  /** Rez-de-chaussée et sous-sol retouchés, le rez-de-chaussée affiché. */
  function retouchedPair(): View {
    const g = at(G);
    const d = retouch(at(addLevelQuery(g, 'down'), g));
    const both = retouch(at(selectFloorQuery(d, 0), d));
    expect(full(both.levelRetouches.get(0)!)).toBe(true);
    expect(full(both.levelRetouches.get(-1)!)).toBe(true);
    return both;
  }

  test('ouverture d\'un lien : toutes les retouches de tous les niveaux sont lues', () => {
    const both = retouchedPair();
    at('seed=autre&rooms=6');
    const opened = at(both.query);
    expect(opened.stack).toEqual(both.stack);
    expect(opened.levelRetouches).toEqual(both.levelRetouches);
    expect(opened.svg).toBe(both.svg);
  });

  test('réglage de plan du rez-de-chaussée changé : ses retouches vidées, celles du sous-sol gardées', () => {
    const both = retouchedPair();
    const c = at(levelChangeQuery(both, { ...both.params, roomCount: both.params.roomCount + 2 }, both.render), both);
    expect(empty(c.retouches)).toBe(true);
    expect(c.levelRetouches.get(-1)).toEqual(both.levelRetouches.get(-1));
  });

  test('changement de lieu : seules les fonctions de ce niveau sont vidées', () => {
    const both = retouchedPair();
    const c = at(levelChangeQuery(both, both.params, { ...both.render, theme: 'temple' }), both);
    expect(c.retouches.pillars).toEqual(both.retouches.pillars);
    expect(c.retouches.doors).toEqual(both.retouches.doors);
    expect(c.retouches.functions.size).toBe(0);
    expect(c.levelRetouches.get(-1)).toEqual(both.levelRetouches.get(-1));
  });

  test('ajout puis retrait d\'un niveau : retouches des autres niveaux gardées', () => {
    const both = retouchedPair();
    const added = at(addLevelQuery(both, 'up'), both);
    expect(added.floor).toBe(1);
    for (const f of [0, -1]) expect(added.levelRetouches.get(f)).toEqual(both.levelRetouches.get(f));
    const removed = at(removeLevelQuery(added, 1), added);
    for (const f of [0, -1]) expect(removed.levelRetouches.get(f)).toEqual(both.levelRetouches.get(f));
  });

  test('◀ : l\'état empilé recalculé sans vue précédente est identique, retouches comprises', () => {
    const both = retouchedPair();
    const changed = at(levelChangeQuery(both, { ...both.params, roomCount: both.params.roomCount + 2 }, both.render), both);
    expect(empty(changed.retouches)).toBe(true);
    const restored = at(both.query);
    expect(restored.query).toBe(both.query);
    expect(restored.stack).toEqual(both.stack);
    expect(restored.levelRetouches).toEqual(both.levelRetouches);
  });

  test('escaliers imposés d\'un niveau changés sans changement de réglages : ses retouches vidées', () => {
    const both = retouchedPair();
    const s = both.stack.stairways[0]!;
    let moved: View | undefined;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
      const stack = { ...both.stack, stairways: [{ ...s, at: s.at.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) }] };
      const v = at(`${stackToQuery(stack, both.common)}&lv=-1`, both);
      if (v.stairways.length === 1) {
        moved = v;
        break;
      }
    }
    expect(moved).toBeDefined();
    const lower = moved!.stack.levels.find((l) => l.floor === -1)!;
    expect(lower.params).toEqual(both.stack.levels.find((l) => l.floor === -1)!.params);
    // relues sur le nouveau plan, les anciennes retouches du sous-sol tiendraient encore : c'est bien l'identité qui les vide
    const old = both.stack.levels.find((l) => l.floor === -1)!.retouchesQuery;
    expect(empty(retouchesFromQuery(old, moved!.dungeon.levels[0]!, roomHasPillars, castle))).toBe(false);
    expect(empty(moved!.retouches)).toBe(true);
    expect(moved!.levelRetouches.get(0)).toEqual(both.levelRetouches.get(0));
  });

  test('lien d\'avant (zone symétrique sans bord) : le rez-de-chaussée change, le voisin garde ses retouches', () => {
    // rez-de-chaussée symétrique (bâtiment) et sous-sol symétrique dans une zone sans bord : il suit celui du rez-de-chaussée
    const g = at('seed=mn&rooms=8&th=castle&sym=1');
    const d = at(addLevelQuery(g, 'down'), g);
    const lower = d.stack.levels.find((l) => l.floor === -1)!;
    expect(lower.params.symmetric).toBe(true);
    const zone = { kind: 'zone' as const, rect: contourRect(lower.contour!) };
    const old = { ...d.stack, levels: d.stack.levels.map((l) => (l.floor === -1 ? { ...l, contour: zone } : l)) };
    const opened = retouch(at(`${stackToQuery(old, d.common)}&lv=-1`));
    expect(opened.stack.levels.find((l) => l.floor === -1)!.contour).toEqual(zone);
    expect(full(opened.retouches)).toBe(true);
    const g0 = at(selectFloorQuery(opened, 0), opened);
    const c = at(levelChangeQuery(g0, { ...g0.params, roomCount: g0.params.roomCount + 2 }, g0.render), g0);
    // le bord suivi est désormais écrit dans la zone, sans changer la génération du sous-sol
    const after = c.stack.levels.find((l) => l.floor === -1)!.contour;
    expect(after).toMatchObject({ kind: 'zone', side: expect.any(String) });
    expect(c.levels.get(-1)).toEqual(opened.levels.get(-1));
    expect(c.levelRetouches.get(-1)).toEqual(opened.retouches);
  });

  test('lien d\'avant (zone symétrique sans bord), rez-de-chaussée sans bord : le rez-de-chaussée change, le voisin garde ses retouches', () => {
    // rez-de-chaussée non symétrique (aucun bord à suivre) ; sous-sol symétrique dans une zone sans bord : sa génération
    // se tourne vers le bord de la zone le plus proche de son arrivée, celui que `withSide` écrit ensuite
    const g = at('seed=mn&rooms=8&th=castle');
    const d = at(addLevelQuery(g, 'down'), g);
    const sym = at(levelChangeQuery(d, { ...d.params, symmetric: true }, d.render), d);
    const lower = sym.stack.levels.find((l) => l.floor === -1)!;
    expect(lower.params.symmetric).toBe(true);
    expect(sym.stack.levels.find((l) => l.floor === 0)!.params.symmetric).toBe(false);
    const zone = { kind: 'zone' as const, rect: contourRect(lower.contour!) };
    const old = { ...sym.stack, levels: sym.stack.levels.map((l) => (l.floor === -1 ? { ...l, contour: zone } : l)) };
    const opened = retouch(at(`${stackToQuery(old, sym.common)}&lv=-1`));
    expect(opened.stack.levels.find((l) => l.floor === -1)!.contour).toEqual(zone);
    expect(full(opened.retouches)).toBe(true);
    const g0 = at(selectFloorQuery(opened, 0), opened);
    const c = at(levelChangeQuery(g0, { ...g0.params, roomCount: g0.params.roomCount + 2 }, g0.render), g0);
    // le bord est désormais écrit dans la zone (orientation explicite), sans changer la génération du sous-sol
    expect(c.stack.levels.find((l) => l.floor === -1)!.contour).toMatchObject({ kind: 'zone', side: expect.any(String) });
    expect(c.levels.get(-1)).toEqual(opened.levels.get(-1));
    expect(c.levelRetouches.get(-1)).toEqual(opened.retouches);
  });

  // orientation ignorée par la génération : étage symétrique dans ses bandes (elles portent leur bord), sous-sol non
  // symétrique (seul un bâtiment symétrique se tourne)
  test.each([
    { dir: 'up' as const, floor: 1, symmetric: true, contour: 'bands' },
    { dir: 'down' as const, floor: -1, symmetric: false, contour: 'zone' },
  ])('rez-de-chaussée devenu bâtiment : le voisin ($contour, symétrique $symmetric) garde ses retouches', ({ dir, floor, symmetric, contour }) => {
    const g = at('seed=qq&rooms=8&th=castle');
    const d = at(addLevelQuery(g, dir), g);
    const n = d.params.symmetric === symmetric ? d : at(levelChangeQuery(d, { ...d.params, symmetric }, d.render), d);
    const before = n.stack.levels.find((l) => l.floor === floor)!;
    expect(before.params.symmetric).toBe(symmetric);
    expect(before.contour?.kind).toBe(contour);
    const mine = retouch(n);
    expect(full(mine.retouches)).toBe(true);
    const g0 = at(selectFloorQuery(mine, 0), mine);
    expect(g0.params.symmetric).toBe(false);
    const c = at(levelChangeQuery(g0, { ...g0.params, symmetric: true }, g0.render), g0);
    // le rez-de-chaussée est un bâtiment : son bord devient l'orientation du voisin, qui ne la lit pas
    expect(c.stack.levels.find((l) => l.floor === 0)!.contour?.kind).toBe('bands');
    expect(c.stack.levels.find((l) => l.floor === floor)!.contour).toEqual(before.contour);
    expect(c.levels.get(floor)).toEqual(mine.levels.get(floor));
    expect(c.levelRetouches.get(floor)).toEqual(mine.retouches);
  });

  test('retrait d\'un niveau dont l\'escalier était une ancre du voisin : le voisin garde ses retouches', () => {
    const g = at(G);
    const d1 = at(addLevelQuery(g, 'down'), g);
    const d2 = at(addLevelQuery(d1, 'down'), d1);
    const s1 = at(selectFloorQuery(d2, -1), d2);
    // le sous-sol 1 régénéré : l'escalier vers le sous-sol 2 devient une ancre de sa génération
    const regen = retouch(at(levelChangeQuery(s1, { ...s1.params, roomCount: s1.params.roomCount + 1 }, s1.render), s1));
    expect(full(regen.retouches)).toBe(true);
    const removed = at(removeLevelQuery(regen, -2), regen);
    expect(removed.stack.levels.find((l) => l.floor === -1)!.kept).toHaveLength(1);
    expect(removed.levels.get(-1)).toEqual(regen.levels.get(-1));
    expect(removed.levelRetouches.get(-1)).toEqual(regen.retouches);
  });

  test('deux appels sans vue précédente ne s\'influencent pas', () => {
    const A = 'seed=fraicheA&rooms=12';
    const room = at(A).dungeon.levels[0]!.rooms.find(canHavePillars)!.id;
    at(`${A}&pil=${room}`);
    at('seed=fraicheB&rooms=12');
    expect(at(`${A}&pil=${room}`).retouches.pillars).toEqual([room]);
  });
});
