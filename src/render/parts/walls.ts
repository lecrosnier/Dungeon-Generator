import type { Rng } from '../../core/rng';
import type { RenderGeometry } from '../geometry';
import { f } from '../fmt';

/** Murs : un tracé continu par contour fermé ; jitter = amplitude totale du décalage (0 = traits droits). */
export function wallsPath(geom: RenderGeometry, rng: Rng, o: { width: number; jitter: number; color: string }): string {
  let d = '';
  for (const lp of geom.contours) {
    const pts: string[] = [];
    for (let i = 0; i < lp.length; i++) {
      const a = lp[i]!, b = lp[(i + 1) % lp.length]!;
      if (o.jitter === 0) {
        pts.push(`${f(a.x)} ${f(a.y)}`);
        continue;
      }
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.round(len / 0.8));
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      for (let s = 0; s < n; s++) {
        const t = s / n;
        const j = (rng.next() - 0.5) * o.jitter * (s === 0 ? 0.5 : 1);
        pts.push(`${f(a.x + (b.x - a.x) * t + nx * j)} ${f(a.y + (b.y - a.y) * t + ny * j)}`);
      }
    }
    if (pts.length) d += `M${pts.join('L')}Z`;
  }
  return `<path class="walls" d="${d}" fill="none" stroke="${o.color}" stroke-width="${f(o.width)}" stroke-linejoin="round" stroke-linecap="round"/>`;
}
