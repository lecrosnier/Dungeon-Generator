import { expect, test } from 'vitest';
import type { DoorKind, Level } from '../src/core/model';
import { normalizeParams, paramsFromQuery } from '../src/core/params';
import {
  DOOR_CYCLE, NO_RETOUCHES, PASSAGE_CYCLE, applyDoorRetouches, canHavePillars, cycleDoorRetouche, nextDoorKind, nextKindFor,
  retouchesFromQuery, retouchesToQuery, togglePillars,
  type Retouches,
} from '../src/core/retouches';
import { functionMenu, setFunction } from '../src/decor/names';
import { exportSvg } from '../src/export/svgFile';
import { generate, hashDungeon } from '../src/gen/generate';
import { normalizeRender } from '../src/render/options';
import { renderLevel } from '../src/render/svg';
import { computeView, planKey } from '../src/ui/app';
import { roomHasPillars } from '../src/render/parts/pillars';
import { levelOf, singleExport } from './helpers';
import { buildGeometry } from '../src/render/geometry';
import { decorLayout } from '../src/render/parts/decor';
import { shapeCells } from '../src/core/shapes';
import { assignFunctions } from '../src/decor/assign';
import { functionName, getTheme } from '../src/decor/themes';

/**
 * Niveau fait main : salle 0 (6×6), salle 1 (4×4, trop petite), salle 2 (3×8, trop étroite), salle 3 (5×5) ;
 * portes 0 à 13 le long de y = 30, la porte 0 étant la porte extérieure.
 */
function handLevel(): Level {
  const lv = levelOf(
    [{ x: 2, y: 2, w: 6, h: 6 }, { x: 12, y: 2, w: 4, h: 4 }, { x: 2, y: 12, w: 3, h: 8 }, { x: 12, y: 12, w: 5, h: 5 }],
    [],
    Array.from({ length: 14 }, (_, i) => ({ x: 2 + 2 * i, y: 30 })),
  );
  return { ...lv, doors: lv.doors.map((d) => (d.id === 0 ? { ...d, outside: true as const } : d)) };
}

const retouches = (pillars: number[], doors: [number, DoorKind][] = []): Retouches => ({ pillars, doors: new Map(doors), functions: new Map() });

test('canHavePillars : englobant ≥ 5×5', () => {
  const lv = handLevel();
  expect(lv.rooms.map(canHavePillars)).toEqual([true, false, false, true]);
});

test.each([
  ['pil=99,abc,3,3', [3]],
  ['pil=1', []], // salle 1 trop petite
  ['pil=2,0', [0]], // salle 2 trop étroite ; ids triés
  ['pil=-3,3.5,%203', []],
  ['', []],
])('pil trafiqué %s', (q, expected) => {
  expect(retouchesFromQuery(q, handLevel()).pillars).toEqual(expected);
});

test('dk : 5:x, 999:s, porte extérieure, 7 sans lettre ⇒ ignorés ; 12:s gardé', () => {
  const r = retouchesFromQuery('dk=5:x,999:s,0:l,7,7:,12:s,abc:l', handLevel());
  expect([...r.doors]).toEqual([[12, 'secret']]);
});

test('dk : doublons fusionnés (le dernier l’emporte), toutes les lettres', () => {
  const r = retouchesFromQuery('dk=3:l,3:p,1:n,2:s,4:a', handLevel());
  expect([...r.doors].sort((a, b) => a[0] - b[0])).toEqual([[1, 'normal'], [2, 'secret'], [3, 'portcullis'], [4, 'arch']]);
});

test('aller-retour URL', () => {
  const lv = handLevel();
  const r = retouches([3, 0], [[12, 'secret'], [5, 'locked'], [7, 'arch'], [8, 'portcullis'], [9, 'normal']]);
  const q = retouchesToQuery(r);
  expect(q).toBe('pil=0,3&dk=5:l,7:a,8:p,9:n,12:s');
  const back = retouchesFromQuery(q, lv);
  expect(back.pillars).toEqual([0, 3]);
  expect(retouchesToQuery(back)).toBe(q);
  // les mêmes valeurs encodées par URLSearchParams sont relues
  expect(retouchesToQuery(retouchesFromQuery('pil=0%2C3&dk=5%3Al', lv))).toBe('pil=0,3&dk=5:l');
  expect(retouchesToQuery(NO_RETOUCHES)).toBe('');
  expect(retouchesToQuery(retouches([3]))).toBe('pil=3');
  expect(retouchesToQuery(retouches([], [[2, 'arch']]))).toBe('dk=2:a');
});

test('nextDoorKind boucle sur 5 types', () => {
  expect(DOOR_CYCLE).toEqual(['normal', 'locked', 'secret', 'portcullis', 'arch']);
  let k = DOOR_CYCLE[0]!;
  const seen = [k];
  for (let i = 0; i < 5; i++) seen.push((k = nextDoorKind(k)));
  expect(seen).toEqual(['normal', 'locked', 'secret', 'portcullis', 'arch', 'normal']);
});

test('applyDoorRetouches : copie, types remplacés, porte extérieure intacte, niveau d’origine inchangé', () => {
  const lv = handLevel();
  const before = JSON.stringify(lv);
  const out = applyDoorRetouches(lv, retouches([], [[12, 'secret'], [0, 'arch']]));
  expect(out.doors.find((d) => d.id === 12)!.kind).toBe('secret');
  expect(out.doors.find((d) => d.id === 0)!.kind).toBe('normal');
  expect(out.doors.filter((d) => d.kind !== 'normal')).toHaveLength(1);
  expect(JSON.stringify(lv)).toBe(before);
  expect(applyDoorRetouches(lv, NO_RETOUCHES)).toBe(lv);
});

/** Paramètres d'une vue (sans retouches), salle à piliers et porte intérieure de son plan. */
function viewTargets(base: string): { room: number; door: number } {
  const v = computeView(base, () => 'x');
  const lv = v.dungeon.levels[0]!;
  return { room: lv.rooms.find(canHavePillars)!.id, door: lv.doors.find((d) => !d.outside)!.id };
}

test('computeView : seed changée ⇒ retouches vidées ; style ou dl changé ⇒ conservées', () => {
  const base = 'seed=retouche&rooms=20';
  const { room, door } = viewTargets(base);
  const rq = `pil=${room}&dk=${door}:s`;
  const a = computeView(`${base}&${rq}`, () => 'x');
  expect(a.retouches.pillars).toEqual([room]);
  expect(a.retouches.doors.get(door)).toBe('secret');
  expect(a.query.endsWith(`&${rq}`)).toBe(true);
  const styled = computeView(`${base}&style=plain&${rq}`, () => 'x', a);
  expect(styled.retouches.pillars).toEqual([room]);
  const mixed = computeView(`${base}&style=plain&dl=30&${rq}`, () => 'x', styled);
  expect(mixed.retouches.pillars).toEqual([room]);
  expect(mixed.retouches.doors.get(door)).toBe('secret');
  const reseeded = computeView(`seed=autre&rooms=20&${rq}`, () => 'x', mixed);
  expect(reseeded.retouches).toEqual(NO_RETOUCHES);
  expect(reseeded.query).not.toContain('pil=');
  expect(reseeded.query).not.toContain('dk=');
  // une fois le plan changé, les retouches lues de nouveau valent pour ce plan
  const reread = computeView(`seed=autre&rooms=20&${rq}`, () => 'x', reseeded);
  expect(reread.query).toContain('dk=');
  const resized = computeView(`seed=autre&rooms=21&${rq}`, () => 'x', reread);
  expect(resized.retouches).toEqual(NO_RETOUCHES);
});

test('rendu : piliers et porte retouchée présents ; plan (hashDungeon) inchangé', () => {
  const params = normalizeParams({ seed: 'rendu-retouches', roomCount: 20 });
  const d = generate(params);
  const hash = hashDungeon(d);
  const lv = d.levels[0]!;
  const room = lv.rooms.find(canHavePillars)!;
  const door = lv.doors.find((x) => !x.outside && x.kind === 'normal')!;
  const r = retouches([room.id], [[door.id, 'portcullis']]);
  const o = normalizeRender({ style: 'plain' });
  const plain = renderLevel(lv, params.seed, o);
  const svg = renderLevel(lv, params.seed, o, { retouches: r });
  expect(plain).not.toContain('class="pillars"');
  expect(svg).toContain('class="pillars"');
  expect(svg.match(/class="door door-portcullis"/g)?.length).toBe((plain.match(/class="door door-portcullis"/g)?.length ?? 0) + 1);
  expect(svg).toContain(`<g class="door door-portcullis" transform="translate(${door.at.x} ${door.at.y})">`);
  // piliers entre la grille et les murs
  expect(svg.indexOf('class="pillars"')).toBeGreaterThan(svg.indexOf('class="grid"'));
  expect(svg.indexOf('class="pillars"')).toBeLessThan(svg.indexOf('class="walls"'));
  expect(hashDungeon(d)).toBe(hash);
  expect(renderLevel(lv, params.seed, o, { retouches: r })).toBe(svg);
  expect(renderLevel(lv, params.seed, o, { retouches: NO_RETOUCHES })).toBe(plain);
  // sans retouches de murs ni de rendu : tout le reste est identique (aucun flux aléatoire consommé)
  const strip = (s: string) => s.replace(/<g class="pillars"[^]*?<\/g>\n?/, '');
  expect(strip(renderLevel(lv, params.seed, o, { retouches: retouches([room.id]) }))).toBe(plain);
});

test('export SVG : contient les piliers', async () => {
  const params = normalizeParams({ seed: 'export-retouches', roomCount: 15 });
  const lv = generate(params).levels[0]!;
  const room = lv.rooms.find(canHavePillars)!;
  const render = normalizeRender({ style: 'blueprint' });
  const text = await exportSvg(singleExport(lv, params, render, retouches([room.id])))[0]!.blob.text();
  expect(text).toContain('class="pillars"');
  expect(text).toContain('fill="#1b3f7a"');
  const none = await exportSvg(singleExport(lv, params, render, NO_RETOUCHES))[0]!.blob.text();
  expect(none).not.toContain('class="pillars"');
});

test('togglePillars : ajoute puis retire ; salle trop petite ou inconnue ⇒ inchangé', () => {
  const lv = handLevel();
  const a = togglePillars(NO_RETOUCHES, lv, 3);
  expect(a.pillars).toEqual([3]);
  const b = togglePillars(a, lv, 0);
  expect(b.pillars).toEqual([0, 3]);
  expect(togglePillars(b, lv, 3).pillars).toEqual([0]);
  expect(togglePillars(b, lv, 1)).toBe(b); // 4×4
  expect(togglePillars(b, lv, 99)).toBe(b);
  expect(a.doors).toBe(NO_RETOUCHES.doors);
  expect(NO_RETOUCHES.pillars).toEqual([]); // jamais modifiée en place
});

test('cycleDoorRetouche : suit le cycle depuis le type généré ; retour au type généré ⇒ entrée dk retirée', () => {
  const base = handLevel();
  // porte 5 tirée « secrète » par les pourcentages, porte 6 normale
  const lv: Level = { ...base, doors: base.doors.map((d) => (d.id === 5 ? { ...d, kind: 'secret' as const } : d)) };
  let r: Retouches = NO_RETOUCHES;
  const seen: (DoorKind | undefined)[] = [];
  for (let i = 0; i < 5; i++) {
    r = cycleDoorRetouche(r, lv, 5);
    seen.push(r.doors.get(5));
  }
  // secrète → herse → arche → normale → verrouillée → (secrète = type généré : retirée)
  expect(seen).toEqual(['portcullis', 'arch', 'normal', 'locked', undefined]);
  expect(retouchesToQuery(r)).toBe('');
  r = cycleDoorRetouche(NO_RETOUCHES, lv, 6);
  expect(retouchesToQuery(r)).toBe('dk=6:l');
  // porte extérieure ou inconnue : rien
  expect(cycleDoorRetouche(r, lv, 0)).toBe(r);
  expect(cycleDoorRetouche(r, lv, 999)).toBe(r);
  expect(NO_RETOUCHES.doors.size).toBe(0);
});

test('computeView : pil et dk conservés dans la query quand seul le rendu change', () => {
  const base = 'seed=clic&rooms=20';
  const { room, door } = viewTargets(base);
  const lv = computeView(base, () => 'x').dungeon.levels[0]!;
  // un clic sur la salle puis un sur la porte (normale ⇒ verrouillée), comme dans l'aperçu
  const r = cycleDoorRetouche(togglePillars(NO_RETOUCHES, lv, room), lv, door);
  const v = computeView(`${base}&${retouchesToQuery(r)}`, () => 'x');
  expect(v.query).toContain(`pil=${room}`);
  expect(v.query).toContain(`dk=${door}:l`);
  expect(v.svg).toContain('class="pillars"');
  expect(v.svg).toContain(`data-room="${room}"`); // aperçu interactif
});

/** Niveau : salle 0 rectangle 6×6, salle 1 en L 5×7 à encoche 3×5 (englobant ≥ 5×5 mais aucun pilier possible). */
function ellLevel(): Level {
  const lv = levelOf([{ x: 2, y: 2, w: 6, h: 6 }], [], [{ x: 30, y: 30 }]);
  return {
    ...lv,
    rooms: [...lv.rooms, { id: 1, shape: { kind: 'ell', rect: { x: 12, y: 2, w: 5, h: 7 }, notch: { x: 12, y: 2, w: 3, h: 5 } }, role: 'normal', depth: 0 }],
  };
}

test('salle sans pilier possible : ni lue dans pil, ni basculée au clic, info-bulle « trop petite »', () => {
  const lv = ellLevel();
  expect(retouchesFromQuery('pil=0,1', lv, roomHasPillars).pillars).toEqual([0]);
  expect(togglePillars(NO_RETOUCHES, lv, 1, roomHasPillars)).toBe(NO_RETOUCHES);
  expect(togglePillars(NO_RETOUCHES, lv, 0, roomHasPillars).pillars).toEqual([0]);
  const svg = renderLevel(lv, 's', normalizeRender({ style: 'plain' }), { interactive: true, retouches: retouches([0, 1]) });
  expect(svg).toMatch(/class="room-zone room-zone-small" data-room="1"[^>]*><title>Salle trop petite pour des piliers<\/title>/);
  expect(svg).toMatch(/class="room-zone" data-room="0"[^>]*><title>Retirer les piliers<\/title>/);
});

test('computeView : pil d’une salle sans pilier possible ignoré', () => {
  const base = 'seed=pp&rooms=60&shapes=varied';
  const lv = computeView(base, () => 'x').dungeon.levels[0]!;
  const none = lv.rooms.find((r) => canHavePillars(r) && !roomHasPillars(r, lv));
  const some = lv.rooms.find((r) => roomHasPillars(r, lv))!;
  expect(none).toBeDefined();
  const v = computeView(`${base}&pil=${none!.id},${some.id}`, () => 'x');
  expect(v.retouches.pillars).toEqual([some.id]);
});

test('planKey : en Rectangulaires, Salles rondes 0 ≡ Auto (même plan, retouches gardées) ; pas en Variées', () => {
  const rect = (round: string) => normalizeParams(paramsFromQuery(`seed=k&rooms=15&round=${round}`).params);
  expect(planKey(rect('0'))).toBe(planKey(rect('auto')));
  // le Dungeon garde ses paramètres (donc son empreinte diffère) ; le plan, lui, est identique
  expect(generate(rect('0')).levels).toEqual(generate(rect('auto')).levels);
  expect(planKey(rect('1'))).not.toBe(planKey(rect('auto')));
  const varied = (round: string) => normalizeParams(paramsFromQuery(`seed=k&rooms=15&shapes=varied&round=${round}`).params);
  expect(planKey(varied('0'))).not.toBe(planKey(varied('auto')));
  const base = 'seed=k&rooms=15';
  const room = computeView(base, () => 'x').dungeon.levels[0]!.rooms.find(canHavePillars)!.id;
  const auto = computeView(`${base}&round=auto&pil=${room}`, () => 'x');
  expect(computeView(`${base}&round=0&pil=${room}`, () => 'x', auto).retouches.pillars).toEqual([room]);
});

/**
 * Niveau fait main avec passages (3b §7.4) : portes 0 à 13 de `handLevel` ; 10 emplacement vide (largeur 2),
 * 11 porte de passage générée normale, 12 emplacement vide de boyau, 13 barricadé ; porte extérieure 0 restée
 * porte de salle (Rectangulaires).
 */
function passageLevel(caveEntry = false): Level {
  const base = handLevel();
  const pass = (id: number, kind: DoorKind, width = 1) => (d: Level['doors'][number]) =>
    d.id === id ? { ...d, kind, passage: { width } } : d;
  let doors = base.doors.map(pass(10, 'none', 2)).map(pass(11, 'normal')).map(pass(12, 'none')).map(pass(13, 'barricade'));
  if (caveEntry) doors = doors.map((d) => (d.id === 0 ? { ...d, kind: 'none' as const, passage: { width: 1 } } : d));
  return { ...base, doors };
}

test('cycle passage : none → normal → locked → secret → portcullis → barricade → none ; porte de salle : cycle 3a', () => {
  expect(PASSAGE_CYCLE).toEqual(['none', 'normal', 'locked', 'secret', 'portcullis', 'barricade']);
  const lv = passageLevel();
  const slot = lv.doors.find((d) => d.id === 12)!;
  const room = lv.doors.find((d) => d.id === 5)!;
  const walk = (door: Level['doors'][number], from: DoorKind, n: number): DoorKind[] => {
    const seen = [from];
    for (let i = 0; i < n; i++) seen.push((from = nextKindFor(door, from)));
    return seen;
  };
  expect(walk(slot, 'none', 6)).toEqual(['none', 'normal', 'locked', 'secret', 'portcullis', 'barricade', 'none']);
  expect(walk(room, 'normal', 5)).toEqual(['normal', 'locked', 'secret', 'portcullis', 'arch', 'normal']);
  // aucune arche sur un passage : une arche (jamais générée) repart du début du cycle de passage
  expect(nextKindFor(slot, 'arch')).toBe('none');
  // au clic : six clics sur l'emplacement vide font le tour, le dernier retire l'entrée dk
  let r: Retouches = NO_RETOUCHES;
  const seen: (DoorKind | undefined)[] = [];
  for (let i = 0; i < 6; i++) {
    r = cycleDoorRetouche(r, lv, 12);
    seen.push(r.doors.get(12));
  }
  expect(seen).toEqual(['normal', 'locked', 'secret', 'portcullis', 'barricade', undefined]);
  // porte de passage générée (pd > 0) : cycle de passage aussi, jamais d'arche
  r = NO_RETOUCHES;
  const gen: (DoorKind | undefined)[] = [];
  for (let i = 0; i < 6; i++) {
    r = cycleDoorRetouche(r, lv, 11);
    gen.push(r.doors.get(11));
  }
  expect(gen).toEqual(['locked', 'secret', 'portcullis', 'barricade', 'none', undefined]);
  expect(retouchesToQuery(cycleDoorRetouche(cycleDoorRetouche(NO_RETOUCHES, lv, 13), lv, 12))).toBe('dk=12:n,13:x');
});

test('dk trafiqué : porte de salle :x et :b ignorés, passage de grotte :a ignoré, passage :x gardé si généré autrement', () => {
  const lv = passageLevel();
  const r = retouchesFromQuery('dk=5:x,6:b,7:a,10:a,11:x,12:b,13:a,9:n', lv);
  expect([...r.doors].sort((a, b) => a[0] - b[0])).toEqual([[7, 'arch'], [9, 'normal'], [11, 'none'], [12, 'barricade']]);
  // aller-retour des nouvelles lettres
  expect(retouchesToQuery(r)).toBe('dk=7:a,9:n,11:x,12:b');
  expect(retouchesToQuery(retouchesFromQuery(retouchesToQuery(r), lv))).toBe('dk=7:a,9:n,11:x,12:b');
  // appliquées au niveau : types imposés, largeur gardée
  const out = applyDoorRetouches(lv, r);
  expect(out.doors.find((d) => d.id === 11)!.kind).toBe('none');
  expect(out.doors.find((d) => d.id === 12)).toMatchObject({ kind: 'barricade', passage: { width: 1 } });
});

test('porte extérieure : retouchable seulement si c’est un emplacement de passage (modes de grotte)', () => {
  const rect = passageLevel();
  expect(retouchesFromQuery('dk=0:n', rect).doors.size).toBe(0);
  expect(cycleDoorRetouche(NO_RETOUCHES, rect, 0)).toBe(NO_RETOUCHES);
  expect(applyDoorRetouches(rect, retouches([], [[0, 'locked']])).doors[0]!.kind).toBe('normal');
  const cave = passageLevel(true);
  const r = cycleDoorRetouche(NO_RETOUCHES, cave, 0);
  expect(retouchesToQuery(r)).toBe('dk=0:n');
  expect(applyDoorRetouches(cave, r).doors[0]).toMatchObject({ kind: 'normal', outside: true });
  expect([...retouchesFromQuery('dk=0:b', cave).doors]).toEqual([[0, 'barricade']]);
  expect(retouchesFromQuery('dk=0:a', cave).doors.size).toBe(0);
});

test('retour au type généré ⇒ entrée dk retirée (règle 3a)', () => {
  const lv = passageLevel();
  // barricade générée (13) : barricade → aucune → … → herse → barricade (retirée)
  let r: Retouches = NO_RETOUCHES;
  for (let i = 0; i < 5; i++) r = cycleDoorRetouche(r, lv, 13);
  expect(retouchesToQuery(r)).toBe('dk=13:p');
  r = cycleDoorRetouche(r, lv, 13);
  expect(r.doors.has(13)).toBe(false);
  expect(retouchesToQuery(r)).toBe('');
});

test('planKey : seuls les réglages qui changent le plan en font partie', () => {
  const key = (q: string) => planKey(paramsFromQuery(`seed=k&rooms=15&${q}`).params);
  // big=0 : la taille des grandes salles ne change rien ; à big>0 elle compte
  expect(key('bigs=xl')).toBe(key(''));
  expect(key('big=1&bigs=xl')).not.toBe(key('big=1'));
  // modes de grotte : ni connexion préférée ni nombre de couloirs
  for (const m of ['caves', 'cavern', 'mixed']) {
    expect(key(`shapes=${m}&pref=direct`)).toBe(key(`shapes=${m}`));
    expect(key(`shapes=${m}&corr=3`)).toBe(key(`shapes=${m}`));
  }
  for (const m of ['rect', 'varied']) {
    expect(key(`shapes=${m}&pref=direct`)).not.toBe(key(`shapes=${m}`));
    expect(key(`shapes=${m}&corr=3`)).not.toBe(key(`shapes=${m}`));
  }
  // Salles rondes : ignorées en Grottes et Caverne, gardées en Mixte et Variées
  for (const m of ['caves', 'cavern']) expect(key(`shapes=${m}&round=2`)).toBe(key(`shapes=${m}&round=auto`));
  for (const m of ['mixed', 'varied']) expect(key(`shapes=${m}&round=2`)).not.toBe(key(`shapes=${m}&round=auto`));
  expect(key('shapes=rect&round=2')).not.toBe(key('shapes=rect&round=auto'));
});

test('computeView : bigs à big=0 ou pref/corr en grottes ⇒ retouches gardées ; round en Mixte ⇒ vidées', () => {
  const base = 'seed=pdk&rooms=12&shapes=caves';
  const lv = computeView(base, () => 'x').dungeon.levels[0]!;
  const slot = lv.doors.find((d) => d.passage && !d.outside && d.kind === 'none')!;
  const rq = `dk=${slot.id}:b`;
  const caves = computeView(`${base}&${rq}`, () => 'x');
  expect(computeView(`${base}&bigs=xl&${rq}`, () => 'x', caves).retouches.doors.get(slot.id)).toBe('barricade');
  expect(computeView(`${base}&pref=direct&corr=2&${rq}`, () => 'x', caves).retouches.doors.get(slot.id)).toBe('barricade');
  const mixed = 'seed=pdk&rooms=12&shapes=mixed';
  const sm = computeView(mixed, () => 'x').dungeon.levels[0]!.doors.find((d) => d.passage && !d.outside && d.kind === 'none')!;
  const before = computeView(`${mixed}&dk=${sm.id}:b`, () => 'x');
  expect(before.retouches.doors.get(sm.id)).toBe('barricade');
  expect(computeView(`${mixed}&round=2&dk=${sm.id}:b`, () => 'x', before).retouches).toEqual(NO_RETOUCHES);
});

test('planKey : pd exclu ; shapes, big, bigs inclus', () => {
  const key = (q: string) => planKey(paramsFromQuery(`seed=k&rooms=15&${q}`).params);
  expect(key('shapes=caves&pd=40')).toBe(key('shapes=caves'));
  expect(key('shapes=caves')).not.toBe(key('shapes=cavern'));
  expect(key('shapes=mixed')).not.toBe(key('shapes=caves'));
  expect(key('big=1')).not.toBe(key(''));
  expect(key('big=1&bigs=xl')).not.toBe(key('big=1'));
});

test('computeView : pd changé ⇒ retouches gardées ; Mixte après Grottes ⇒ vidées', () => {
  const base = 'seed=pdk&rooms=12&shapes=caves';
  const lv = computeView(base, () => 'x').dungeon.levels[0]!;
  const slot = lv.doors.find((d) => d.passage && !d.outside && d.kind === 'none')!;
  const rq = `dk=${slot.id}:b`;
  const caves = computeView(`${base}&${rq}`, () => 'x');
  expect(caves.retouches.doors.get(slot.id)).toBe('barricade');
  expect(computeView(`${base}&pd=100&${rq}`, () => 'x', caves).retouches.doors.get(slot.id)).toBe('barricade');
  expect(computeView(`seed=pdk&rooms=12&shapes=mixed&${rq}`, () => 'x', caves).retouches).toEqual(NO_RETOUCHES);
});

test('aperçu : grotte sans zone de piliers ni info-bulle trompeuse', () => {
  const v = computeView('seed=grotte-clic&rooms=8&shapes=caves', () => 'x');
  const lv = v.dungeon.levels[0]!;
  for (const r of lv.rooms.filter((x) => x.shape.kind === 'cave')) expect(v.svg).not.toContain(`data-room="${r.id}"`);
  expect(v.svg).not.toContain('Salle trop petite pour des piliers');
  // emplacement vide : cliquable, « Ajouter une porte »
  const slot = lv.doors.find((d) => d.passage && !d.outside && d.kind === 'none')!;
  expect(v.svg).toMatch(new RegExp(`data-door="${slot.id}"[^>]*><rect[^>]*/><title>Ajouter une porte</title>`));
  // entrée de grotte cliquable
  const entry = lv.doors.find((d) => d.outside)!;
  expect(v.svg).toContain(`data-door="${entry.id}"`);
});

// --- 5a : retouches de fonction (fn) ---
const crypt = getTheme('crypt');
const fnLevel = () => generate(normalizeParams({ seed: 'fn-seed', roomCount: 12 })).levels[0]!;

test('fn : aller-retour de l\'URL, ids triés', () => {
  const lv = fnLevel();
  const ids = lv.rooms.map((r) => r.id);
  const fns = [...new Set(crypt.functions.map((f) => f.id))];
  const r = retouchesFromQuery(`fn=${ids[2]}.${fns[1]},${ids[0]}.${fns[0]}`, lv, roomHasPillars, crypt);
  const q = retouchesToQuery(r);
  expect(q).toBe(`fn=${ids[0]}.${fns[0]},${ids[2]}.${fns[1]}`);
  expect(retouchesToQuery(retouchesFromQuery(q, lv, roomHasPillars, crypt))).toBe(q);
});

test.each(['fn=99.armory', 'fn=3.forge', 'fn=3.', 'fn=a.b', 'fn=3'])('fn invalide ignoré : %s', (q) => {
  expect(retouchesFromQuery(q, fnLevel(), roomHasPillars, crypt).functions.size).toBe(0);
});

test('fn sans thème ignoré', () => {
  const lv = fnLevel();
  expect(retouchesFromQuery(`fn=${lv.rooms[0]!.id}.${crypt.functions[0]!.id}`, lv).functions.size).toBe(0);
});

test('setFunction : impose, retire (null), salle inconnue et rien à changer ⇒ même objet', () => {
  const lv = fnLevel();
  const id = lv.rooms[1]!.id;
  const fid = crypt.functions[2]!.id;
  const r = setFunction(NO_RETOUCHES, lv, id, fid);
  expect(r.functions.get(id)).toBe(fid);
  expect(setFunction(r, lv, id, fid)).toBe(r);
  const back = setFunction(r, lv, id, null);
  expect(back.functions.size).toBe(0);
  expect(setFunction(NO_RETOUCHES, lv, id, null)).toBe(NO_RETOUCHES);
  expect(setFunction(NO_RETOUCHES, lv, 9999, fid)).toBe(NO_RETOUCHES);
});

test('setFunction conserve piliers et portes', () => {
  const lv = fnLevel();
  const r0 = { pillars: [1], doors: new Map([[2, 'secret' as const]]), functions: new Map() };
  const r = setFunction(r0, lv, lv.rooms[0]!.id, crypt.functions[0]!.id);
  expect(r.pillars).toEqual([1]);
  expect(r.doors.get(2)).toBe('secret');
});

test('functionMenu : titre, Automatique (tirée), fonctions uniques dans l\'ordre, affichée cochée', () => {
  const lv = fnLevel();
  const id = lv.rooms[1]!.id;
  const drawn = assignFunctions(lv, crypt, 's', new Map()).get(id)!;
  const ids = [...new Set(crypt.functions.map((f) => f.id))];
  const m = functionMenu(lv, crypt, 's', NO_RETOUCHES, id)!;
  expect(m.title).toBe(`Salle ${id} — ${functionName('crypt', drawn)}`);
  expect(m.auto).toBe(`Automatique (${functionName('crypt', drawn)})`);
  expect(m.drawn).toBe(drawn);
  expect(m.shown).toBe(drawn);
  expect(m.forced).toBe(false);
  expect(m.items.map((i) => i.id)).toEqual(ids);
  expect(m.items.map((i) => i.label)).toEqual(ids.map((f) => functionName('crypt', f)));
  const other = ids.find((f) => f !== drawn)!;
  const m2 = functionMenu(lv, crypt, 's', setFunction(NO_RETOUCHES, lv, id, other), id)!;
  expect(m2.title).toBe(`Salle ${id} — ${functionName('crypt', other)}`);
  expect(m2.auto).toBe(`Automatique (${functionName('crypt', drawn)})`);
  expect(m2.shown).toBe(other);
  expect(m2.forced).toBe(true);
  expect(functionMenu(lv, crypt, 's', NO_RETOUCHES, 9999)).toBeNull();
});

test('computeView : th efface fn mais garde pil et dk ; et garde fn ; seed efface tout', () => {
  const base = 'seed=fnview&rooms=20';
  const { room, door } = viewTargets(base);
  const lv = computeView(base, () => 'x').dungeon.levels[0]!;
  const rid = lv.rooms[0]!.id;
  const fid = crypt.functions[0]!.id;
  const rq = `pil=${room}&dk=${door}:s&fn=${rid}.${fid}`;
  const a = computeView(`${base}&th=crypt&${rq}`, () => 'x');
  expect(a.retouches.functions.get(rid)).toBe(fid);
  const b = computeView(`${base}&th=crypt&et=ruined&${rq}`, () => 'x', a);
  expect(b.retouches.functions.get(rid)).toBe(fid);
  const c = computeView(`${base}&th=sewer&${rq}`, () => 'x', b);
  expect(c.retouches.functions.size).toBe(0);
  expect(c.retouches.pillars).toEqual([room]);
  expect(c.retouches.doors.get(door)).toBe('secret');
  expect(c.query).not.toContain('fn=');
  expect(computeView(`seed=fnother&rooms=20&th=crypt&${rq}`, () => 'x', a).retouches).toEqual(NO_RETOUCHES);
});

test('décor : la salle retouchée change, les autres non', () => {
  const lv = fnLevel();
  const o = normalizeRender({ theme: 'crypt', state: 'active' });
  const geom = buildGeometry(lv);
  const layout = (functions: ReadonlyMap<number, string>) =>
    decorLayout(lv, o, 'fn-seed', { pillars: [], functionOverrides: functions, geom }).props;
  const inRoom = (id: number, p: { x: number; y: number }) =>
    shapeCells(lv.rooms.find((r) => r.id === id)!.shape).some((c) => c.x === p.x && c.y === p.y);
  const area = (r: (typeof lv.rooms)[number]) => shapeCells(r.shape).length;
  const id = [...lv.rooms].sort((a, b) => area(b) - area(a))[0]!.id;
  // la fonction qui suit la fonction tirée dans la liste (ce que donnait le premier clic avant le menu)
  const ids = [...new Set(crypt.functions.map((f) => f.id))];
  const drawn = assignFunctions(lv, crypt, 'fn-seed', new Map()).get(id)!;
  const r = setFunction(NO_RETOUCHES, lv, id, ids[(ids.indexOf(drawn) + 1) % ids.length]!);
  expect(r.functions.has(id)).toBe(true);
  const before = layout(new Map()), after = layout(r.functions);
  expect(after.filter((p) => inRoom(id, p))).not.toEqual(before.filter((p) => inRoom(id, p)));
  expect(after.filter((p) => !inRoom(id, p))).toEqual(before.filter((p) => !inRoom(id, p)));
  const svg = (rt: Retouches) => renderLevel(lv, 'fn-seed', o, { retouches: rt });
  expect(svg(r)).not.toBe(svg(NO_RETOUCHES));
});
