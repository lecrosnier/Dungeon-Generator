import type { Point } from '../../core/geometry';
import { Rng } from '../../core/rng';
import { f } from '../fmt';
import type { RenderGeometry } from '../geometry';

/** Encre tissée : la roche est toujours remplie jusqu'à cette distance du sol (comprise). */
export const WOVEN_FILL_DISTANCE = 2;
/** Encre tissée : au-delà, seules les poches fermées de cette taille au plus sont comblées. */
export const WOVEN_MAX_POCKET = 6;
/** Encre tissée : probabilité de garder une case à la distance limite voisine du blanc extérieur. */
const WOVEN_EDGE_KEEP = 0.55;
/** Encre chaotique : probabilité de dessiner une case à distance 2. */
const CHAOTIC_D2_KEEP = 0.6;

export type InkStyleId = 'ink-chaotic' | 'ink-woven';

/**
 * Cases de roche dessinées (hachures, et roche grisée le cas échéant), parcourues y puis x dans le cadre.
 * Chaotique : distance 1, ou 2 avec p = 0,6. Tissé : distance ≤ 2, poches fermées ≤ 6 comblées,
 * bord irrégulier (une case à distance 2 touchant une case non comblée plus lointaine est gardée avec p = 0,55).
 */
export function rockCells(geom: RenderGeometry, style: InkStyleId, rng: Rng): Point[] {
  const out: Point[] = [];
  const { x: fx, y: fy, w, h } = geom.frame;
  const filledFar = (x: number, y: number) => (geom.closedPocketSize(x, y) ?? Infinity) <= WOVEN_MAX_POCKET;
  const blankFar = (x: number, y: number) => geom.dist(x, y) > WOVEN_FILL_DISTANCE && !filledFar(x, y);
  for (let y = fy; y < fy + h; y++) {
    for (let x = fx; x < fx + w; x++) {
      const d = geom.dist(x, y);
      if (d === 0) continue;
      let keep: boolean;
      if (style === 'ink-chaotic') {
        keep = d === 1 || (d === 2 && rng.chance(CHAOTIC_D2_KEEP));
      } else if (d < WOVEN_FILL_DISTANCE) {
        keep = true;
      } else if (d === WOVEN_FILL_DISTANCE) {
        const edge = blankFar(x + 1, y) || blankFar(x - 1, y) || blankFar(x, y + 1) || blankFar(x, y - 1);
        keep = !edge || rng.chance(WOVEN_EDGE_KEEP);
      } else {
        keep = filledFar(x, y);
      }
      if (keep) out.push({ x, y });
    }
  }
  return out;
}

/** Encre chaotique : dans chaque case, 3 paquets de 4 à 7 traits parallèles (écart 0,11, longueur 0,6–1,1). */
export function chaoticHatchD(cells: readonly Point[], rng: Rng): string {
  const parts: string[] = [];
  const sp = 0.11;
  for (const { x, y } of cells) {
    for (let c = 0; c < 3; c++) {
      const cx = x + rng.next(), cy = y + rng.next();
      const a = rng.next() * Math.PI, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      const n = rng.int(4, 7), len = 0.6 + rng.next() * 0.5;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * sp, l = len * (0.75 + rng.next() * 0.35);
        parts.push(`M${f(cx + px * off - (ux * l) / 2)} ${f(cy + py * off - (uy * l) / 2)}l${f(ux * l)} ${f(uy * l)}`);
      }
    }
  }
  return parts.join('');
}

/**
 * Découpe la droite p0 + t·d par un polygone convexe (sens horaire à l'écran, y vers le bas).
 * Renvoie [t0, t1] (t borné à ±3) ou null si la droite ne traverse pas le polygone.
 */
export function clipConvex(poly: readonly (readonly [number, number])[], p0: readonly [number, number], d: readonly [number, number]): [number, number] | null {
  let t0 = -3, t1 = 3;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const nx = b[1] - a[1], ny = -(b[0] - a[0]);
    const num = nx * (a[0] - p0[0]) + ny * (a[1] - p0[1]), den = nx * d[0] + ny * d[1];
    if (Math.abs(den) < 1e-9) {
      if (num < 0) return null;
      continue;
    }
    const t = num / den;
    if (den < 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
  }
  return t0 < t1 ? [t0, t1] : null;
}

const CORNER_JITTER = 0.45; // amplitude totale : ±0,225
const WOVEN_SPACING = 0.18;
const WOVEN_REACH = 0.95;
const WOVEN_OVERSHOOT = 0.04;
const WOVEN_MIN_LEN = 0.12;

/**
 * Sommets de grille décalés, partagés entre tuiles voisines : le décalage d'un sommet ne dépend que de
 * la seed et de ses coordonnées (`new Rng(`${seed}:v:${x},${y}`)`), jamais de l'ordre de parcours.
 */
export function sharedVertices(seed: string): (x: number, y: number) => readonly [number, number] {
  const cache = new Map<string, readonly [number, number]>();
  return (x, y) => {
    const key = `${x},${y}`;
    let v = cache.get(key);
    if (!v) {
      const r = new Rng(`${seed}:v:${key}`);
      v = [x + (r.next() - 0.5) * CORNER_JITTER, y + (r.next() - 0.5) * CORNER_JITTER];
      cache.set(key, v);
    }
    return v;
  };
}

/** Encre tissée : une tuile par case, traits parallèles (écart 0,18) d'orientation aléatoire, débord 0,04. */
export function wovenHatchD(cells: readonly Point[], seed: string, rng: Rng): string {
  const vert = sharedVertices(seed);
  const parts: string[] = [];
  const steps = Math.floor((2 * WOVEN_REACH) / WOVEN_SPACING + 1e-9);
  for (const { x, y } of cells) {
    const poly = [vert(x, y), vert(x + 1, y), vert(x + 1, y + 1), vert(x, y + 1)];
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = poly[i]!, b = poly[(i + 1) % 4]!;
      area += a[0] * b[1] - b[0] * a[1];
    }
    if (area < 0) poly.reverse();
    const cx = x + 0.5, cy = y + 0.5;
    const ang = rng.next() * Math.PI;
    const d: [number, number] = [Math.cos(ang), Math.sin(ang)];
    for (let k = 0; k <= steps; k++) {
      const off = -WOVEN_REACH + k * WOVEN_SPACING;
      const p0: [number, number] = [cx - d[1] * off, cy + d[0] * off];
      const t = clipConvex(poly, p0, d);
      if (!t || t[1] - t[0] < WOVEN_MIN_LEN) continue;
      const ta = t[0] - WOVEN_OVERSHOOT, tb = t[1] + WOVEN_OVERSHOOT;
      parts.push(`M${f(p0[0] + d[0] * ta)} ${f(p0[1] + d[1] * ta)}L${f(p0[0] + d[0] * tb)} ${f(p0[1] + d[1] * tb)}`);
    }
  }
  return parts.join('');
}
