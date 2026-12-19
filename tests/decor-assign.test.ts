import { expect, test } from 'vitest';
import type { Level, Room } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { generate } from '../src/gen/generate';
import { assignFunctions } from '../src/decor/assign';
import { THEME_IDS } from '../src/decor/ids';
import { getTheme } from '../src/decor/themes';
import { fr } from '../src/i18n/fr';

function room(id: number, w: number, depth: number, extra: Partial<Room> = {}): Room {
  return { id, shape: { kind: 'rect', rect: { x: id * 20, y: 0, w, h: w } }, role: depth === 0 ? 'entrance' : 'normal', depth, ...extra };
}
const levelOf = (rooms: Room[]): Level => ({ index: 0, bounds: { x: 0, y: 0, w: 500, h: 100 }, rooms, corridors: [], doors: [], passages: [] }) as unknown as Level;
const fnsOf = (m: Map<number, string>) => [...m.values()];

test('3 salles dwarf : guard-room, armory, prison', () => {
  const m = assignFunctions(levelOf([room(0, 5, 0), room(1, 6, 1), room(2, 4, 2)]), getTheme('dwarf'), 's');
  expect(fnsOf(m).sort()).toEqual(['armory', 'guard-room', 'prison']);
  expect(m.get(0)).toBe('guard-room');
  expect(m.get(2)).toBe('prison');
});

test('1 salle : guard-room sur l\'entrée', () => {
  expect(assignFunctions(levelOf([room(0, 5, 0)]), getTheme('dwarf'), 's').get(0)).toBe('guard-room');
});

test('20 salles crypt : liste complète puis fonctions * en boucle', () => {
  const rooms = Array.from({ length: 20 }, (_, i) => room(i, 5 + (i % 4), i));
  const fns = fnsOf(assignFunctions(levelOf(rooms), getTheme('crypt'), 's'));
  const count = (id: string) => fns.filter((f) => f === id).length;
  expect(fns).toHaveLength(20);
  for (const f of getTheme('crypt').functions) expect(count(f.id)).toBeGreaterThanOrEqual(1);
  expect(count('ossuary')).toBe(7);
  expect(count('vault')).toBe(7);
});

test('placement G, E, F', () => {
  const rooms = [room(0, 5, 0), room(1, 9, 1), room(2, 6, 3), room(3, 12, 2, { big: true }), room(4, 5, 4)];
  const dwarf = assignFunctions(levelOf(rooms), getTheme('dwarf'), 's');
  expect(dwarf.get(3)).toBe('great-hall'); // G : la grande salle
  expect(dwarf.get(0)).toBe('guard-room'); // E
  const noBig = rooms.map((r) => ({ ...r, big: undefined }));
  expect(assignFunctions(levelOf(noBig as Room[]), getTheme('dwarf'), 's').get(3)).toBe('great-hall'); // aire max
  const f = assignFunctions(levelOf([room(0, 5, 0), room(1, 8, 1), room(2, 5, 7), room(3, 5, 3), room(4, 5, 2), room(5, 9, 4)]), getTheme('dragon'), 's');
  expect(f.get(5)).toBe('dragon-hoard'); // G,F : tiers le plus profond, puis la plus grande aire dedans
});

test('F : la plus profonde ; F+P : la plus profonde parmi le tiers de plus petite aire', () => {
  const rooms = [room(0, 5, 0), room(1, 12, 1), room(2, 8, 2), room(3, 7, 3), room(4, 6, 4), room(5, 9, 9), room(6, 4, 6), room(7, 3, 5)];
  const m = assignFunctions(levelOf(rooms), getTheme('crypt'), 's');
  expect(m.get(1)).toBe('necropolis'); // la plus grande
  expect(m.get(5)).toBe('lord-tomb'); // F seul : la plus profonde, distincte de la plus grande
  expect(m.get(6)).toBe('funeral-treasury'); // F+P : tiers des plus petites (7, 6), la plus profonde
});

test('thème sans fonction répétable : erreur claire', () => {
  const t = { ...getTheme('dwarf'), functions: getTheme('dwarf').functions.map((f) => ({ ...f, repeat: false })) };
  const rooms = Array.from({ length: 13 }, (_, i) => room(i, 5, i));
  expect(() => assignFunctions(levelOf(rooms), t, 's')).toThrow(/répétable/);
});

test('déterminisme et overrides', () => {
  const lvl = levelOf(Array.from({ length: 8 }, (_, i) => room(i, 4 + i, i)));
  const a = assignFunctions(lvl, getTheme('sewer'), 'x');
  expect(assignFunctions(lvl, getTheme('sewer'), 'x')).toEqual(a);
  const b = assignFunctions(lvl, getTheme('sewer'), 'x', new Map([[3, 'forge']]));
  for (const [id, f] of a) expect(b.get(id)).toBe(id === 3 ? 'forge' : f);
});

test('couverture : caverne de 40 salles', () => {
  const lvl = generate(normalizeParams({ seed: 'cav', roomShapes: 'cavern', roomCount: 40 })).levels[0]!;
  for (const id of THEME_IDS) {
    const m = assignFunctions(lvl, getTheme(id), 'cav');
    for (const r of lvl.rooms) expect(m.get(r.id)).toBeTruthy();
  }
});

test('textes : chaque fonction a sa clé fr', () => {
  for (const id of THEME_IDS) {
    expect((fr as Record<string, string>)[`theme.${id}`]).toBeTruthy();
    for (const f of getTheme(id).functions) expect((fr as Record<string, string>)[`function.${id}.${f.id}`]).toBeTruthy();
  }
});

/** Listes de la spec 5a §11 (ordre, marqueurs, * ; `water` de la spec 5b §4). */
const LISTS_5B: Record<string, string[]> = {
  castle: ['guard-room E', 'cells P', 'torture-chamber', 'armory', 'barracks *', 'storeroom *', 'jailer-office', 'well-room', 'audience-hall G', 'treasury F,P'],
  cave: ['entrance-cave E', 'den *', 'mushroom-farm *', 'underground-lake G ~', 'chasm', 'crystal-gallery', 'lair F'],
  temple: ['narthex E', 'nave G', 'sacristy', 'monk-cells P *', 'refectory', 'library', 'reliquary', 'crypt', 'sanctuary F'],
  goblin: ['guard-post E', 'dormitory *', 'larder', 'wolf-kennel', 'feast-hall G', 'dungeon P', 'shaman-hut', 'chief-hall F', 'loot F,P'],
  // la liste de la spec n'a pas de fonction * ; la bibliothèque se répète (sinon l'attribution échoue au-delà de 9 salles); mushroom-farm * : point d'arrêt
  wizard: ['guarded-vestibule E', 'library *', 'laboratory', 'ingredient-store', 'menagerie', 'summoning-circle', 'apartments', 'observatory', 'vault F,P'],
  mine: ['pithead E', 'extraction-gallery *', 'ore-depot *', 'tool-store', 'miners-dormitory', 'foundry', 'collapsed-shaft', 'cursed-vein F'],
  elven: ['portico E', 'inner-garden G', 'hall-of-songs', 'library', 'baths ~', 'apartments *', 'council-chamber', 'moon-sanctuary F'],
};

test('5b : ordre du menu des thèmes', () => {
  expect(THEME_IDS).toEqual(['castle', 'crypt', 'sewer', 'cave', 'temple', 'dwarf', 'goblin', 'dragon', 'wizard', 'mine', 'elven', 'flotilla']);
});

test.each(Object.keys(LISTS_5B))('5b : fonctions du thème %s', (id) => {
  const theme = getTheme(id as (typeof THEME_IDS)[number]);
  expect(theme.id).toBe(id);
  expect(theme.floodCorridors).toBe(false);
  const got = theme.functions.map((f) => [f.id, f.place.join(','), f.water ? '~' : '', f.repeat ? '*' : ''].filter(Boolean).join(' '));
  const want = LISTS_5B[id]!.map((s) => {
    const parts = s.split(' ');
    const water = parts.includes('~') ? '~' : '';
    const rep = parts.includes('*') ? '*' : '';
    const place = parts.slice(1).filter((p) => p !== '~' && p !== '*').join(',');
    return [parts[0], place, water, rep].filter(Boolean).join(' ');
  });
  expect(got).toEqual(want);
  expect(theme.functions.some((f) => f.repeat)).toBe(true);
  for (const f of theme.functions) if (f.water) expect(f.water).toBe(f.id === 'baths' ? 'bath' : 'pool');
  for (const f of theme.functions) if (!f.water) expect(f.recipe.length, f.id).toBeGreaterThan(0);
  expect((fr as Record<string, string>)[`option.theme.${id}`]).toBeTruthy();
});
