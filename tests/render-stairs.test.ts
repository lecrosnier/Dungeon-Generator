import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, rectsOverlap, type Rect } from '../src/core/geometry';
import type { GenerationParams } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { shapeCells } from '../src/core/shapes';
import type { DungeonStack } from '../src/core/stack';
import { addLevel, generateStack, updateLevel, type StackResult } from '../src/core/stackOps';
import { stackFromQuery } from '../src/core/stackQuery';
import { assignFunctions } from '../src/decor/assign';
import { STATE_IDS, type StateId, type ThemeId } from '../src/decor/ids';
import { getTheme } from '../src/decor/themes';
import { generate } from '../src/gen/generate';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender, STYLE_IDS, type RenderOptions } from '../src/render/options';
import { decorLayout } from '../src/render/parts/decor';
import { labelRect } from '../src/render/parts/labels';
import { stairEnds, stairLayout, type StairEnd } from '../src/render/parts/stairs';
import { renderLevel } from '../src/render/svg';
import { levelOf } from './helpers';

const KINDS = ['stairs', 'spiral', 'ladder', 'shaft', 'ramp'] as const;

function ground(params: Partial<GenerationParams>, theme: ThemeId | 'none', state: StateId = 'active'): DungeonStack {
  return {
    levels: [{
      floor: 0,
      params: normalizeParams({ roomCount: 12, ...params }),
      ambiance: { theme, state, decor: true, environment: 'underground' },
      retouchesQuery: '',
    }],
    stairways: [],
  };
}

/** Pile de trois niveaux (étage, rez-de-chaussée, sous-sol). */
function three(name: string, p: Partial<GenerationParams>, theme: ThemeId | 'none', state: StateId = 'active'): DungeonStack {
  const seedFor = (floor: number) => `${name}/${floor}`;
  return addLevel(addLevel(ground({ ...p, seed: name }, theme, state), 'up', seedFor), 'down', seedFor);
}

/** Extrémités des escaliers respectés sur le niveau `floor`. */
const ends = (stack: DungeonStack, gen: StackResult, floor: number): StairEnd[] => stairEnds(stack, gen.stairways, floor);

const STACKS: [string, Partial<GenerationParams>, ThemeId | 'none'][] = [
  ['castle', { symmetric: true }, 'castle'],
  ['wizard', { roomShapes: 'varied', roundRooms: 3 }, 'wizard'],
  ['dwarf', {}, 'dwarf'],
  ['mine', { roomShapes: 'mixed' }, 'mine'],
  ['temple', { symmetric: true, roomShapes: 'varied', footprint: 't' }, 'temple'],
  ['goblin', { roomShapes: 'caves' }, 'goblin'],
];

describe('sans escalier', () => {
  test('le rendu est identique à celui d\'un niveau seul (liste vide comprise)', () => {
    const params = normalizeParams({ seed: 'st-reg', roomCount: 14, roomShapes: 'varied' });
    const level = generate(params).levels[0]!;
    for (const style of STYLE_IDS) {
      const o = normalizeRender({ style, theme: 'castle', state: 'ruined' });
      const plain = renderLevel(level, params.seed, o, { interactive: true });
      expect(renderLevel(level, params.seed, o, { interactive: true, stairs: [] })).toBe(plain);
      expect(plain).not.toContain('stairway');
    }
  });
});

describe('symboles', () => {
  const level = levelOf([{ x: 0, y: 0, w: 12, h: 10 }], [], []);
  const zone: Rect = { x: 4, y: 3, w: 3, h: 3 };
  const draw = (kind: (typeof KINDS)[number], end: 'top' | 'bottom', o: Partial<RenderOptions> = {}, interactive = false) =>
    renderLevel(level, 's', normalizeRender(o), { interactive, stairs: [{ at: [zone], label: 'A', kind, end, target: end === 'top' ? -1 : 1 }] });

  test('chaque forme et chaque extrémité, dans les 4 dessins', () => {
    for (const style of STYLE_IDS) {
      for (const kind of KINDS) {
        const top = draw(kind, 'top', { style }), bottom = draw(kind, 'bottom', { style });
        expect(top).toContain(`<g class="stairway" data-kind="${kind}" data-end="top"`);
        expect(bottom).toContain(`<g class="stairway" data-kind="${kind}" data-end="bottom"`);
        expect(top).toContain('data-label="A▼"');
        expect(bottom).toContain('data-label="A▲"');
        const body = (svg: string) => svg.slice(svg.indexOf('<g class="stairways">'), svg.indexOf('<path class="walls"'));
        expect(body(top)).not.toBe(body(bottom));
      }
    }
  });

  test('aperçu : zone cliquable, niveau d\'arrivée et info-bulle', () => {
    const svg = draw('stairs', 'top', {}, true);
    expect(svg).toContain('<g class="stair-zone" data-stair="A" data-target-floor="-1"><title>vers Sous-sol 1</title>');
    expect(draw('ladder', 'bottom', {}, true)).toContain('data-target-floor="1"><title>vers Étage 1</title>');
    expect(draw('stairs', 'top')).not.toContain('stair-zone');
  });

  test('ordre : décor, escaliers, murs, numéros, étiquettes', () => {
    const svg = draw('ramp', 'top', { theme: 'mine' });
    const at = (s: string) => svg.indexOf(s);
    expect(at('class="stairways"')).toBeLessThan(at('class="walls"'));
    expect(at('class="label"')).toBeLessThan(at('class="stair-label"'));
  });
});

describe('numéros déplacés', () => {
  const end = (at: Rect): StairEnd => ({ at: [at], label: 'A', kind: 'stairs', end: 'top', target: -1 });

  test('hors de la zone et de son anneau d\'une case quand la salle le permet', () => {
    const level = levelOf([{ x: 0, y: 0, w: 7, h: 3 }], [], []);
    const zone = { x: 2, y: 0, w: 3, h: 3 };
    expect(rectsOverlap(zone, labelRect(level.rooms[0]!))).toBe(true);
    const r = stairLayout(level, [end(zone)]).roomLabels.get(0)!;
    expect(rectsOverlap({ x: 1, y: -1, w: 5, h: 5 }, r)).toBe(false);
  });

  test('hors de la zone, dans l\'anneau, faute de mieux', () => {
    const level = levelOf([{ x: 0, y: 0, w: 4, h: 3 }], [], []);
    const zone = { x: 0, y: 0, w: 3, h: 3 };
    const r = stairLayout(level, [end(zone)]).roomLabels.get(0)!;
    expect(rectsOverlap(zone, r)).toBe(false);
    expect(r.x).toBeGreaterThanOrEqual(3);
  });

  test('salle entièrement couverte : la place qui recouvre le moins la zone, jamais rien', () => {
    const level = levelOf([{ x: 0, y: 0, w: 3, h: 4 }], [], []);
    const zone = { x: 0, y: 1, w: 3, h: 3 };
    const layout = stairLayout(level, [end(zone)]);
    const r = layout.roomLabels.get(0)!;
    // la rangée du haut, hors de la zone, plutôt que le centre de la salle sous le symbole
    expect(rectsOverlap(zone, r)).toBe(false);
    const full = levelOf([{ x: 0, y: 0, w: 3, h: 3 }], [], []);
    expect(stairLayout(full, [end({ x: 0, y: 0, w: 3, h: 3 })]).roomLabels.has(0)).toBe(true);
  });
});

describe('piles', () => {
  const piles = STACKS.map(([name, p, theme]) => {
    const stack = three(`st-${name}`, p, theme);
    return { name, stack, gen: generateStack(stack), theme };
  });

  test('chaque niveau dessine ses escaliers et leurs étiquettes, jamais sur un numéro', () => {
    const sweep = [...piles, ...[1, 2, 3].flatMap((k) => STACKS.map(([name, p, theme]) => {
      const stack = three(`st-${name}-${k}`, { ...p, roomCount: 8 + 4 * k }, theme);
      return { stack, gen: generateStack(stack) };
    }))];
    for (const { stack, gen } of sweep) {
      for (const [floor, d] of gen.levels) {
        const level = d.levels[0]!;
        const st = ends(stack, gen, floor);
        const layout = stairLayout(level, st);
        const numbers = level.rooms.map((r) => layout.roomLabels.get(r.id) ?? labelRect(r));
        for (const l of layout.labels) {
          expect(numbers.some((n) => rectsOverlap(n, l.rect))).toBe(false);
          expect(layout.labels.some((o) => o !== l && rectsOverlap(o.rect, l.rect))).toBe(false);
        }
        // un numéro déplacé ne touche aucune zone
        for (const [, r] of layout.roomLabels) expect(st.some((e) => e.at.some((z) => rectsOverlap(z, r)))).toBe(false);
        // un numéro que recouvrait une zone est toujours déplacé
        for (const room of level.rooms) {
          if (!room.stairs && st.some((e) => e.at.some((z) => rectsOverlap(z, labelRect(room))))) expect(layout.roomLabels.has(room.id)).toBe(true);
        }
        const svg = renderLevel(level, 's', normalizeRender({}), { stairs: st });
        expect((svg.match(/class="stair-label"/g) ?? []).length).toBe(st.reduce((n, e) => n + e.at.length, 0));
      }
    }
  });

  test('une étiquette ne se pose jamais sur une porte (cage à une porte comprise)', () => {
    let cages = 0;
    for (const k of [0, 1, 2, 3, 4, 5]) {
      for (const [name, p, theme] of STACKS) {
        const stack = three(`door-${name}-${k}`, { ...p, roomCount: 8 + 2 * k }, theme);
        const gen = generateStack(stack);
        for (const [floor, d] of gen.levels) {
          const level = d.levels[0]!;
          const layout = stairLayout(level, ends(stack, gen, floor));
          cages += layout.cages.size;
          const doors = level.doors.map((x) => {
            const span = x.passage?.width ?? 1;
            return x.orientation === 'h' ? { x: x.at.x, y: x.at.y, w: span, h: 1 } : { x: x.at.x, y: x.at.y, w: 1, h: span };
          });
          for (const l of layout.labels) expect(doors.some((r) => rectsOverlap(r, l.rect)), `${name}-${k} ${floor} ${l.end.label}`).toBe(false);
        }
      }
    }
    expect(cages).toBeGreaterThan(0);
  });

  test('le décor laisse libres les zones et leurs abords, dans tous les états', () => {
    for (const { stack, gen, theme } of piles) {
      for (const [floor, d] of gen.levels) {
        const level = d.levels[0]!;
        const layout = stairLayout(level, ends(stack, gen, floor));
        const near = new Set(layout.symbols.flatMap((g) => rectCells({ x: g.zone.x - 1, y: g.zone.y - 1, w: 5, h: 5 }).map(pointKey)));
        for (const state of STATE_IDS) {
          const deco = decorLayout(level, normalizeRender({ theme, state }), 's', {
            pillars: [], functionOverrides: new Map(), geom: buildGeometry(level), stairs: layout.decor,
          });
          for (const p of deco.props) {
            for (const c of rectCells(p)) expect(near.has(pointKey(c)), `${theme} ${state} ${p.prop}`).toBe(false);
          }
          for (const r of deco.rails) for (const c of r.cells) expect(near.has(pointKey(c))).toBe(false);
          for (const m of deco.marks) expect(layout.decor.zones.has(pointKey(m.at))).toBe(false);
        }
      }
    }
  });

  test('cage d\'escalier d\'un bâtiment : dessinée comme escalier entre niveaux, pas comme cage ordinaire', () => {
    const { stack, gen } = piles[0]!;
    let cages = 0;
    for (const [floor, d] of gen.levels) {
      const level = d.levels[0]!;
      const layout = stairLayout(level, ends(stack, gen, floor));
      const svg = renderLevel(level, 's', normalizeRender({}), { stairs: ends(stack, gen, floor) });
      for (const id of layout.cages) {
        cages++;
        expect(svg).not.toContain(`<g class="stairs" data-room="${id}"`);
      }
    }
    expect(cages).toBeGreaterThan(0);
  });

  test('tour de sorcier : le niveau du milieu porte A▲ et B▼ sur un seul colimaçon', () => {
    const { stack, gen } = piles[1]!;
    const st = ends(stack, gen, 0);
    expect(st.map((e) => `${e.label}${e.end}`).sort()).toEqual(['Abottom', 'Btop']);
    const svg = renderLevel(gen.levels.get(0)!.levels[0]!, 's', normalizeRender({ theme: 'wizard' }), { stairs: st, interactive: true });
    expect((svg.match(/class="stairway"/g) ?? []).length).toBe(1);
    expect(svg).toContain('data-kind="spiral" data-end="both"');
    expect(svg).toContain('data-label="A▲"');
    expect(svg).toContain('data-label="B▼"');
    expect(svg).toContain('data-stair="A" data-target-floor="1"');
    expect(svg).toContain('data-stair="B" data-target-floor="-1"');
  });

  test('tour de sorcier : la pièce ronde d\'un colimaçon le dessine, sans cage ordinaire, numéro hors du symbole', () => {
    const { stack, gen } = piles[1]!;
    for (const floor of [1, -1]) {
      const level = gen.levels.get(floor)!.levels[0]!;
      const st = ends(stack, gen, floor);
      const room = level.rooms.find((r) => r.stairs && r.shape.kind === 'round')!;
      expect(room).toBeDefined();
      const layout = stairLayout(level, st);
      expect([...layout.cages]).toEqual([room.id]);
      const zone = st[0]!.at[0]!;
      const label = layout.roomLabels.get(room.id) ?? labelRect(room);
      expect(rectsOverlap(label, zone)).toBe(false);
      const svg = renderLevel(level, 's', normalizeRender({ theme: 'wizard' }), { stairs: st });
      expect(svg).toContain('data-kind="spiral"');
      expect(svg).not.toContain(`<g class="stairs" data-room="${room.id}"`);
    }
  });
});

describe('fonctions préférées près de l\'escalier descendant', () => {
  test('la salle reçoit une fonction préférée libre ; sans escalier, rien ne change', () => {
    for (const theme of ['castle', 'temple', 'dwarf', 'crypt', 'mine'] as const) {
      const th = getTheme(theme);
      for (let i = 0; i < 6; i++) {
        const params = normalizeParams({ seed: `pref-${theme}-${i}`, roomCount: 10 + i, roomShapes: 'varied' });
        const level = generate(params).levels[0]!;
        const base = assignFunctions(level, th, params.seed);
        expect(assignFunctions(level, th, params.seed, undefined, [])).toEqual(base);
        for (const room of level.rooms) {
          const got = assignFunctions(level, th, params.seed, undefined, [room.id]);
          expect(th.stairFunctions).toContain(got.get(room.id));
          if (th.stairFunctions!.includes(base.get(room.id)!)) expect(got).toEqual(base);
          expect(got.size).toBe(base.size);
          // seuls la salle d'escalier et, au plus, la salle qui lui cède sa fonction changent (échange)
          const changed = [...base.keys()].filter((id) => got.get(id) !== base.get(id));
          expect(changed.length).toBeLessThanOrEqual(2);
          for (const id of changed.filter((x) => x !== room.id)) {
            expect(got.get(id)).toBe(base.get(room.id));
            expect(base.get(id)).toBe(got.get(room.id));
          }
        }
      }
    }
  });

  test('sans préférence du lieu, l\'attribution ne change pas', () => {
    const params = normalizeParams({ seed: 'pref-none', roomCount: 12 });
    const level = generate(params).levels[0]!;
    const th = getTheme('goblin');
    expect(th.stairFunctions).toBeUndefined();
    expect(assignFunctions(level, th, params.seed, undefined, [1, 2])).toEqual(assignFunctions(level, th, params.seed));
  });

  test('dans une pile : la salle de l\'extrémité haute d\'un escalier descendant', () => {
    let checked = 0;
    for (const [name, p, theme] of STACKS) {
      const th = theme === 'none' ? null : getTheme(theme);
      if (!th?.stairFunctions) continue;
      const stack = three(`pref-${name}`, p, theme);
      const gen = generateStack(stack);
      for (const [floor, d] of gen.levels) {
        const level = d.levels[0]!;
        const layout = stairLayout(level, ends(stack, gen, floor));
        const fns = assignFunctions(level, th, 's', undefined, layout.decor.downRooms);
        for (const id of layout.decor.downRooms) {
          expect(th.stairFunctions).toContain(fns.get(id));
          checked++;
        }
        // la salle contient la zone haute (hors cage)
        for (const e of ends(stack, gen, floor).filter((x) => x.end === 'top')) {
          for (const z of e.at) {
            const room = level.rooms.find((r) => shapeCells(r.shape).some((c) => c.x === z.x + 1 && c.y === z.y + 1));
            if (room && !room.stairs && !room.gallery && !room.court) expect(layout.decor.downRooms).toContain(room.id);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('partage de zone : seuls deux colimaçons (revue Codex)', () => {
  const level = levelOf([{ x: 0, y: 0, w: 12, h: 10 }], [], []);
  const zone: Rect = { x: 4, y: 3, w: 3, h: 3 };
  const end = (kind: (typeof KINDS)[number], e: 'top' | 'bottom', label: string): StairEnd => ({ at: [zone], label, kind, end: e, target: e === 'top' ? -1 : 1 });

  test('deux colimaçons sur une zone : un seul symbole ; formes différentes : un symbole chacun', () => {
    expect(stairLayout(level, [end('spiral', 'bottom', 'A'), end('spiral', 'top', 'B')]).symbols).toHaveLength(1);
    for (const kind of KINDS.filter((k) => k !== 'spiral')) {
      const symbols = stairLayout(level, [end(kind, 'bottom', 'A'), end('spiral', 'top', 'B')]).symbols;
      expect(symbols.map((g) => `${g.kind}:${g.draw.end}`).sort()).toEqual([`${kind}:bottom`, 'spiral:top'].sort());
      expect(stairLayout(level, [end(kind, 'bottom', 'A'), end(kind, 'top', 'B')]).symbols).toHaveLength(2);
    }
  });

  test('tour dont le rez-de-chaussée devient symétrique : le colimaçon commun reste un seul symbole (marque `spiral`)', () => {
    for (let i = 0; i < 20; i++) {
      const seedFor = (f: number) => `w${i}-${f}`;
      let stack = stackFromQuery(`seed=w${i}&th=wizard&shapes=varied&round=3`).stack;
      stack = addLevel(addLevel(stack, 'up', seedFor), 'down', seedFor);
      const g = stack.levels.find((l) => l.floor === 0)!;
      stack = updateLevel(stack, 0, { ...g.params, symmetric: true }, g.ambiance);
      expect(stack.stairways.every((st) => st.spiral === true)).toBe(true);
      const gen = generateStack(stack);
      const st = ends(stack, gen, 0);
      expect(st.map((e) => e.kind).sort(), `w${i}`).toEqual(['spiral', 'stairs']);
      const layout = stairLayout(gen.levels.get(0)!.levels[0]!, st);
      expect(layout.symbols.map((s) => `${s.kind}|${s.draw.end}`), `w${i}`).toEqual(['spiral|both']);
      const svg = renderLevel(gen.levels.get(0)!.levels[0]!, 's', normalizeRender({ theme: 'wizard' }), { stairs: st });
      expect((svg.match(/class="stairway"/g) ?? []).length).toBe(1);
      expect(svg).toContain('data-label="A▲"');
      expect(svg).toContain('data-label="B▼"');
    }
  });

  test('marque `spiral` des deux escaliers : fusion en colimaçon, quelle que soit la forme dessinée', () => {
    const flagged = (kind: (typeof KINDS)[number], e: 'top' | 'bottom', label: string): StairEnd => ({ ...end(kind, e, label), spiral: true });
    const one = stairLayout(level, [flagged('spiral', 'bottom', 'A'), flagged('stairs', 'top', 'B')]).symbols;
    expect(one.map((g) => `${g.kind}|${g.draw.end}`)).toEqual(['spiral|both']);
    const two = stairLayout(level, [flagged('stairs', 'bottom', 'A'), end('stairs', 'top', 'B')]).symbols;
    expect(two).toHaveLength(2);
  });

  test('séquence de la revue : au rez-de-chaussée, deux zones distinctes dessinées chacune', () => {
    const seedFor = (f: number) => `review-${f}`;
    let stack = stackFromQuery('seed=review&shapes=varied&round=3').stack;
    stack = addLevel(stack, 'down', seedFor);
    const g = stack.levels.find((l) => l.floor === 0)!;
    stack = updateLevel(stack, 0, g.params, { ...g.ambiance, theme: 'wizard' });
    stack = addLevel(stack, 'up', seedFor);
    const gen = generateStack(stack);
    const st = ends(stack, gen, 0);
    expect(st).toHaveLength(2);
    const layout = stairLayout(gen.levels.get(0)!.levels[0]!, st);
    expect(layout.symbols).toHaveLength(2);
    expect(rectsOverlap(layout.symbols[0]!.zone, layout.symbols[1]!.zone)).toBe(false);
    expect(layout.symbols.map((s) => s.ends.length)).toEqual([1, 1]);
  });
});
