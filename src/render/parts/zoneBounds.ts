import { pointKey, type Point } from '../../core/geometry';
import type { Level } from '../../core/model';
import { shapeCells } from '../../core/shapes';
import { f } from '../fmt';
import type { RenderGeometry } from '../geometry';

/** Lissage (Chaikin) des limites de zone : nombre de passes. */
const SMOOTH_PASSES = 3;
/** Prolongement des extrémités libres, coupé ensuite au contour du sol : la limite va d'une paroi à l'autre. */
const END_REACH = 0.6;

/**
 * Limites de zone (3b §6, option A) : entre deux salles reliées par une connexion `open`, une fine ligne
 * pointillée, plus légère que la grille, suit la frontière de cases (lissée) et s'arrête aux parois (découpe au
 * tracé du sol). Une ligne (`path`) par paire ; seulement là où les deux cases sont du sol dessiné (`filter`).
 * `marked` (option de rendu « Limites de zone : Marquées ») : couleur `color` (l'encre), trait plus épais et
 * tirets plus longs, atténués pour rester plus légers que les murs ; sinon le trait discret, couleur de grille.
 */
export function zoneBoundariesSvg(
  level: Level,
  geom: RenderGeometry,
  color: string,
  filter?: ReadonlySet<string>,
  marked = false,
): string {
  const owner = new Map<string, number>();
  for (const r of level.rooms) if (r.shape.kind === 'cave') for (const p of shapeCells(r.shape)) owner.set(pointKey(p), r.id);
  const visible = (x: number, y: number) => geom.isFloor(x, y) && (!filter || filter.has(`${x},${y}`));
  const paths: string[] = [];
  const pairs = new Set<string>();
  for (const c of level.connections) {
    if (c.via.kind !== 'open') continue;
    const a = Math.min(c.a, c.b), b = Math.max(c.a, c.b);
    const key = `${a}-${b}`;
    if (pairs.has(key)) continue;
    pairs.add(key);
    const room = level.rooms.find((r) => r.id === a);
    if (!room || room.shape.kind !== 'cave') continue;
    // arêtes de la frontière, entre sommets de grille
    const edges: [Point, Point][] = [];
    for (const p of room.shape.cells) {
      if (!visible(p.x, p.y)) continue;
      if (owner.get(`${p.x + 1},${p.y}`) === b && visible(p.x + 1, p.y)) edges.push([{ x: p.x + 1, y: p.y }, { x: p.x + 1, y: p.y + 1 }]);
      if (owner.get(`${p.x - 1},${p.y}`) === b && visible(p.x - 1, p.y)) edges.push([{ x: p.x, y: p.y }, { x: p.x, y: p.y + 1 }]);
      if (owner.get(`${p.x},${p.y + 1}`) === b && visible(p.x, p.y + 1)) edges.push([{ x: p.x, y: p.y + 1 }, { x: p.x + 1, y: p.y + 1 }]);
      if (owner.get(`${p.x},${p.y - 1}`) === b && visible(p.x, p.y - 1)) edges.push([{ x: p.x, y: p.y }, { x: p.x + 1, y: p.y }]);
    }
    if (edges.length === 0) continue;
    let d = '';
    for (const line of chains(edges)) d += polylineD(smooth(line.pts, line.closed), line.closed);
    paths.push(`<path class="zone-bound" data-zones="${a}-${b}" d="${d}"/>`);
  }
  if (paths.length === 0) return '';
  return `<clipPath id="zone-clip"><path d="${geom.floorD}"/></clipPath>`
    + (marked
      ? `<g class="zone-bounds zone-bounds-marked" clip-path="url(#zone-clip)" fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="0.08" stroke-dasharray="0.3 0.16" stroke-linecap="round">`
      : `<g class="zone-bounds" clip-path="url(#zone-clip)" fill="none" stroke="${color}" stroke-opacity="0.6" stroke-width="0.04" stroke-dasharray="0.12 0.1" stroke-linecap="round">`)
    + paths.join('') + '</g>';
}

/** Chaînage des arêtes en polylignes : d'abord depuis les sommets de degré ≠ 2, puis les boucles ; ordre déterministe. */
function chains(edges: readonly [Point, Point][]): { pts: Point[]; closed: boolean }[] {
  const adj = new Map<string, number[]>();
  edges.forEach(([p, q], i) => {
    for (const v of [p, q]) {
      const k = pointKey(v);
      const l = adj.get(k);
      if (l) l.push(i); else adj.set(k, [i]);
    }
  });
  const used = new Uint8Array(edges.length);
  const verts = [...adj.keys()].map((k) => {
    const [x, y] = k.split(',').map(Number);
    return { x: x!, y: y! };
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  const out: { pts: Point[]; closed: boolean }[] = [];
  const walk = (start: Point) => {
    for (;;) {
      const first = (adj.get(pointKey(start)) ?? []).find((i) => !used[i]);
      if (first === undefined) return;
      const pts: Point[] = [start];
      let cur = start, e: number | undefined = first;
      while (e !== undefined) {
        used[e] = 1;
        const [p, q] = edges[e]!;
        cur = p.x === cur.x && p.y === cur.y ? q : p;
        pts.push(cur);
        const list = adj.get(pointKey(cur))!;
        if (list.length !== 2) break; // extrémité ou carrefour
        e = list.find((i) => !used[i]);
      }
      const closed = cur.x === start.x && cur.y === start.y;
      if (closed) pts.pop();
      out.push({ pts, closed });
    }
  };
  for (const v of verts) if (adj.get(pointKey(v))!.length !== 2) walk(v);
  for (const v of verts) walk(v);
  return out;
}

/** Chaikin : coins arrondis ; extrémités d'une ligne ouverte gardées puis prolongées vers les parois. */
function smooth(pts: readonly Point[], closed: boolean): Point[] {
  // milieux des arêtes : l'escalier de cases devient une ligne en biais (extrémités gardées)
  const mids: Point[] = [];
  const n0 = pts.length;
  for (let i = 0; i < (closed ? n0 : n0 - 1); i++) {
    const a = pts[i]!, b = pts[(i + 1) % n0]!;
    mids.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  let cur = closed ? mids : [pts[0]!, ...mids, pts[n0 - 1]!];
  for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
    const next: Point[] = [];
    const n = cur.length;
    if (!closed) next.push(cur[0]!);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = cur[i]!, b = cur[(i + 1) % n]!;
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    if (!closed) next.push(cur[n - 1]!);
    cur = next;
  }
  if (!closed && cur.length >= 2) {
    const ext = (p: Point, q: Point): Point => {
      const l = Math.hypot(p.x - q.x, p.y - q.y) || 1;
      return { x: p.x + ((p.x - q.x) / l) * END_REACH, y: p.y + ((p.y - q.y) / l) * END_REACH };
    };
    cur = [ext(cur[0]!, cur[1]!), ...cur, ext(cur[cur.length - 1]!, cur[cur.length - 2]!)];
  }
  return cur;
}

function polylineD(pts: readonly Point[], closed: boolean): string {
  return `M${pts.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}${closed ? 'Z' : ''}`;
}
