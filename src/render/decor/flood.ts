import type { PlacedProp } from '../../decor/place';
import { Rng } from '../../core/rng';
import { f } from '../fmt';

/**
 * Eau de l'état Inondé (spec lieux et états §7 « Eau » et §11 point 4) : l'aspect de l'eau du lieu (aplat léger
 * et vaguelettes à l'encre du style) en trois opacités. Palier 1 : flaques aux bords arrondis ; palier 2 : eau
 * peu profonde ; palier 3 : eau profonde (l'aplat du palier 3 s'ajoute à celui du palier 2).
 */
const PUDDLE_FILL = 0.12;
const PUDDLE_EDGE = 0.25;
const SHALLOW_FILL = 0.09;
const DEEP_FILL = 0.15;
const SHORE_OPACITY = 0.4;
const WAVE_OPACITY: Readonly<Record<2 | 3, number>> = { 2: 0.3, 3: 0.5 };
/** Chance d'une flaque par case du palier 1. */
const PUDDLE_RATE = 0.4;
/** Rayon d'arrondi des coins des contours (cases) : au plus une demi-case, les côtés mesurant au moins 1. */
const CORNER = 0.42;

type Pt = readonly [number, number];

/**
 * Contour lissé d'un ensemble de cases (clés `x,y`) : les cases hors sol voisines (8-voisinage) s'y ajoutent, pour
 * que l'eau aille jusqu'aux murs et que la découpe au sol en dessine le bord le long des parois, sans escalier ;
 * les coins du contour, là où l'eau s'arrête sur le sol (palier voisin, sol sec), sont arrondis de `CORNER`.
 * Sens horaire à l'écran ; deux cases qui ne se touchent que par un coin font deux contours.
 */
export function smoothRegionD(cells: Iterable<string>, isFloor: (x: number, y: number) => boolean): string {
  const set = new Set<string>();
  for (const k of cells) {
    set.add(k);
    const [x, y] = k.split(',').map(Number) as [number, number];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!isFloor(x + dx, y + dy)) set.add(`${x + dx},${y + dy}`);
  }
  // côtés du bord, orientés (l'intérieur à droite), rangés par sommet de départ
  const out = new Map<string, Pt[]>();
  const edge = (ax: number, ay: number, bx: number, by: number) => {
    const k = `${ax},${ay}`;
    const list = out.get(k);
    if (list) list.push([bx, by]); else out.set(k, [[bx, by]]);
  };
  for (const k of [...set].sort()) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    if (!set.has(`${x},${y - 1}`)) edge(x, y, x + 1, y);
    if (!set.has(`${x + 1},${y}`)) edge(x + 1, y, x + 1, y + 1);
    if (!set.has(`${x},${y + 1}`)) edge(x + 1, y + 1, x, y + 1);
    if (!set.has(`${x - 1},${y}`)) edge(x, y + 1, x, y);
  }
  let d = '';
  for (const startKey of [...out.keys()].sort()) {
    while ((out.get(startKey)?.length ?? 0) > 0) {
      const [sx, sy] = startKey.split(',').map(Number) as [number, number];
      const loop: Pt[] = [[sx, sy]];
      let [cx, cy] = [sx, sy];
      let dir: Pt = [0, 0];
      for (;;) {
        const list = out.get(`${cx},${cy}`);
        if (!list || list.length === 0) break;
        // sommet pincé (deux cases en diagonale) : tourner à droite, pour séparer les deux contours
        let i = 0;
        if (list.length > 1) {
          const right: Pt = [-dir[1], dir[0]];
          i = Math.max(0, list.findIndex(([bx, by]) => bx - cx === right[0] && by - cy === right[1]));
        }
        const [nx, ny] = list.splice(i, 1)[0]!;
        dir = [nx - cx, ny - cy];
        [cx, cy] = [nx, ny];
        if (cx === sx && cy === sy) break;
        loop.push([cx, cy]);
      }
      d += roundedLoopD(loop);
    }
  }
  return d;
}

/** Boucle de sommets entiers (côtés horizontaux et verticaux) en tracé fermé aux coins arrondis. */
function roundedLoopD(pts: readonly Pt[]): string {
  // ne garder que les coins
  const n0 = pts.length;
  const corners = pts.filter((p, i) => {
    const a = pts[(i + n0 - 1) % n0]!, b = pts[(i + 1) % n0]!;
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
  const n = corners.length;
  if (n < 3) return '';
  const unit = (a: Pt, b: Pt): Pt => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const at = (p: Pt, u: Pt, k: number) => `${f(p[0] + u[0] * k)} ${f(p[1] + u[1] * k)}`;
  const c0 = corners[0]!;
  let d = `M${at(c0, unit(c0, corners[1]!), CORNER)}`;
  for (let i = 1; i <= n; i++) {
    const c = corners[i % n]!, prev = corners[i - 1]!, next = corners[(i + 1) % n]!;
    d += `L${at(c, unit(c, prev), CORNER)}Q${f(c[0])} ${f(c[1])} ${at(c, unit(c, next), CORNER)}`;
  }
  return d + 'Z';
}

/** Flaque : contour fermé lissé (courbes par les milieux) autour de `(cx, cy)`. */
function puddleD(rng: Rng, cx: number, cy: number): string {
  const R = 0.2 + rng.next() * 0.2, squash = 0.65 + rng.next() * 0.3, a0 = rng.next() * Math.PI;
  const n = 8;
  const pts: Pt[] = Array.from({ length: n }, (_, j) => {
    const a = (j / n) * 2 * Math.PI, q = R * (0.75 + rng.next() * 0.4);
    const u = Math.cos(a) * q, v = Math.sin(a) * q * squash;
    return [cx + u * Math.cos(a0) - v * Math.sin(a0), cy + u * Math.sin(a0) + v * Math.cos(a0)];
  });
  const mid = (i: number): Pt => {
    const a = pts[i % n]!, b = pts[(i + 1) % n]!;
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  let d = `M${f(mid(n - 1)[0])} ${f(mid(n - 1)[1])}`;
  for (let i = 0; i < n; i++) d += `Q${f(pts[i]![0])} ${f(pts[i]![1])} ${f(mid(i)[0])} ${f(mid(i)[1])}`;
  return d + 'Z';
}

/** Vaguelettes d'une case : `n` « ~ » décalés (comme l'eau du lieu). */
export function wavesD(rng: Rng, x: number, y: number, n: number): string {
  let d = '';
  for (let i = 0; i < n; i++) {
    const row = n === 1 ? 0.5 : 0.28 + i * 0.44;
    const wx = x + 0.12 + rng.next() * 0.36, wy = y + row + (rng.next() - 0.5) * 0.08;
    d += `M${f(wx)} ${f(wy)}q0.09 -0.09 0.18 0t0.18 0`;
  }
  return d;
}

/**
 * Dessin de l'eau de l'état Inondé (sans le groupe) : flaques des cases du palier 1, aplats lissés des paliers 2
 * et 3 (`smoothRegionD`, rive tracée là où l'eau s'arrête sur le sol), vaguelettes (une par case au palier 2,
 * deux au palier 3). Tirages sur `fork('decor').fork('state').fork('flood').fork('puddle-<x,y>' | 'wave-<x,y>')`.
 */
export function floodSvg(flood: ReadonlyMap<string, 1 | 2 | 3>, isFloor: (x: number, y: number) => boolean, ink: string, seed: string): string {
  const root = new Rng(seed).fork('decor').fork('state').fork('flood');
  const keys = [...flood.keys()].sort();
  let puddles = '';
  const waves: Record<2 | 3, string> = { 2: '', 3: '' };
  for (const k of keys) {
    const t = flood.get(k)!;
    const [x, y] = k.split(',').map(Number) as [number, number];
    if (t === 1) {
      const rng = root.fork(`puddle-${k}`);
      if (rng.chance(PUDDLE_RATE)) puddles += puddleD(rng, x + 0.3 + rng.next() * 0.4, y + 0.3 + rng.next() * 0.4);
      continue;
    }
    waves[t] += wavesD(root.fork(`wave-${k}`), x, y, t === 2 ? 1 : 2);
  }
  const shallow = smoothRegionD(keys.filter((k) => flood.get(k)! >= 2), isFloor);
  const deep = smoothRegionD(keys.filter((k) => flood.get(k) === 3), isFloor);
  const shore = `stroke="${ink}" stroke-opacity="${SHORE_OPACITY}" stroke-width="0.03"`;
  let out = '';
  if (puddles) out += `<path d="${puddles}" fill="${ink}" fill-opacity="${PUDDLE_FILL}" stroke="${ink}" stroke-opacity="${PUDDLE_EDGE}" stroke-width="0.03"/>`;
  if (shallow) out += `<path d="${shallow}" fill="${ink}" fill-opacity="${SHALLOW_FILL}" ${shore}/>`;
  if (deep) out += `<path d="${deep}" fill="${ink}" fill-opacity="${DEEP_FILL}" ${shore}/>`;
  for (const t of [2, 3] as const) {
    if (waves[t]) out += `<path d="${waves[t]}" fill="none" stroke="${ink}" stroke-opacity="${WAVE_OPACITY[t]}" stroke-width="0.04" stroke-linecap="round"/>`;
  }
  return out;
}

/** Mélange de deux couleurs `#rrggbb` (ou `#rgb`) : `t = 0` donne `a`, `t = 1` donne `b`. */
export function mixColor(a: string, b: string, t: number): string {
  const rgb = (c: string): number[] | null => {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    if (!m) return null;
    const h = m[1]!.length === 3 ? [...m[1]!].map((ch) => ch + ch).join('') : m[1]!;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const p = rgb(a), q = rgb(b);
  if (!p || !q) return a;
  return '#' + p.map((v, i) => Math.round(v + (q[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}

/** Couleurs d'un objet immergé : trait pâli vers le papier, papier teinté de l'eau. */
export function submergedColors(ink: string, paper: string, depth: 'half' | 'full'): { ink: string; paper: string } {
  return depth === 'full'
    ? { ink: mixColor(ink, paper, 0.55), paper: mixColor(paper, ink, 0.2) }
    : { ink: mixColor(ink, paper, 0.45), paper: mixColor(paper, ink, 0.14) };
}

/** Débord de la découpe de la moitié noyée autour de l'empreinte (le trait des objets dépasse un peu de leur case). */
const SUB_MARGIN = 0.35;

/**
 * Moitié noyée d'un objet à demi immergé (palier 2) : sous une ligne de flottaison ondulée au milieu de
 * l'empreinte (`waterlineD`), la découpe `areaD` (jusqu'au bas de l'empreinte, débord compris).
 */
export function halfSubmerged(p: PlacedProp): { areaD: string; waterlineD: string } {
  const y = p.y + p.h / 2;
  const wave = (x0: number, x1: number) => {
    const n = Math.max(1, Math.round((x1 - x0) / 0.24));
    const step = (x1 - x0) / n;
    let d = `M${f(x0)} ${f(y)}`;
    for (let i = 0; i < n; i++) d += `q${f(step / 4)} -0.05 ${f(step / 2)} 0t${f(step / 2)} 0`;
    return d;
  };
  const x0 = p.x - SUB_MARGIN, x1 = p.x + p.w + SUB_MARGIN;
  return {
    areaD: `${wave(x0, x1)}V${f(p.y + p.h + SUB_MARGIN)}H${f(x0)}Z`,
    waterlineD: wave(p.x + 0.1, p.x + p.w - 0.1),
  };
}
