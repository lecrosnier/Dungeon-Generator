import { describe, expect, test } from 'vitest';
import type { Dungeon, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { caveShape, translateShape } from '../src/core/shapes';
import { generate } from '../src/gen/generate';
import { checkInvariants } from './invariants';

const params = normalizeParams({ seed: 'mut', roomCount: 12, loopRate: 0.3 });
const valid = generate(params);

/** Clone le donjon valide, applique l'altération sur son niveau 0 et renvoie les erreurs des invariants. */
function mutate(alter: (l: Level) => void, p = params): string[] {
  const d: Dungeon = structuredClone(valid);
  alter(d.levels[0]!);
  return checkInvariants(d, p);
}
const rectOf = (l: Level, i: number) => {
  const s = l.rooms[i]!.shape;
  if (s.kind !== 'rect') throw new Error('salle rectangulaire attendue');
  return s.rect;
};
const corridorConn = (l: Level) => l.connections.find((c) => c.via.kind === 'corridor')!;
const directConn = (l: Level) => l.connections.find((c) => c.via.kind === 'direct')!;
const corridorOf = (l: Level) => {
  const via = corridorConn(l).via;
  if (via.kind !== 'corridor') throw new Error('couloir attendu');
  return l.corridors.find((c) => c.id === via.corridor)!;
};

test('le donjon de référence est valide et contient couloirs, portes directes et boucles', () => {
  expect(checkInvariants(valid, params)).toEqual([]);
  const l = valid.levels[0]!;
  expect(l.corridors.length).toBeGreaterThan(0);
  expect(l.connections.some((c) => c.via.kind === 'direct')).toBe(true);
  expect(l.rooms.length).toBeGreaterThanOrEqual(3);
});

describe('chaque invariant détecte sa mutation', () => {
  test('case partagée entre deux éléments', () => {
    expect(mutate((l) => { l.corridors[0]!.cells[0] = { x: rectOf(l, 0).x, y: rectOf(l, 0).y }; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/partagée par/)]));
  });
  test('salle hors de la zone moins la marge', () => {
    expect(mutate((l) => { rectOf(l, 1).x = l.bounds.x; })).toEqual(expect.arrayContaining([expect.stringMatching(/hors de la zone moins la marge/)]));
  });
  test('numérotation décalée', () => {
    expect(mutate((l) => { l.rooms[2]!.id = 99; })).toEqual(expect.arrayContaining([expect.stringMatching(/numérotée 99/)]));
  });
  test('rôle incorrect', () => {
    expect(mutate((l) => { l.rooms[1]!.role = 'entrance'; })).toEqual(expect.arrayContaining([expect.stringMatching(/de rôle/)]));
  });
  test('profondeur décroissante', () => {
    expect(mutate((l) => { l.rooms[l.rooms.length - 1]!.depth = -1; })).toEqual(expect.arrayContaining([expect.stringMatching(/profondeur décroissante/)]));
  });
  test('deux éléments 8-voisins', () => {
    expect(mutate((l) => {
      const a = rectOf(l, 0), b = rectOf(l, 1);
      b.x = a.x + a.w; b.y = a.y; // collés : 8-voisins
    })).toEqual(expect.arrayContaining([expect.stringMatching(/8-voisins/)]));
  });
  test('couloir trop long', () => {
    expect(mutate((l) => {
      const co = corridorOf(l);
      const last = co.cells[co.cells.length - 1]!;
      while (co.cells.length < 9) co.cells.push({ x: last.x + co.cells.length, y: last.y + 50 });
    })).toEqual(expect.arrayContaining([expect.stringMatching(/de longueur 9/)]));
  });
  test('couloir discontinu', () => {
    expect(mutate((l) => { const c = corridorOf(l).cells; c[c.length - 1] = { x: c[c.length - 1]!.x + 20, y: c[c.length - 1]!.y + 20 }; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/discontinu/)]));
  });
  test('couloir de largeur 2', () => {
    expect(mutate((l) => {
      const co = corridorOf(l);
      const c0 = co.cells[0]!, c1 = co.cells[1]!;
      // case parallèle à la première, voisine de la seconde sans être sa suivante
      const dx = c1.x - c0.x, dy = c1.y - c0.y;
      const side = dx !== 0 ? { x: 0, y: 1 } : { x: 1, y: 0 };
      co.cells.push({ x: c0.x + side.x, y: c0.y + side.y });
    })).toEqual(expect.arrayContaining([expect.stringMatching(/plus large qu'une case/)]));
  });
  test('deux portes sur la même case', () => {
    expect(mutate((l) => { l.doors[1]!.at = { ...l.doors[0]!.at }; })).toEqual(expect.arrayContaining([expect.stringMatching(/deux portes en/)]));
  });
  test('portes collées', () => {
    expect(mutate((l) => { l.doors[1]!.at = { x: l.doors[0]!.at.x + 1, y: l.doors[0]!.at.y }; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/portes \d+ et \d+ collées en/)]));
  });
  test('porte sur une case de sol', () => {
    expect(mutate((l) => { l.doors[0]!.at = { ...l.corridors[0]!.cells[0]! }; })).toEqual(expect.arrayContaining([expect.stringMatching(/sur une case de sol/)]));
  });
  test('porte inconnue', () => {
    expect(mutate((l) => { const v = directConn(l).via; if (v.kind === 'direct') v.door = 9999; })).toEqual(expect.arrayContaining([expect.stringMatching(/porte 9999 inconnue/)]));
  });
  test('porte utilisée deux fois', () => {
    expect(mutate((l) => {
      const [c1, c2] = l.connections.filter((c) => c.via.kind === 'direct');
      if (c1!.via.kind === 'direct' && c2!.via.kind === 'direct') c2!.via.door = c1!.via.door;
    })).toEqual(expect.arrayContaining([expect.stringMatching(/utilisée deux fois/)]));
  });
  test('porte non adjacente', () => {
    expect(mutate((l) => {
      const v = directConn(l).via;
      if (v.kind === 'direct') l.doors.find((d) => d.id === v.door)!.at = { x: l.bounds.x + 1, y: l.bounds.y };
    })).toEqual(expect.arrayContaining([expect.stringMatching(/non voisine de/)]));
  });
  test('orientation de porte incohérente', () => {
    expect(mutate((l) => {
      const v = directConn(l).via;
      if (v.kind === 'direct') { const d = l.doors.find((x) => x.id === v.door)!; d.orientation = d.orientation === 'h' ? 'v' : 'h'; }
    })).toEqual(expect.arrayContaining([expect.stringMatching(/d'orientation incohérente/)]));
  });
  test('porte voisine d\'un élément inattendu', () => {
    expect(mutate((l) => {
      const v = directConn(l).via;
      const c = directConn(l);
      if (v.kind === 'direct') c.b = l.rooms.find((r) => r.id !== c.a && r.id !== c.b)!.id;
    })).toEqual(expect.arrayContaining([expect.stringMatching(/porte \d+ voisine de/)]));
  });
  test('connexion vers une salle inexistante', () => {
    expect(mutate((l) => { l.connections[0]!.b = 9999; })).toEqual(expect.arrayContaining([expect.stringMatching(/salles \d+-9999 invalides/)]));
  });
  test('connexion d\'une salle avec elle-même', () => {
    expect(mutate((l) => { l.connections[0]!.b = l.connections[0]!.a; })).toEqual(expect.arrayContaining([expect.stringMatching(/invalides/)]));
  });
  test('couloir inconnu', () => {
    expect(mutate((l) => { const v = corridorConn(l).via; if (v.kind === 'corridor') v.corridor = 9999; })).toEqual(expect.arrayContaining([expect.stringMatching(/couloir 9999 inconnu/)]));
  });
  test('couloir utilisé deux fois', () => {
    expect(mutate((l) => {
      const [c1, c2] = l.connections.filter((c) => c.via.kind === 'corridor');
      if (c1!.via.kind === 'corridor' && c2!.via.kind === 'corridor') c2!.via.corridor = c1!.via.corridor;
    })).toEqual(expect.arrayContaining([expect.stringMatching(/couloir \d+ utilisé deux fois/)]));
  });
  test('porte a hors du début du couloir', () => {
    expect(mutate((l) => { const co = corridorOf(l); co.cells.reverse(); })).toEqual(expect.arrayContaining([expect.stringMatching(/hors du début du couloir/)]));
  });
  test('porte b hors de la fin du couloir', () => {
    expect(mutate((l) => { const co = corridorOf(l); co.cells.reverse(); })).toEqual(expect.arrayContaining([expect.stringMatching(/hors de la fin du couloir/)]));
  });
  test('couloir à deux coudes', () => {
    const l0 = valid.levels[0]!;
    const withBend = l0.connections.find((c) => {
      if (c.via.kind !== 'corridor') return false;
      const via = c.via;
      const co = l0.corridors.find((x) => x.id === via.corridor)!;
      return co.cells.length >= 4;
    });
    expect(withBend).toBeDefined();
    expect(mutate((l) => {
      const via = l.connections.find((c) => c.id === withBend!.id)!.via;
      if (via.kind !== 'corridor') return;
      const co = l.corridors.find((x) => x.id === via.corridor)!;
      const [da, db] = via.doors.map((id) => l.doors.find((d) => d.id === id)!);
      // chemin en zigzag : porte a, cases, porte b déplacées pour créer deux coudes
      const o = da!.at;
      co.cells = [{ x: o.x + 1, y: o.y }, { x: o.x + 1, y: o.y + 1 }, { x: o.x + 2, y: o.y + 1 }, { x: o.x + 2, y: o.y + 2 }];
      db!.at = { x: o.x + 3, y: o.y + 2 };
    })).toEqual(expect.arrayContaining([expect.stringMatching(/coudes/)]));
  });
  test('couloir trop court', () => {
    expect(mutate((l) => { corridorOf(l).cells.length = 1; })).toEqual(expect.arrayContaining([expect.stringMatching(/de longueur 1/)]));
  });
  test('porte extérieure éloignée de l\'entrée', () => {
    expect(mutate((l) => { l.doors.find((d) => d.outside)!.at = { x: l.bounds.x, y: l.bounds.y }; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/porte extérieure : porte \d+ non voisine de salle 1/)]));
  });
  test('couloir sans connexion', () => {
    expect(mutate((l) => { l.corridors.push({ id: 9999, cells: [{ x: l.bounds.x + 1, y: l.bounds.y + 1 }, { x: l.bounds.x + 2, y: l.bounds.y + 1 }] }); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/couloir 9999 sans connexion/)]));
  });
  test('aucune porte extérieure', () => {
    expect(mutate((l) => { for (const d of l.doors) delete d.outside; })).toEqual(expect.arrayContaining([expect.stringMatching(/0 portes extérieures/)]));
  });
  test('deux portes extérieures', () => {
    expect(mutate((l) => { l.doors.find((d) => !d.outside)!.outside = true; })).toEqual(expect.arrayContaining([expect.stringMatching(/2 portes extérieures/)]));
  });
  test('porte sans connexion', () => {
    expect(mutate((l) => { l.doors.push({ id: 9999, at: { x: l.bounds.x, y: l.bounds.y }, orientation: 'h', kind: 'normal' }); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/porte 9999 sans connexion/)]));
  });
  test('entrée hors du bord demandé', () => {
    const edge = normalizeParams({ seed: 'mut', roomCount: 12, loopRate: 0.3, entrance: 'edge-n' });
    const d = generate(edge);
    expect(checkInvariants(d, edge)).toEqual([]);
    const other = { ...edge, entrance: 'edge-s' as const };
    expect(checkInvariants(d, other)).toEqual(expect.arrayContaining([expect.stringMatching(/hors du bord edge-s/)]));
  });
  test('entrée centrale loin du centre', () => {
    const edge = normalizeParams({ seed: 'mut', roomCount: 12, loopRate: 0.3, entrance: 'edge-n' });
    const d = generate(edge);
    expect(checkInvariants(d, { ...edge, entrance: 'center' })).toEqual(expect.arrayContaining([expect.stringMatching(/entrée centrale loin du centre/)]));
  });
  test('salle inaccessible', () => {
    expect(mutate((l) => { l.connections = l.connections.filter((c) => c.a !== l.rooms.length && c.b !== l.rooms.length); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/inaccessible/)]));
  });
  test('profondeur incohérente avec le graphe', () => {
    expect(mutate((l) => { l.rooms[l.rooms.length - 1]!.depth += 5; })).toEqual(expect.arrayContaining([expect.stringMatching(/au lieu de/)]));
  });
});

/** Bloc de cases [x0, x1] × [y0, y1] (bornes comprises). */
const block = (x0: number, x1: number, y0: number, y1: number) => {
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};
const caveParams = normalizeParams({ seed: 'grotte', roomShapes: 'mixed', entrance: 'edge-s' });
/**
 * Niveau de grottes construit à la main : entrée taillée (1) — galerie — grotte 2 ; grottes 2 et 3
 * contiguës (open) ; grotte 3 — boyau de 2 cases de large — grotte 4.
 */
const caveDungeon = (): Dungeon => ({
  generatorVersion: 2,
  params: caveParams,
  warnings: [],
  levels: [{
    index: 0,
    bounds: { x: 0, y: 0, w: 30, h: 20 },
    rooms: [
      { id: 1, shape: { kind: 'rect', rect: { x: 2, y: 14, w: 5, h: 5 } }, role: 'entrance', depth: 0 },
      { id: 2, shape: caveShape(block(2, 7, 6, 10)), role: 'normal', depth: 1 },
      { id: 3, shape: caveShape(block(8, 12, 6, 10)), role: 'normal', depth: 2 },
      { id: 4, shape: caveShape(block(17, 21, 5, 10)), role: 'normal', depth: 3 },
    ],
    corridors: [
      { id: 1, cells: [{ x: 4, y: 12 }, { x: 4, y: 11 }] },
      { id: 2, cells: block(13, 16, 7, 8), style: 'cave' },
    ],
    doors: [
      { id: 1, at: { x: 4, y: 19 }, orientation: 'h', kind: 'normal', outside: true },
      { id: 2, at: { x: 4, y: 13 }, orientation: 'h', kind: 'normal' },
    ],
    connections: [
      { id: 1, a: 1, b: 2, via: { kind: 'gallery', corridor: 1, door: 2 }, isLoop: false },
      { id: 2, a: 2, b: 3, via: { kind: 'open' }, isLoop: false },
      { id: 3, a: 3, b: 4, via: { kind: 'tunnel', corridor: 2 }, isLoop: false },
    ],
  }],
});
function mutateCave(alter: (l: Level) => void): string[] {
  const d = caveDungeon();
  alter(d.levels[0]!);
  return checkInvariants(d, caveParams);
}
const tunnel = (l: Level) => l.corridors.find((c) => c.id === 2)!;

describe('grottes : invariants étendus', () => {
  test('le niveau de grottes de référence est valide (galerie, open, boyau de 2 cases)', () => {
    expect(checkInvariants(caveDungeon(), caveParams)).toEqual([]);
  });
  test('invariants : connexion open entre zones contiguës acceptée ; même contact sans open ⇒ violation', () => {
    expect(mutateCave((l) => { l.connections = l.connections.filter((c) => c.via.kind !== 'open'); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/salle 3 et salle 2 8-voisins|salle 2 et salle 3 8-voisins/)]));
  });
  test('connexion open entre salles non contiguës', () => {
    expect(mutateCave((l) => {
      l.connections.push({ id: 4, a: 2, b: 4, via: { kind: 'open' }, isLoop: true });
    })).toEqual(expect.arrayContaining([expect.stringMatching(/connexion 4 : salles 2 et 4 non contiguës/)]));
  });
  test('mutations : boyau de 3 cases de large', () => {
    expect(mutateCave((l) => { tunnel(l).cells.push(...block(13, 15, 9, 9)); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/boyau 2 plus large que deux cases/)]));
  });
  test('mutations : zone inaccessible', () => {
    expect(mutateCave((l) => { l.connections = l.connections.filter((c) => c.via.kind !== 'tunnel'); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/salle 4 inaccessible/)]));
    expect(mutateCave((l) => { l.connections = l.connections.filter((c) => c.via.kind !== 'open'); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/salle 3 inaccessible/)]));
  });
  test('mutations : boyau qui ne touche pas sa salle', () => {
    expect(mutateCave((l) => { tunnel(l).cells = block(14, 16, 7, 8); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/boyau 2 ne touche pas salle 3/)]));
  });
  test('mutations : boyau discontinu', () => {
    expect(mutateCave((l) => { tunnel(l).cells.push({ x: 14, y: 3 }); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/boyau 2 discontinu/)]));
  });
  test('mutations : galerie qui ne touche pas sa grotte', () => {
    expect(mutateCave((l) => { l.rooms[1]!.shape = translateShape(l.rooms[1]!.shape, 0, -1); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/galerie 1 ne touche pas salle 2/)]));
  });
  test('mutations : galerie qui touche sa grotte ailleurs qu’à son bout', () => {
    // La grotte 2 s'avance en (3,11) : l'avant-dernière case de la galerie (4,12) la touche en diagonale.
    expect(mutateCave((l) => { l.rooms[1]!.shape = caveShape([...block(2, 7, 6, 10), { x: 3, y: 11 }]); }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/galerie 1 touche salle 2 hors de son bout en 4,12/)]));
  });
  test('mutations : style de couloir incohérent avec la connexion', () => {
    expect(mutateCave((l) => { delete tunnel(l).style; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/connexion 3 : couloir 2 n'est pas un boyau/)]));
    expect(mutateCave((l) => { l.corridors[0]!.style = 'cave'; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/connexion 1 : couloir 1 est un boyau/)]));
  });
  test('mutations : boyau qui touche une salle étrangère', () => {
    // Le boyau relie désormais 2 et 4 : il touche toujours la salle 3, qui lui est étrangère.
    expect(mutateCave((l) => { l.connections[2]!.a = 2; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/couloir 2 et salle 3 8-voisins|salle 3 et couloir 2 8-voisins/)]));
  });
});

describe('grottes : largeur des boyaux et entrée (tâche 3)', () => {
  test('mutations : boyau en biais de trois diagonales (aucun bloc 3×3) ⇒ plus large que deux cases', () => {
    // Escalier de trois cases d'épaisseur entre la grotte 3 (x 8–12) et la grotte 4 (x 17–21).
    const band = [13, 14, 15, 16].flatMap((x) => [0, 1, 2].map((k) => ({ x, y: 7 + (x - 13) + k })));
    expect(mutateCave((l) => { tunnel(l).cells = band; }))
      .toEqual(expect.arrayContaining([expect.stringMatching(/boyau 2 plus large que deux cases/)]));
    // Escalier simple (deux diagonales) : accepté.
    const stair = [13, 14, 15, 16].flatMap((x) => [0, 1].map((k) => ({ x, y: 7 + (x - 13) + k })));
    expect(mutateCave((l) => { tunnel(l).cells = stair; })).toEqual([]);
  });

  const entryParams = normalizeParams({ seed: 'entree', roomShapes: 'caves', entrance: 'edge-s' });
  /** Grotte d'entrée seule : corps 6×5 et boyau d'entrée d'une case de large jusqu'au bord sud. */
  const entryDungeon = (extra: { x: number; y: number }[] = [], tail = [15, 16, 17, 18]): Dungeon => ({
    generatorVersion: 2,
    params: entryParams,
    warnings: [],
    levels: [{
      index: 0,
      bounds: { x: 0, y: 0, w: 20, h: 20 },
      rooms: [{ id: 1, shape: caveShape([...block(4, 9, 10, 14), ...tail.map((y) => ({ x: 6, y })), ...extra]), role: 'entrance', depth: 0 }],
      corridors: [],
      doors: [{ id: 1, at: { x: 6, y: 19 }, orientation: 'h', kind: 'normal', outside: true }],
      connections: [],
    }],
  });
  test('entrée de grotte : boyau d’une case jusqu’au bord, porte au bout (valide)', () => {
    expect(checkInvariants(entryDungeon(), entryParams)).toEqual([]);
  });
  test('mutations : boyau d’entrée élargi ou trop court', () => {
    expect(checkInvariants(entryDungeon([{ x: 7, y: 18 }]), entryParams))
      .toEqual(expect.arrayContaining([expect.stringMatching(/boyau d'entrée plus large qu'une case/)]));
    expect(checkInvariants(entryDungeon([], [15]), entryParams))
      .toEqual(expect.arrayContaining([expect.stringMatching(/porte extérieure : porte 1 non voisine de salle 1/)]));
    // Grotte collée au bord (pas de boyau) : le corps touche la porte.
    const flat: Dungeon = entryDungeon([...block(4, 9, 15, 18)], []);
    expect(checkInvariants(flat, entryParams))
      .toEqual(expect.arrayContaining([expect.stringMatching(/boyau d'entrée plus large qu'une case/)]));
  });
});

test('mutations : porte de salle posée contre une grotte (seule la porte extérieure en est exemptée)', () => {
  // Grottes 2 et 3 séparées par une colonne de roche, reliées par une porte directe : une grotte n'a pas d'emplacement de porte.
  expect(mutateCave((l) => {
    l.rooms[2]!.shape = caveShape(block(9, 12, 6, 10));
    l.doors.push({ id: 3, at: { x: 8, y: 8 }, orientation: 'v', kind: 'normal' });
    l.connections[1] = { id: 2, a: 2, b: 3, via: { kind: 'direct', door: 3 }, isLoop: false };
  })).toEqual(expect.arrayContaining([expect.stringMatching(/porte 3 hors des emplacements de porte de la salle 2/)]));
});
