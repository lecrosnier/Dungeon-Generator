import { describe, expect, test } from 'vitest';
import { pointKey, rectCells, type Point } from '../src/core/geometry';
import type { GenerationParams, Level } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { hashString, Rng } from '../src/core/rng';
import { generate } from '../src/gen/generate';
import { buildGeometry } from '../src/render/geometry';
import { DEFAULT_RENDER, ENVIRONMENTS, normalizeRender, renderFromQuery, renderToQuery, STYLE_IDS, type Environment } from '../src/render/options';
import { EXTERIOR_MARGIN, exteriorLayout, hasExterior } from '../src/render/parts/exterior';
import { renderLevel } from '../src/render/svg';

const fp = (s: string): string => hashString(s).map((n) => n.toString(16).padStart(8, '0')).join('');
const symLevel = (seed: string, extra: Partial<GenerationParams> = {}): Level =>
  generate(normalizeParams({ seed, symmetric: true, roomCount: 18, roomShapes: 'varied', ...extra })).levels[0]!;
const N8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

describe('environnement : options et lien (spec §6 bis)', () => {
  test('défaut souterrain, omis du lien ; env=herbe|dallage|terre ; valeur inconnue ⇒ souterrain', () => {
    expect(ENVIRONMENTS).toEqual(['underground', 'grass', 'paving', 'dirt']);
    expect(DEFAULT_RENDER.environment).toBe('underground');
    expect(renderToQuery(DEFAULT_RENDER)).not.toContain('env=');
    const keys: Record<Environment, string | null> = { underground: null, grass: 'herbe', paving: 'dallage', dirt: 'terre' };
    for (const environment of ENVIRONMENTS) {
      const o = normalizeRender({ environment, theme: 'castle' });
      const q = renderToQuery(o);
      const key = keys[environment];
      if (key) expect(q).toContain(`env=${key}`);
      else expect(q).not.toContain('env=');
      expect(renderFromQuery(q)).toEqual(o);
    }
    expect(renderFromQuery('env=lave').environment).toBe('underground');
    expect(renderFromQuery('env=grass').environment).toBe('underground');
  });
});

// Gel du rendu souterrain des plans symétriques (calculé à a716620, avant l'option Environnement).
test('souterrain : rendu inchangé (empreintes figées à a716620)', () => {
  const out: string[] = [];
  for (const [seed, footprint, theme] of [['env-gel-u', 'u', 'castle'], ['env-gel-croix', 'cross', 'none']] as const) {
    const lv = generate(normalizeParams({ seed, symmetric: true, footprint, roomCount: 18, roomShapes: 'varied' })).levels[0]!;
    for (const style of STYLE_IDS) {
      const svg = renderLevel(lv, seed, normalizeRender({ style, theme, environment: 'underground' }), { interactive: true });
      out.push(`${seed}/${style} ${fp(svg)}`);
    }
  }
  expect(out).toEqual([
    'env-gel-u/ink-woven bb2049d3d2c483db23fbc30fa4b8b006',
    'env-gel-u/ink-chaotic 13c3b149b1bdbfd40f4471e2936f3b6d',
    'env-gel-u/plain 54a2f2c5ec6325dd439c743ed9c85214',
    'env-gel-u/blueprint 3d1a489ed2a6b76c2c748167f3482f07',
    'env-gel-croix/ink-woven e27749e3b363674fd0770e6eb0aa0773',
    'env-gel-croix/ink-chaotic ab3c9d29d83e32eb9c83c67524fd4cdd',
    'env-gel-croix/plain 6baa8a87150274a1d8a8d4ff8431c073',
    'env-gel-croix/blueprint aaf4a28aab1e0d851861e72ba32ee998',
  ]);
});

test('plan non symétrique : l\'environnement est ignoré (rendu identique au souterrain)', () => {
  for (const seed of ['env-a', 'env-b']) {
    const lv = generate(normalizeParams({ seed, roomCount: 12, roomShapes: 'varied' })).levels[0]!;
    for (const style of STYLE_IDS) {
      const under = renderLevel(lv, seed, normalizeRender({ style, theme: 'castle' }));
      for (const environment of ['grass', 'paving', 'dirt'] as const) {
        expect(hasExterior(lv, normalizeRender({ environment }))).toBe(false);
        expect(renderLevel(lv, seed, normalizeRender({ style, theme: 'castle', environment }))).toBe(under);
      }
    }
  }
});

describe('sol extérieur', () => {
  const plans = [
    { seed: 'ext-u', level: symLevel('ext-u', { footprint: 'u', roomCount: 22, roomShapes: 'rect' }) },
    { seed: 'ext-croix', level: symLevel('ext-croix', { footprint: 'cross' }) },
    { seed: 'ext-t', level: symLevel('ext-t', { footprint: 't', entrance: 'edge-e' }) },
    { seed: 'ext-rect', level: symLevel('ext-rect', { footprint: 'rect', roomCount: 10 }) },
  ];

  /** Distance de Tchebychev aux cases bâties (sol, carré des salles, massifs), calculée sans le code testé. */
  function builtDistance(level: Level): (p: Point) => number {
    const built: Point[] = [...buildGeometry(level).floorCells, ...level.rooms.flatMap((r) => rectCells(r.shape.rect))];
    for (const f of level.features ?? []) if (f.kind === 'solid') built.push(...rectCells(f.rect));
    return (p) => Math.min(...built.map((b) => Math.max(Math.abs(b.x - p.x), Math.abs(b.y - p.y))));
  }

  test('le sol extérieur n\'est jamais dans le bâtiment ; l\'anneau de maçonnerie reste ; cour du U au sol extérieur', () => {
    for (const { seed, level } of plans) {
      const geom = buildGeometry(level, undefined, EXTERIOR_MARGIN);
      const d = builtDistance(level);
      for (const environment of ['grass', 'paving', 'dirt'] as const) {
        const lay = exteriorLayout(level, geom, environment, new Rng(seed));
        const cells = new Set(lay.cells.map(pointKey));
        // devant la porte d'entrée : une case de sol extérieur, sinon tout est à 2 cases au moins du bâti
        const door = level.doors.find((x) => x.outside)!;
        for (const c of lay.cells) {
          if (d(c) < 2) expect(Math.abs(c.x - door.at.x) + Math.abs(c.y - door.at.y), `${seed} ${environment} ${pointKey(c)}`).toBe(1);
          expect(geom.isFloor(c.x, c.y)).toBe(false);
        }
        // l'anneau d'une case autour du bâtiment n'est jamais du sol extérieur (sauf devant la porte)
        const fr = geom.frame;
        let ring = 0;
        for (let y = fr.y; y < fr.y + fr.h; y++) {
          for (let x = fr.x; x < fr.x + fr.w; x++) {
            if (d({ x, y }) !== 1) continue;
            ring++;
            if (cells.has(`${x},${y}`)) expect(Math.abs(x - door.at.x) + Math.abs(y - door.at.y)).toBe(1);
          }
        }
        expect(ring).toBeGreaterThan(0);
        // tout le reste du cadre relié au bord est extérieur : en particulier la cour du U
        for (const f of level.features ?? []) {
          if (f.kind !== 'void') continue;
          const touchesEdge = rectCells(f.rect).some((c) => c.x === level.bounds.x || c.y === level.bounds.y || c.x === level.bounds.x + level.bounds.w - 1 || c.y === level.bounds.y + level.bounds.h - 1);
          for (const c of rectCells(f.rect)) {
            // cour (ouverte sur l'extérieur) : sol extérieur ; vide sans explication (fermé) : roche
            if (touchesEdge && d(c) >= 2) expect(cells.has(pointKey(c)), `${seed} cour ${pointKey(c)}`).toBe(true);
            if (!touchesEdge) expect(cells.has(pointKey(c)), `${seed} vide ${pointKey(c)}`).toBe(false);
          }
        }
        // cadre élargi : la bordure du cadre est extérieure
        expect(cells.has(`${fr.x},${fr.y}`)).toBe(true);
        expect(fr.x).toBe(Math.min(...geom.floorCells.map((c) => c.x)) - EXTERIOR_MARGIN);
      }
    }
  });

  test('dallage : parvis de 3 cases, puis herbe ; herbe et dallage : arbres à 2 cases au moins du mur, environ 1 pour 40 cases ; terre : sans arbres', () => {
    let trees = 0, grass = 0;
    for (const { seed, level } of plans) {
      const geom = buildGeometry(level, undefined, EXTERIOR_MARGIN);
      const d = builtDistance(level);
      for (const environment of ['grass', 'paving', 'dirt'] as const) {
        const lay = exteriorLayout(level, geom, environment, new Rng(seed));
        const cells = new Set(lay.cells.map(pointKey));
        const paving = new Set(lay.paving.map(pointKey));
        if (environment === 'paving') {
          // parvis : exactement les cases extérieures à 3 cases au plus de l'anneau (distance au bâti 2 à 4)
          for (const c of lay.cells) expect(paving.has(pointKey(c)), `${seed} ${pointKey(c)}`).toBe(d(c) <= 4);
          expect(lay.paving.length).toBeGreaterThan(0);
        } else expect(lay.paving).toEqual([]);
        if (environment === 'dirt') expect(lay.trees).toEqual([]);
        for (const t of lay.trees) {
          // sur l'herbe, à 2 cases au moins de tout mur ou case bâtie : ses 8 voisines sont extérieures
          expect(cells.has(pointKey(t))).toBe(true);
          expect(paving.has(pointKey(t))).toBe(false);
          for (const [dx, dy] of N8) expect(cells.has(`${t.x + dx},${t.y + dy}`), `${seed} arbre ${pointKey(t)}`).toBe(true);
          expect(d(t)).toBeGreaterThanOrEqual(3);
        }
        if (environment === 'grass') {
          trees += lay.trees.length;
          grass += lay.cells.length;
        }
      }
    }
    expect(trees).toBeGreaterThanOrEqual(Math.round((grass / 40) * 0.6));
    expect(trees).toBeLessThanOrEqual(Math.round((grass / 40) * 1.2));
  });

  test.each(STYLE_IDS)('%s : sol dessiné avant le sol du bâtiment, 2 décimales au plus, Plan bleu en trait clair', (style) => {
    const { seed, level } = plans[0]!;
    for (const environment of ['grass', 'paving', 'dirt'] as const) {
      const svg = renderLevel(level, seed, normalizeRender({ style, environment }));
      const m = new RegExp(`<g class="exterior ${environment}">.*?</g>\\n`, 's').exec(svg);
      expect(m, `${style} ${environment}`).not.toBeNull();
      expect(m![0]).not.toMatch(/\d\.\d{3,}/);
      expect(svg.indexOf('class="exterior')).toBeLessThan(svg.indexOf('class="floor"'));
      if (style === 'blueprint') {
        expect(m![0]).toContain('stroke="#9db9e0"');
        expect(m![0]).not.toContain('fill="#ffffff"');
      }
      if (environment !== 'dirt') expect(svg.includes('class="tree"')).toBe(true);
      // le cadre élargi
      const fr = buildGeometry(level, undefined, EXTERIOR_MARGIN).frame;
      expect(svg).toContain(`viewBox="${fr.x} ${fr.y} ${fr.w} ${fr.h}"`);
    }
  });

  test('tirages sur fork(\'render\').fork(\'exterior\') : le sol extérieur ne change rien d\'autre que lui-même', () => {
    const { seed, level } = plans[1]!;
    const a = renderLevel(level, seed, normalizeRender({ style: 'plain', environment: 'grass' }));
    const b = renderLevel(level, seed, normalizeRender({ style: 'plain', environment: 'dirt' }));
    const strip = (s: string) => s.replace(/<g class="exterior [^"]*">.*?<\/g>\n/s, '');
    expect(strip(a)).toBe(strip(b));
    expect(a).not.toBe(b);
    // déterminisme
    expect(renderLevel(level, seed, normalizeRender({ style: 'ink-woven', environment: 'paving' })))
      .toBe(renderLevel(level, seed, normalizeRender({ style: 'ink-woven', environment: 'paving' })));
  });

  test('page de salle masquée : pas de sol extérieur', () => {
    const { seed, level } = plans[0]!;
    const room = level.rooms.find((r) => !r.gallery)!;
    const filter = new Set(rectCells(room.shape.rect).map(pointKey));
    const svg = renderLevel(level, seed, normalizeRender({ environment: 'grass' }), { floorFilter: filter });
    expect(svg).not.toContain('class="exterior');
  });
});
