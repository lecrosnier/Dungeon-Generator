import { expect, test } from 'vitest';
import { pointKey } from '../src/core/geometry';
import type { CarvedShapeKind, RoomShape } from '../src/core/model';
import { Rng } from '../src/core/rng';
import { caveShape, makeShape, octagonCut, shapeBounds, shapeCells, shapeDoorSlots, shapeLabelCell, shapeOutline, translateShape } from '../src/core/shapes';

test('rect : cases, emplacements hors coins, cartouche au centre', () => {
  const s = { kind: 'rect', rect: { x: 2, y: 3, w: 4, h: 3 } } as const;
  expect(shapeCells(s)).toHaveLength(12);
  expect(shapeDoorSlots(s)).toHaveLength(2 * 4 + 2 * 3);
  expect(shapeDoorSlots(s).every((d) => !shapeCells(s).some((c) => c.x === d.at.x && c.y === d.at.y))).toBe(true);
  expect(shapeLabelCell(s)).toEqual({ x: 4, y: 4 });
  expect(shapeOutline(s)).toEqual({ kind: 'poly', points: [[2, 3], [6, 3], [6, 6], [2, 6]] });
});

test('rect : cases triées (y puis x), englobant = rectangle', () => {
  const s = { kind: 'rect', rect: { x: 2, y: 3, w: 2, h: 2 } } as const;
  expect(shapeCells(s)).toEqual([{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }]);
  expect(shapeBounds(s)).toEqual({ x: 2, y: 3, w: 2, h: 2 });
});

test('rect : emplacements dans l’ordre n, e, s, w puis position, cases de mur adjacentes', () => {
  const s = { kind: 'rect', rect: { x: 2, y: 3, w: 2, h: 2 } } as const;
  expect(shapeDoorSlots(s)).toEqual([
    { at: { x: 2, y: 2 }, side: 'n' },
    { at: { x: 3, y: 2 }, side: 'n' },
    { at: { x: 4, y: 3 }, side: 'e' },
    { at: { x: 4, y: 4 }, side: 'e' },
    { at: { x: 2, y: 5 }, side: 's' },
    { at: { x: 3, y: 5 }, side: 's' },
    { at: { x: 1, y: 3 }, side: 'w' },
    { at: { x: 1, y: 4 }, side: 'w' },
  ]);
});

test('rect : cartouche sur la case du centre (côtés pairs et impairs)', () => {
  expect(shapeLabelCell({ kind: 'rect', rect: { x: 0, y: 0, w: 3, h: 3 } })).toEqual({ x: 1, y: 1 });
  expect(shapeLabelCell({ kind: 'rect', rect: { x: 10, y: 5, w: 8, h: 5 } })).toEqual({ x: 14, y: 7 });
});

const KINDS: CarvedShapeKind[] = ['rect', 'round', 'octagon', 'ell', 'cross'];
const keys = (s: RoomShape) => new Set(shapeCells(s).map(pointKey));

test.each([7, 9])('ronde %i : symétrique, 4 emplacements au milieu des côtés, cercle tangent', (d) => {
  const s = { kind: 'round', rect: { x: 0, y: 0, w: d, h: d } } as const;
  const m = (d - 1) / 2;
  expect(shapeDoorSlots(s).map((p) => pointKey(p.at))).toEqual([`${m},-1`, `${d},${m}`, `${m},${d}`, `-1,${m}`]);
  expect(shapeOutline(s)).toEqual({ kind: 'circle', cx: d / 2, cy: d / 2, r: d / 2 });
  const k = keys(s);
  for (const c of shapeCells(s)) {
    expect(k.has(pointKey({ x: d - 1 - c.x, y: c.y }))).toBe(true);
    expect(k.has(pointKey({ x: c.y, y: c.x }))).toBe(true);
    expect((c.x + 0.5 - d / 2) ** 2 + (c.y + 0.5 - d / 2) ** 2).toBeLessThanOrEqual((d / 2) ** 2);
  }
  expect(k.has(pointKey({ x: m, y: 0 }))).toBe(true);
  expect(k.has('0,0')).toBe(false);
  // réciproque : toute case dont le centre est dans le cercle est de la salle
  for (let j = 0; j < d; j++) for (let i = 0; i < d; i++) {
    const inside = (i + 0.5 - d / 2) ** 2 + (j + 0.5 - d / 2) ** 2 <= (d / 2) ** 2;
    expect(k.has(pointKey({ x: i, y: j }))).toBe(inside);
  }
  // 4-connexe
  const cells = shapeCells(s);
  const seen = new Set([pointKey(cells[0]!)]);
  const stack = [cells[0]!];
  while (stack.length) {
    const c = stack.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const q = { x: c.x + dx, y: c.y + dy };
      if (k.has(pointKey(q)) && !seen.has(pointKey(q))) { seen.add(pointKey(q)); stack.push(q); }
    }
  }
  expect(seen.size).toBe(cells.length);
});

test('octogone : coupe exacte par taille (5→1, 6→1, 7→1, 8→1, 9→2)', () => {
  expect([5, 6, 7, 8, 9].map(octagonCut)).toEqual([1, 1, 1, 1, 2]);
  for (const n of [5, 6, 7, 8, 9]) {
    const o = makeShape('octagon', new Rng(`o${n}`), n);
    expect(o.kind === 'octagon' && o.cut).toBe(octagonCut(o.rect.w));
  }
});

test('octogone 7 : coupe 1, pas d\'emplacement contre une case à demi coupée', () => {
  const s = { kind: 'octagon', rect: { x: 0, y: 0, w: 7, h: 7 }, cut: 1 } as const;
  expect(shapeCells(s)).toHaveLength(49 - 4);
  expect(keys(s).has('0,0')).toBe(false);
  expect(keys(s).has('1,0')).toBe(true);
  expect(shapeDoorSlots(s).filter((d) => d.side === 'n').map((d) => d.at.x)).toEqual([2, 3, 4]);
  expect(shapeOutline(s)).toEqual({ kind: 'poly', points: [[2, 0], [5, 0], [7, 2], [7, 5], [5, 7], [2, 7], [0, 5], [0, 2]] });
});

test('octogone 5 et 9 : emplacements exacts, au moins un par côté', () => {
  const o5 = { kind: 'octagon', rect: { x: 0, y: 0, w: 5, h: 5 }, cut: 1 } as const;
  expect(shapeDoorSlots(o5).map((d) => `${d.side}${d.at.x},${d.at.y}`)).toEqual(['n2,-1', 'e5,2', 's2,5', 'w-1,2']);
  const o9 = { kind: 'octagon', rect: { x: 0, y: 0, w: 9, h: 9 }, cut: 2 } as const;
  expect(shapeDoorSlots(o9).map((d) => `${d.side}${d.at.x},${d.at.y}`)).toEqual([
    'n3,-1', 'n4,-1', 'n5,-1', 'e9,3', 'e9,4', 'e9,5', 's3,9', 's4,9', 's5,9', 'w-1,3', 'w-1,4', 'w-1,5',
  ]);
});

test('L et croix : bras ≥ 2 / ≥ 3, cases connexes, cartouche dans la forme', () => {
  const rng = new Rng('lx');
  for (let n = 0; n < 100; n++) {
    for (const kind of ['ell', 'cross'] as const) {
      const s: RoomShape = makeShape(kind, rng, 9);
      const { w, h } = s.rect;
      if (s.kind === 'ell') {
        expect(w - s.notch.w).toBeGreaterThanOrEqual(2);
        expect(h - s.notch.h).toBeGreaterThanOrEqual(2);
      } else if (s.kind === 'cross') {
        expect(w - 2 * s.notch.w).toBeGreaterThanOrEqual(3);
        expect(h - 2 * s.notch.h).toBeGreaterThanOrEqual(3);
      }
      const cells = shapeCells(s);
      const k = keys(s);
      const seen = new Set([pointKey(cells[0]!)]);
      const stack = [cells[0]!];
      while (stack.length) {
        const c = stack.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const q = { x: c.x + dx, y: c.y + dy };
          if (k.has(pointKey(q)) && !seen.has(pointKey(q))) { seen.add(pointKey(q)); stack.push(q); }
        }
      }
      expect(seen.size).toBe(cells.length);
      expect(k.has(pointKey(shapeLabelCell(s)))).toBe(true);
      expect(shapeCells(s).length).toBeLessThan(w * h);
    }
  }
});

test('L : cartouche = case la plus proche du centre quand le centre est dans l\'encoche', () => {
  const s = { kind: 'ell', rect: { x: 0, y: 0, w: 5, h: 5 }, notch: { x: 2, y: 2, w: 3, h: 3 } } as const;
  expect(shapeLabelCell(s)).toEqual({ x: 2, y: 1 });
});

test('contours polygonaux : aire égale au nombre de cases (angles droits) ou cases moins demi-cases coupées (octogone)', () => {
  const rng = new Rng('area');
  for (let n = 0; n < 100; n++) {
    for (const kind of KINDS.filter((k) => k !== 'round')) {
      const s = makeShape(kind, rng, 9);
      const o = shapeOutline(s);
      if (o.kind !== 'poly') throw new Error('poly attendu');
      let a = 0;
      o.points.forEach((p, i) => { const q = o.points[(i + 1) % o.points.length]!; a += p[0] * q[1] - q[0] * p[1]; });
      if (s.kind === 'octagon') {
        const n = s.rect.w;
        // quatre triangles de (cut+1)²/2 retirés du carré ; arête droite d'au moins une case
        expect(a / 2).toBe(n * n - 2 * (s.cut + 1) ** 2);
        expect(n - 2 * (s.cut + 1)).toBeGreaterThanOrEqual(1);
        // aucune case retirée n'a son centre dans le contour
        const inside = (px: number, py: number): boolean => {
          let c = false;
          o.points.forEach((p, i) => {
            const q = o.points[(i + 1) % o.points.length]!;
            if ((p[1] > py) !== (q[1] > py) && px < ((q[0] - p[0]) * (py - p[1])) / (q[1] - p[1]) + p[0]) c = !c;
          });
          return c;
        };
        const room = keys(s);
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          if (!room.has(pointKey({ x: i, y: j }))) expect(inside(i + 0.5, j + 0.5)).toBe(false);
        }
      } else expect(a / 2).toBe(shapeCells(s).length);
    }
  }
});

test('toutes formes : emplacements hors forme, adjacents du côté indiqué, sans case de la forme à côté, ordre n,e,s,w', () => {
  const rng = new Rng('slots');
  const delta = { n: [0, 1], e: [-1, 0], s: [0, -1], w: [1, 0] } as const;
  const order = ['n', 'e', 's', 'w'];
  for (let n = 0; n < 200; n++) {
    for (const kind of KINDS) {
      const s = makeShape(kind, rng, 9);
      const k = keys(s);
      const slots = shapeDoorSlots(s);
      expect(slots.length).toBeGreaterThanOrEqual(4);
      let last = -1, lastPos = -Infinity;
      for (const d of slots) {
        expect(k.has(pointKey(d.at))).toBe(false);
        const [ix, iy] = delta[d.side];
        expect(k.has(pointKey({ x: d.at.x + ix, y: d.at.y + iy }))).toBe(true);
        // voisins latéraux le long du mur : jamais une case de la forme
        const [lx, ly] = d.side === 'n' || d.side === 's' ? [1, 0] : [0, 1];
        expect(k.has(pointKey({ x: d.at.x + lx, y: d.at.y + ly }))).toBe(false);
        expect(k.has(pointKey({ x: d.at.x - lx, y: d.at.y - ly }))).toBe(false);
        const oi = order.indexOf(d.side);
        const pos = d.side === 'n' || d.side === 's' ? d.at.x : d.at.y;
        expect(oi).toBeGreaterThanOrEqual(last);
        if (oi === last) expect(pos).toBeGreaterThan(lastPos);
        last = oi; lastPos = pos;
      }
      expect(k.has(pointKey(shapeLabelCell(s)))).toBe(true);
    }
  }
});

test('makeShape : salles rondes de diamètre 7 ou 9 uniquement, repli 7 si maxSize < 7', () => {
  const rng = new Rng('ronde');
  const seen = new Set<number>();
  for (let n = 0; n < 200; n++) {
    const r = makeShape('round', rng, 9);
    expect([7, 9]).toContain(r.rect.w);
    expect(r.rect.h).toBe(r.rect.w);
    seen.add(r.rect.w);
  }
  expect([...seen].sort()).toEqual([7, 9]);
  for (const max of [3, 5, 6]) expect(makeShape('round', rng, max).rect.w).toBe(7);
  expect(makeShape('round', rng, 8).rect.w).toBe(7);
});

test('makeShape : déterministe, tailles respectées, maxSize petit = repli', () => {
  for (const kind of KINDS) {
    expect(makeShape(kind, new Rng('d'), 9)).toEqual(makeShape(kind, new Rng('d'), 9));
  }
  const rng = new Rng('sz');
  for (let n = 0; n < 100; n++) {
    const r = makeShape('round', rng, 7);
    expect(r.rect.w).toBe(7);
    expect(r.rect.h).toBe(r.rect.w);
    const o = makeShape('octagon', rng, 9);
    expect(o.kind === 'octagon' && o.cut).toBe(octagonCut(o.rect.w));
    expect(makeShape('round', rng, 3).rect.w).toBe(7);
    expect(makeShape('ell', rng, 6).rect.w).toBeLessThanOrEqual(6);
  }
});

test('translateShape décale cases, emplacements et contour', () => {
  const rng = new Rng('tr');
  for (const kind of KINDS) {
    const s = makeShape(kind, rng, 9);
    const t = translateShape(s, 4, -3);
    expect(shapeCells(t)).toEqual(shapeCells(s).map((c) => ({ x: c.x + 4, y: c.y - 3 })));
    expect(shapeDoorSlots(t)).toEqual(shapeDoorSlots(s).map((d) => ({ ...d, at: { x: d.at.x + 4, y: d.at.y - 3 } })));
    expect(shapeLabelCell(t)).toEqual({ x: shapeLabelCell(s).x + 4, y: shapeLabelCell(s).y - 3 });
    const a = shapeOutline(s), b = shapeOutline(t);
    if (a.kind === 'poly' && b.kind === 'poly') expect(b.points).toEqual(a.points.map(([x, y]) => [x + 4, y - 3]));
    else if (a.kind === 'circle' && b.kind === 'circle') expect(b).toEqual({ ...a, cx: a.cx + 4, cy: a.cy - 3 });
    else throw new Error('contour de nature différente');
  }
});

const fmt = (s: RoomShape) => shapeDoorSlots(s).map((d) => `${d.side}${d.at.x},${d.at.y}`);

test('L 5x5 (encoche 2,2,3,3) : emplacements exacts, face aux encoches inclus, coin rentrant exclu', () => {
  const s = { kind: 'ell', rect: { x: 0, y: 0, w: 5, h: 5 }, notch: { x: 2, y: 2, w: 3, h: 3 } } as const;
  expect(fmt(s)).toEqual([
    'n0,-1', 'n1,-1', 'n2,-1', 'n3,-1', 'n4,-1',
    'e5,0', 'e5,1', 'e2,3', 'e2,4',
    's0,5', 's1,5', 's3,2', 's4,2',
    'w-1,0', 'w-1,1', 'w-1,2', 'w-1,3', 'w-1,4',
  ]);
});

test('croix 7x7 (encoches 2x2) : emplacements exacts, bouts de bras inclus, coins rentrants exclus', () => {
  const s = { kind: 'cross', rect: { x: 0, y: 0, w: 7, h: 7 }, notch: { w: 2, h: 2 } } as const;
  expect(fmt(s)).toEqual([
    'n0,1', 'n2,-1', 'n3,-1', 'n4,-1', 'n6,1',
    'e5,0', 'e7,2', 'e7,3', 'e7,4', 'e5,6',
    's0,5', 's2,7', 's3,7', 's4,7', 's6,5',
    'w1,0', 'w-1,2', 'w-1,3', 'w-1,4', 'w1,6',
  ]);
});

test('forme cave : cases, rect, cartouche au point le plus éloigné, translation', () => {
  // Grotte en « L épais » : bloc 5x5 en (10,20) plus un appendice 2x1 à droite de la première ligne.
  const cells = [];
  for (let y = 20; y < 25; y++) for (let x = 10; x < 15; x++) cells.push({ x, y });
  cells.push({ x: 16, y: 20 }, { x: 15, y: 20 });
  const s = caveShape([...cells].reverse());
  expect(s.kind).toBe('cave');
  expect(s.rect).toEqual({ x: 10, y: 20, w: 7, h: 5 });
  const sorted = shapeCells(s);
  expect(sorted).toHaveLength(27);
  expect(sorted.every((c, i) => i === 0 || sorted[i - 1]!.y < c.y || (sorted[i - 1]!.y === c.y && sorted[i - 1]!.x < c.x))).toBe(true);
  expect(shapeBounds(s)).toEqual(s.rect);
  expect(shapeDoorSlots(s)).toEqual([]);
  expect(shapeOutline(s)).toEqual({ kind: 'organic' });
  // Centre du bloc 5x5 : à 3 cases (Chebyshev) de la roche ; seule case à cette distance.
  expect(shapeLabelCell(s)).toEqual({ x: 12, y: 22 });
  const t = translateShape(s, 4, -3);
  expect(t.rect).toEqual({ x: 14, y: 17, w: 7, h: 5 });
  expect(shapeCells(t)).toEqual(sorted.map((c) => ({ x: c.x + 4, y: c.y - 3 })));
  expect(shapeLabelCell(t)).toEqual({ x: 16, y: 19 });
  expect(shapeCells(s)).toEqual(sorted); // l'original n'est pas modifié
});
test('forme cave : cartouche, égalité départagée par y puis x', () => {
  // Bloc 4x3 : cases à distance 2 de la roche : (1,1) et (2,1) ; la première (x le plus petit) gagne.
  const cells = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) cells.push({ x, y });
  expect(shapeLabelCell(caveShape(cells))).toEqual({ x: 1, y: 1 });
});
